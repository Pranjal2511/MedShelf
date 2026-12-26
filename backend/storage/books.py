"""SQLite is the source of truth for which local copies belong to the library."""

import sqlite3
from collections.abc import Iterator, Sequence
from contextlib import closing, contextmanager
from datetime import datetime
from pathlib import Path
from uuid import UUID, uuid4

from backend.ingestion.pdf import PDFReader, reader_lock
from backend.storage import pages
from backend.library import (
    MAX_FILE_BYTES,
    MAX_FILES,
    Book,
    BookNotFound,
    DuplicateBook,
    InvalidUpload,
    Upload,
    prepare_book,
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS books (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    sha256 TEXT UNIQUE NOT NULL,
    size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
    page_count INTEGER NOT NULL CHECK (page_count > 0),
    edition TEXT,
    year INTEGER,
    added_at TEXT NOT NULL
)
"""


def _book(row: sqlite3.Row) -> Book:
    values = dict(row)
    values["id"] = UUID(values["id"])
    values["added_at"] = datetime.fromisoformat(values["added_at"])
    return Book(**values)


class BookStore:
    def __init__(self, root: Path, reader: PDFReader, max_bytes: int = MAX_FILE_BYTES):
        self.database = root / "library.sqlite3"
        self.files = root / "books"
        self.reader = reader
        self.max_bytes = max_bytes

    def _connect(self) -> sqlite3.Connection:
        db = sqlite3.connect(self.database, timeout=30)
        db.execute('PRAGMA foreign_keys=ON')
        db.row_factory = sqlite3.Row
        return db

    def initialize(self) -> None:
        self.files.mkdir(parents=True, exist_ok=True)
        with closing(self._connect()) as db, db:
            db.execute("BEGIN IMMEDIATE")
            db.execute(SCHEMA)
            db.execute(pages.SCHEMA)
            db.execute("CREATE INDEX IF NOT EXISTS pending_pages ON pages(status) WHERE status='pending'")
            for row in db.execute('SELECT id,page_count FROM books WHERE NOT EXISTS (SELECT 1 FROM pages WHERE book_id=books.id)'):
                pages.enqueue(db, *row)
            self._recover(db)

    def _path(self, book_id: UUID) -> Path:
        return self.files / f"{book_id}.pdf"

    def _recover(self, db: sqlite3.Connection) -> None:
        # Only handle our transaction markers. Never sweep unrecognized PDFs.
        for suffix in (".adding", ".removing"):
            for marker in self.files.glob(f"*{suffix}"):
                try:
                    book_id = UUID(marker.stem)
                except ValueError:
                    continue
                path = self._path(book_id)
                exists = db.execute(
                    "SELECT 1 FROM books WHERE id = ?", (str(book_id),)
                ).fetchone()
                if suffix == ".adding" and not exists:
                    path.unlink(missing_ok=True)
                if suffix == ".removing" and exists:
                    marker.rename(path)
                else:
                    marker.unlink()

    @contextmanager
    def _write(self) -> Iterator[sqlite3.Connection]:
        # SQLite serializes writers, including recovery across app instances.
        # On a hard stop, initialize() finishes the same cleanup at next launch.
        with closing(self._connect()) as db:
            try:
                with db:
                    db.execute("BEGIN IMMEDIATE")
                    yield db
            finally:
                with db:
                    db.execute("BEGIN IMMEDIATE")
                    self._recover(db)

    def add(self, uploads: Sequence[Upload]) -> list[Book]:
        if not 1 <= len(uploads) <= MAX_FILES:
            raise InvalidUpload(f"Provide between 1 and {MAX_FILES} PDFs.")
        books = []
        with self._write() as db:
            for index, upload in enumerate(uploads, start=1):
                book_id = uuid4()
                path = self._path(book_id)
                path.with_suffix(".adding").touch(exist_ok=False)
                book = prepare_book(upload, book_id, path, self.reader, self.max_bytes)
                result = db.execute(
                    """INSERT INTO books
                       (id, name, sha256, size_bytes, page_count, edition, year, added_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                       ON CONFLICT(sha256) DO NOTHING""",
                    (
                        str(book.id), book.name, book.sha256, book.size_bytes,
                        book.page_count, book.edition, book.year, book.added_at.isoformat(),
                    ),
                )
                if result.rowcount == 0:
                    raise DuplicateBook(f"File {index} is a duplicate. No files added.")
                pages.enqueue(db, str(book.id), book.page_count)
                books.append(book)
        return books

    def list_books(self) -> list[Book]:
        with closing(self._connect()) as db:
            rows = db.execute("SELECT * FROM books ORDER BY added_at DESC, rowid DESC")
            return [_book(row) for row in rows]

    def open_book(self, book_id: UUID) -> tuple[Book, Path]:
        with closing(self._connect()) as db:
            row = db.execute("SELECT * FROM books WHERE id = ?", (str(book_id),)).fetchone()
        path = self._path(book_id)
        if row is None or not path.is_file():
            raise BookNotFound("Book not found.")
        return _book(row), path

    def remove(self, book_id: UUID) -> None:
        with self._write() as db:
            result = db.execute("DELETE FROM books WHERE id = ?", (str(book_id),))
            if result.rowcount == 0:
                raise BookNotFound("Book not found.")
            path = self._path(book_id)
            if path.exists():
                # Keep the file recoverable until the catalog deletion commits.
                with reader_lock:
                    path.rename(path.with_suffix(".removing"))
