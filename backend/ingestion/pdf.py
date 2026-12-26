"""The only production module that depends on PyMuPDF."""

from dataclasses import dataclass
from pathlib import Path
from threading import Lock
from typing import Protocol

import pymupdf


class InvalidPDF(Exception):
    pass


@dataclass(frozen=True)
class PDFInfo:
    pages: int
    edition: str | None = None
    year: int | None = None


class PDFReader(Protocol):
    def inspect(self, path: Path) -> PDFInfo: ...


# FastAPI sync routes can run concurrently. Serialize access to MuPDF.
_reader_lock = Lock()


class PyMuPDFReader:
    def inspect(self, path: Path) -> PDFInfo:
        with path.open("rb") as stream:
            if stream.read(5) != b"%PDF-":
                raise InvalidPDF("Missing PDF header.")
            stream.seek(max(0, path.stat().st_size - 1024))
            if not stream.read().rstrip().endswith(b"%%EOF"):
                raise InvalidPDF("PDF is incomplete or damaged.")

        try:
            with _reader_lock, pymupdf.open(path) as doc:
                if not doc.is_pdf or doc.needs_pass:
                    raise InvalidPDF("Please use a PDF that opens without a password.")
                if doc.is_repaired or doc.page_count < 1:
                    raise InvalidPDF("PDF is damaged or has no pages.")

                # Check the page tree without extracting text or rendering pages.
                for number in range(doc.page_count):
                    if doc.page_xref(number) <= 0:
                        raise InvalidPDF("PDF contains a broken page reference.")

                # CreationDate may be the scan date. Only use explicit book metadata.
                kind, value = doc.xref_get_key(-1, "Info/Edition")
                edition = (value.strip()[:100] or None) if kind == "string" else None
                kind, value = doc.xref_get_key(-1, "Info/Year")
                year = None
                if kind in {"string", "int"} and len(value) == 4 and value.isdecimal():
                    year = int(value)
                return PDFInfo(doc.page_count, edition, year)
        except (RuntimeError, IndexError, OverflowError, ValueError, pymupdf.mupdf.FzErrorBase):
            # PyMuPDF's failed constructor keeps its file stream in the traceback.
            # Leave the handler before raising so Windows can unlink the upload.
            pass
        raise InvalidPDF("PDF cannot be read.")
