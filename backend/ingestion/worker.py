import logging
import sqlite3
import subprocess
from threading import Event, Thread

from backend.ingestion.extract import extract_page

log = logging.getLogger(__name__)


class IngestionWorker:
    def __init__(self, pages):
        self.pages = pages
        self.stop = Event()

    def start(self):
        self.thread = Thread(target=self.run, name="medshelf-ingestion", daemon=True)
        self.thread.start()

    def close(self):
        self.stop.set()
        self.thread.join()

    def run(self):
        while not self.stop.is_set():
            try:
                row = self.pages.next_page()
                if row:
                    self.pages.active_book = row['book_id']
                    try:
                        self.process(*row)
                    finally:
                        self.pages.active_book = None
                    continue
            except sqlite3.Error:
                log.exception("Page queue unavailable")
            self.stop.wait(0.4)

    def process(self, book, number):
        try:
            text, method = extract_page(self.pages.books.files / f"{book}.pdf", number)
            error = None
        except Exception as exc:
            text, method = "", None
            if isinstance(exc, subprocess.TimeoutExpired):
                error = "OCR timed out"
            elif isinstance(exc, FileNotFoundError):
                error = "Missing PDF or OCR executable"
            else:
                error = f"Page extraction failed ({type(exc).__name__})"
        self.pages.finish(book, number, text, method, error)
