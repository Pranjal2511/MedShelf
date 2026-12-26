"""Library rules independent of FastAPI and SQLite."""

import hashlib
import os
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import BinaryIO
from uuid import UUID

from backend.ingestion.pdf import InvalidPDF, PDFReader

MIB = 1024 * 1024
MAX_FILE_BYTES = 100 * MIB
MAX_REQUEST_BYTES = 301 * MIB
MAX_FILES = 20


class InvalidUpload(ValueError):
    pass


class TooLarge(InvalidUpload):
    pass


class DuplicateBook(Exception):
    pass


class BookNotFound(Exception):
    pass


@dataclass(frozen=True)
class Upload:
    name: str
    content_type: str | None
    stream: BinaryIO


@dataclass(frozen=True)
class Book:
    id: UUID
    name: str
    sha256: str
    size_bytes: int
    page_count: int
    edition: str | None
    year: int | None
    added_at: datetime


def prepare_book(
    upload: Upload, book_id: UUID, path: Path, reader: PDFReader, max_bytes: int
) -> Book:
    """Write only to a caller-owned new path. The store handles rollback."""
    name = upload.name.strip()
    if (
        not name.lower().endswith(".pdf")
        or not name[:-4].strip()
        or len(name) > 255
        or not name.isprintable()
        or any(char in name for char in '/\\:*?"<>|')
    ):
        raise InvalidUpload("Provide a plain PDF filename without a directory.")
    mime = (upload.content_type or "").split(";", 1)[0].strip().lower()
    if mime not in {"", "application/pdf", "application/octet-stream"}:
        raise InvalidUpload("Only PDF files are accepted.")

    digest = hashlib.sha256()
    size = 0
    with path.open("xb") as output:
        while chunk := upload.stream.read(MIB):
            size += len(chunk)
            if size > max_bytes:
                raise TooLarge(f"PDF exceeds the {max_bytes}-byte file limit.")
            digest.update(chunk)
            output.write(chunk)
        if not size:
            raise InvalidUpload("PDF is empty.")
        output.flush()
        os.fsync(output.fileno())

    try:
        info = reader.inspect(path)
    except InvalidPDF as exc:
        raise InvalidUpload(str(exc)) from exc
    return Book(
        id=book_id,
        name=name,
        sha256=digest.hexdigest(),
        size_bytes=size,
        page_count=info.pages,
        edition=info.edition,
        year=info.year,
        added_at=datetime.now(UTC),
    )
