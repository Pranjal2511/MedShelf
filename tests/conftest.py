from pathlib import Path
from secrets import token_hex

import pymupdf
import pytest
from fastapi.testclient import TestClient

from backend.main import create_app


@pytest.fixture
def make_pdf():
    def generate(pages=1, *, password=False, metadata=False):
        with pymupdf.open() as doc:
            for number in range(pages):
                page = doc.new_page()
                page.insert_text((72, 72), f"Sample study book - page {number + 1}")
            if metadata:
                doc.set_metadata({"title": "Sample", "creationDate": "D:20261226"})
                info = int(doc.xref_get_key(-1, "Info")[1].split()[0])
                doc.xref_set_key(info, "Edition", "(Third)")
                doc.xref_set_key(info, "Year", "2022")
            if password:
                return doc.tobytes(
                    encryption=pymupdf.PDF_ENCRYPT_AES_256,
                    owner_pw=token_hex(16),
                    user_pw=token_hex(16),
                )
            return doc.tobytes()

    return generate


@pytest.fixture
def client(tmp_path: Path):
    with TestClient(create_app(tmp_path), base_url="http://127.0.0.1") as session:
        yield session
