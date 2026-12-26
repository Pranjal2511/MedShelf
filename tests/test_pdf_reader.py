import pytest

from backend.ingestion.pdf import InvalidPDF, PDFInfo, PyMuPDFReader


def test_reader_returns_only_explicit_metadata(tmp_path, make_pdf):
    source = tmp_path / "study-2024.pdf"
    reader = PyMuPDFReader()
    source.write_bytes(make_pdf(pages=2))
    assert reader.inspect(source) == PDFInfo(pages=2, edition=None, year=None)
    source.write_bytes(make_pdf(metadata=True))
    assert reader.inspect(source) == PDFInfo(pages=1, edition="Third", year=2022)


@pytest.mark.parametrize("data", [b"", b"plain text", b"%PDF-1.7\n", b"%PDF-1.7\n%%EOF"])
def test_invalid_pdf_can_be_deleted_immediately(tmp_path, data):
    path = tmp_path / "bad.pdf"
    path.write_bytes(data)
    with pytest.raises(InvalidPDF):
        PyMuPDFReader().inspect(path)
    path.unlink()
    assert not path.exists()
