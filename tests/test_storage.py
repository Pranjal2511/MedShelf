import sqlite3
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from shutil import copytree
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend.ingestion.pdf import PDFInfo, PyMuPDFReader
from backend.library import DuplicateBook, InvalidUpload, Upload
from backend.main import create_app
from backend.storage.books import BookStore


def upload(data):
    return Upload("test.pdf", "application/pdf", BytesIO(data))


def test_replaceable_reader_and_empty_batch(tmp_path):
    class StubReader:
        def inspect(self, path):
            assert path.read_bytes() == b"test data"
            return PDFInfo(8)

    store = BookStore(tmp_path, StubReader())
    store.initialize()
    with pytest.raises(InvalidUpload):
        store.add([])
    [book] = store.add([upload(b"test data")])
    assert book.page_count == 8


def test_read_error_rolls_back_all_files(tmp_path, make_pdf):
    class Interrupted(BytesIO):
        def read(self, size):
            if self.tell():
                raise OSError("Input interrupted")
            return super().read(10)

    store = BookStore(tmp_path, PyMuPDFReader())
    store.initialize()
    partial = Upload("partial.pdf", "application/pdf", Interrupted(make_pdf()))
    with pytest.raises(OSError, match="interrupted"):
        store.add([upload(make_pdf()), partial])
    assert store.list_books() == []
    assert not list(store.files.iterdir())


def test_invalid_pdf_releases_windows_handle_before_rollback(tmp_path):
    store = BookStore(tmp_path, PyMuPDFReader())
    store.initialize()
    for _ in range(3):
        with pytest.raises(InvalidUpload, match="cannot be read") as error:
            store.add([upload(b"%PDF-1.7\ninvalid\n%%EOF")])
        # Keep the exception alive. No restart or garbage collection should be needed.
        assert error.value is not None
        assert not list(store.files.iterdir())
        assert store.list_books() == []


def test_database_failure_cleans_files_and_hides_details(tmp_path, make_pdf):
    with TestClient(create_app(tmp_path), base_url="http://localhost") as client:
        db = sqlite3.connect(tmp_path / "library.sqlite3")
        try:
            db.execute("""CREATE TRIGGER stop_insert BEFORE INSERT ON books
                          BEGIN SELECT RAISE(ABORT, 'internal error detail'); END""")
        finally:
            db.close()
        result = client.post("/api/books", files={"files": ("test.pdf", make_pdf())})
        assert result.status_code == 503
        assert "internal error detail" not in result.text
        assert client.get("/api/books").json() == []
        assert not list((tmp_path / "books").iterdir())


def test_concurrent_duplicate_upload(tmp_path, make_pdf):
    pdf = make_pdf()
    store = BookStore(tmp_path, PyMuPDFReader())
    store.initialize()

    def insert():
        try:
            store.add([upload(pdf)])
            return "added"
        except DuplicateBook:
            return "duplicate"

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = [pool.submit(insert) for _ in range(2)]
        assert sorted(task.result() for task in results) == ["added", "duplicate"]
    assert len(store.list_books()) == 1
    assert len(list(store.files.iterdir())) == 1


def test_restart_reconciles_interrupted_changes(tmp_path, make_pdf):
    pdf = make_pdf()
    store = BookStore(tmp_path, PyMuPDFReader())
    store.initialize()
    first, second = store.add([upload(pdf), upload(make_pdf(2))])
    _, first_path = store.open_book(first.id)
    _, second_path = store.open_book(second.id)
    # Deletion rolled back, upload committed, upload rolled back, deletion committed.
    first_path.rename(first_path.with_suffix(".removing"))
    second_path.with_suffix(".adding").touch()
    partial = store.files / f"{uuid4()}.pdf"
    partial.write_bytes(b"interrupted")
    partial.with_suffix(".adding").touch()
    deleted = store.files / f"{uuid4()}.removing"
    deleted.write_bytes(b"removed")
    unrelated = store.files / "unrelated.pdf"
    unrelated.write_bytes(b"leave alone")

    restarted = BookStore(tmp_path, PyMuPDFReader())
    restarted.initialize()
    assert restarted.list_books() == [second, first]
    assert first_path.read_bytes() == pdf
    assert unrelated.read_bytes() == b"leave alone"
    assert set(store.files.iterdir()) == {first_path, second_path, unrelated}


def test_offline_copy_restore(tmp_path, make_pdf):
    source = tmp_path / "source"
    store = BookStore(source, PyMuPDFReader())
    store.initialize()
    pdf = make_pdf()
    [book] = store.add([upload(pdf)])
    backup = copytree(source, tmp_path / "backup")
    store.remove(book.id)
    assert store.list_books() == []

    restored = BookStore(copytree(backup, tmp_path / "restored"), PyMuPDFReader())
    restored.initialize()
    assert restored.list_books() == [book]
    assert restored.open_book(book.id)[1].read_bytes() == pdf
