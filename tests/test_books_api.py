from hashlib import sha256
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from backend.library import MAX_FILES, MAX_REQUEST_BYTES
from backend.main import create_app

BOOKS = "/api/books"


def part(data, name="study.pdf", mime="application/pdf"):
    return ("files", (name, data, mime))


def assert_empty(client, tmp_path):
    listing = client.get(BOOKS)
    assert listing.status_code == 200
    assert listing.json() == []
    assert list((tmp_path / "books").iterdir()) == []


def test_single_upload_list_open_delete(client, tmp_path, make_pdf):
    assert_empty(client, tmp_path)
    pdf = make_pdf(pages=2)
    source = tmp_path / "original.pdf"
    source.write_bytes(pdf)
    response = client.post(BOOKS, files=[part(pdf, "Study.PDF")])
    assert response.status_code == 201
    [book] = response.json()
    assert book["name"] == "Study.PDF"
    assert book["page_count"] == 2
    assert book["sha256"] == sha256(pdf).hexdigest()
    assert book["size_bytes"] == len(pdf)
    assert book["edition"] is None and book["year"] is None
    assert client.get(BOOKS).json() == [book]

    url = f"{BOOKS}/{book['id']}"
    opened = client.get(url)
    assert opened.status_code == 200
    assert opened.content == pdf
    assert opened.headers["content-type"] == "application/pdf"
    assert opened.headers["content-disposition"].startswith("inline")
    preview = client.get(url, headers={"Range": "bytes=0-4"})
    assert preview.status_code == 206
    assert preview.content == b"%PDF-"

    deleted = client.delete(BOOKS, params={"id": book["id"]})
    assert deleted.status_code == 204 and not deleted.content
    assert source.read_bytes() == pdf
    assert client.get(url).status_code == 404
    assert client.delete(BOOKS, params={"id": book["id"]}).status_code == 404
    assert_empty(client, tmp_path)
    assert client.post(BOOKS, files=[part(pdf)]).status_code == 201


def test_batch_survives_restart_and_deletion(tmp_path, make_pdf):
    pdfs = [make_pdf(pages=n) for n in (1, 2, 3)]
    with TestClient(create_app(tmp_path), base_url="http://localhost") as first:
        # Same filename, different contents.
        response = first.post(BOOKS, files=[part(pdf) for pdf in pdfs])
        assert response.status_code == 201
        books = response.json()
        assert [b["page_count"] for b in books] == [1, 2, 3]
        assert len({b["id"] for b in books}) == 3
    with TestClient(create_app(tmp_path), base_url="http://localhost") as second:
        assert second.get(BOOKS).json() == books[::-1]
        for book, pdf in zip(books, pdfs, strict=True):
            assert second.get(f"{BOOKS}/{book['id']}").content == pdf
        assert second.post(BOOKS, files=[part(pdfs[0], "renamed.pdf")]).status_code == 409
        assert second.delete(BOOKS, params={"id": books[1]["id"]}).status_code == 204
    with TestClient(create_app(tmp_path), base_url="http://localhost") as third:
        assert third.get(BOOKS).json() == [books[2], books[0]]
        assert third.get(f"{BOOKS}/{books[1]['id']}").status_code == 404
        assert len(list((tmp_path / "books").iterdir())) == 2


def test_edition_and_year_from_explicit_metadata(client, make_pdf):
    response = client.post(BOOKS, files=[part(make_pdf(metadata=True))])
    assert response.status_code == 201
    [book] = response.json()
    assert book["edition"] == "Third"
    assert book["year"] == 2022


def test_duplicate_inside_batch_rolls_back(client, tmp_path, make_pdf):
    pdf = make_pdf()
    result = client.post(BOOKS, files=[part(pdf), part(pdf, "copy.pdf")])
    assert result.status_code == 409
    assert_empty(client, tmp_path)


