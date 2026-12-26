import io
from threading import Event
import sqlite3
import subprocess
import sys
import time

import pymupdf
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFilter, ImageFont

from backend.main import create_app
from backend.ingestion.pdf import PyMuPDFReader
from backend.library import Upload
from backend.storage.books import BookStore


def wait_for(client, book, status):
    start = time.monotonic()
    while time.monotonic() - start < 80:
        result = client.get(f"/api/books/{book}/processing").json()
        if result["status"] == status:
            return result
        time.sleep(0.1)
    raise AssertionError(result)


def scanned():
    image = Image.new("L", (1200, 450), "white")
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype("arial.ttf", 52)
    for i in range(3):
        draw.text((40, 20+i*110), "Lighthouse reference chapter", fill="black", font=font)
    image = image.filter(ImageFilter.GaussianBlur(1.3)).rotate(90, expand=True)
    stream = io.BytesIO()
    image.save(stream, format="PNG")
    return stream.getvalue()


def test_native_rotated_blurry_and_mixed_search_and_delete(client, tmp_path):
    with pymupdf.open() as doc:
        doc.new_page().insert_text((30,40), "Native reference marker")
        scan = scanned()
        for mixed in (False, True):
            page = doc.new_page(width=260,height=660)
            page.insert_image(pymupdf.Rect(10,30,235,630),stream=scan)
            if mixed:
                page.insert_text((10,20),"Mixed reference heading")
        response = client.post("/api/books", files={"files": ("fixture.pdf",doc.tobytes(),"application/pdf")})
    assert response.status_code == 201
    book = response.json()[0]["id"]
    state = wait_for(client,book,"completed")
    assert state["completed_pages"] == 3 and state["percentage"] == 100
    hits = client.get("/api/search",params={"q":"LIGHTHOUSE"}).json()
    assert [(hit["book_id"],hit["page_number"]) for hit in hits] == [(book,2),(book,3)]
    assert client.get("/api/search",params={"q":"Mixed reference heading"}).json()[0]["page_number"] == 3
    assert client.get("/api/search",params={"q":"native"}).json()[0]["page_number"] == 1
    assert client.get("/api/search",params={"q":"  "}).status_code == 422
    assert client.delete("/api/books",params={"id":book}).status_code == 204
    assert client.get("/api/search",params={"q":"reference"}).json() == []
    assert client.get(f"/api/books/{book}/processing").status_code == 404
    assert client.post(f"/api/books/{book}/retry").status_code == 404


def test_damaged_existing_book_and_selective_retry(tmp_path, make_pdf):
    store = BookStore(tmp_path,PyMuPDFReader())
    store.initialize()
    pdf = make_pdf(pages=2)
    book = store.add([Upload("old.pdf","application/pdf",io.BytesIO(pdf))])[0]
    path = store.open_book(book.id)[1]
    # Simulate a legacy catalog and a damaged managed copy.
    with sqlite3.connect(store.database) as db:
        db.execute("DROP TABLE pages")
    path.write_bytes(b"damaged")
    with TestClient(create_app(tmp_path),base_url="http://localhost") as client:
        state = wait_for(client,book.id,"completed_with_errors")
        assert [p["number"] for p in state["failed_pages"]] == [1,2]
        path.write_bytes(pdf)
        route = f"/api/books/{book.id}/retry"
        assert client.post(route,params={"page_number":2}).json() == {"queued_pages":1}
        assert wait_for(client,book.id,"completed_with_errors")["completed_pages"] == 1
        assert client.post(route).json() == {"queued_pages":1}
        assert wait_for(client,book.id,"completed")["completed_pages"] == 2


def test_ui_and_delete_while_page_is_running(tmp_path, make_pdf, monkeypatch):
    started, release = Event(), Event()

    def slow_page(path, number):
        started.set()
        assert release.wait(8)
        return "Transient fixture", "text"

    monkeypatch.setattr("backend.ingestion.worker.extract_page", slow_page)
    with TestClient(create_app(tmp_path),base_url="http://localhost") as client:
        try:
            result = client.post("/api/books", files={"files": ("slow.pdf", make_pdf())})
            assert result.status_code == 201 and started.wait(4)
            book = result.json()[0]["id"]
            assert client.get("/").status_code == 200
            assert client.get(f"/api/books/{book}/processing").json()["status"] == "processing"
            assert client.delete("/api/books", params={"id":book}).status_code == 204
        finally:
            release.set()
    with sqlite3.connect(tmp_path / "library.sqlite3") as db:
        assert db.execute("SELECT count(*) FROM pages").fetchone()[0] == 0


def test_hard_stop_and_resume(tmp_path, make_pdf):
    store = BookStore(tmp_path,PyMuPDFReader())
    store.initialize()
    book = store.add([Upload("resume.pdf","application/pdf",io.BytesIO(make_pdf(pages=3)))])[0]
    # Abrupt exit during page two, before its SQLite result is written.
    child = """
import os,sys
from pathlib import Path
from backend.ingestion import worker
from backend.storage.pages import PageStore
from backend.storage.books import BookStore
from backend.ingestion.pdf import PyMuPDFReader
real = worker.extract_page
def interrupted(path, number):
    if number == 2:
        os._exit(73)
    return real(path, number)
worker.extract_page = interrupted
worker.IngestionWorker(PageStore(BookStore(Path(sys.argv[1]),PyMuPDFReader()))).run()
"""
    assert subprocess.run([sys.executable,"-B","-c",child,str(tmp_path)],timeout=25).returncode == 73
    with sqlite3.connect(store.database) as db:
        assert list(db.execute("SELECT status FROM pages ORDER BY number")) == [("done",),("pending",),("pending",)]
        db.execute("""CREATE TRIGGER preserve_completed BEFORE UPDATE ON pages WHEN OLD.status='done'
                   BEGIN SELECT RAISE(ABORT,'Completed page processed twice'); END""")
    with TestClient(create_app(tmp_path),base_url="http://localhost") as client:
        assert wait_for(client,book.id,"completed")["percentage"] == 100
        assert len(client.get("/api/search",params={"q":"Sample study book"}).json()) == 3