def test_duplicate_against_library_rolls_back_only_new_batch(client, tmp_path, make_pdf):
    pdf = make_pdf()
    original = client.post(BOOKS, files=[part(pdf)])
    assert original.status_code == 201
    batch = [part(make_pdf(2)), part(pdf, "another.pdf")]
    assert client.post(BOOKS, files=batch).status_code == 409
    assert client.get(BOOKS).json() == original.json()
    assert len(list((tmp_path / "books").iterdir())) == 1


@pytest.mark.parametrize("name,mime", [
    ("notes.txt", "application/pdf"),
    ("book.pdf.exe", "application/pdf"),
    ("notes.pdf", "text/plain"),
    ("../notes.pdf", "application/pdf"),
    (".pdf", "application/pdf"),
])
def test_wrong_name_or_type(client, tmp_path, make_pdf, name, mime):
    response = client.post(BOOKS, files=[part(make_pdf(), name, mime)])
    assert response.status_code == 422
    assert_empty(client, tmp_path)


@pytest.mark.parametrize("case", ["empty", "renamed", "fake", "truncated", "locked"])
def test_bad_second_file_rolls_back_first(client, tmp_path, make_pdf, case):
    valid = make_pdf()
    damaged = {
        "empty": b"",
        "renamed": b"plain text",
        "fake": b"%PDF-1.7\ninvalid\n%%EOF",
        "truncated": valid[:-30],
        "locked": make_pdf(password=True),
    }[case]
    response = client.post(BOOKS, files=[part(valid), part(damaged, "bad.pdf")])
    assert response.status_code == 422
    assert_empty(client, tmp_path)


def test_missing_and_invalid_inputs(client, tmp_path, make_pdf):
    assert client.post(BOOKS).status_code == 422
    assert client.post(BOOKS, files={"other": ("x.pdf", make_pdf())}).status_code == 422
    assert client.delete(BOOKS).status_code == 422
    for book_id, expected in [("wrong", 422), (str(uuid4()), 404)]:
        assert client.get(f"{BOOKS}/{book_id}").status_code == expected
        assert client.delete(BOOKS, params={"id": book_id}).status_code == expected
    assert_empty(client, tmp_path)


def test_file_size_boundary_and_batch_rollback(tmp_path, make_pdf):
    small, big = make_pdf(), make_pdf(pages=2)
    with TestClient(
        create_app(tmp_path, max_file_bytes=len(small)), base_url="http://localhost"
    ) as client:
        assert client.post(BOOKS, files=[part(small), part(big)]).status_code == 413
        assert_empty(client, tmp_path)
        assert client.post(BOOKS, files=[part(small)]).status_code == 201


def test_form_limits(client, tmp_path, make_pdf):
    pdf = make_pdf()
    assert client.post(BOOKS, files=[part(pdf)] * (MAX_FILES + 1)).status_code == 400
    response = client.post(
        BOOKS, files=[part(pdf)], headers={"Content-Length": str(MAX_REQUEST_BYTES + 1)}
    )
    assert response.status_code == 413
    assert_empty(client, tmp_path)


def test_foreign_browser_origin_cannot_add_books(client, tmp_path, make_pdf):
    result = client.post(BOOKS, files=[part(make_pdf())], headers={"Origin": "https://example.org"})
    assert result.status_code == 403
    assert_empty(client, tmp_path)
    local = client.post(BOOKS, files=[part(make_pdf())], headers={"Origin": "http://127.0.0.1"})
    assert local.status_code == 201


def test_openapi_exposes_approved_library_and_ingestion(client):
    paths = client.get("/openapi.json").json()["paths"]
    assert set(paths) == {BOOKS, BOOKS + "/{book_id}", BOOKS + "/{book_id}/processing",
                          BOOKS + "/{book_id}/retry", "/api/search"}
    assert set(paths[BOOKS]) == {"get", "post", "delete"}
    assert "application/pdf" in paths[BOOKS + "/{book_id}"]["get"]["responses"]["200"]["content"]
