"""Run with python -m uvicorn backend.main:app --host 127.0.0.1."""

import logging
import os
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from backend.api.ingestion import ingestion_routes
from backend.ingestion.worker import IngestionWorker
from backend.storage.pages import PageStore
from backend.api.books import book_routes
from backend.ingestion.pdf import PDFReader, PyMuPDFReader
from backend.library import MAX_FILE_BYTES
from backend.storage.books import BookStore

log = logging.getLogger(__name__)


def data_directory() -> Path:
    if configured := os.environ.get("MEDSHELF_DATA_DIR"):
        return Path(configured).expanduser().resolve()
    return Path(__file__).resolve().parents[1] / "data"


def create_app(
    root: Path | None = None,
    *,
    reader: PDFReader | None = None,
    max_file_bytes: int = MAX_FILE_BYTES,
) -> FastAPI:
    store = BookStore(root or data_directory(), reader or PyMuPDFReader(), max_file_bytes)

    pages = PageStore(store)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        store.initialize()
        worker = IngestionWorker(pages)
        worker.start()
        try:
            yield
        finally:
            worker.close()

    app = FastAPI(
        title="MedShelf",
        version="0.1.0",
        description="Local study library. Upload only PDFs you have permission to use.",
        lifespan=lifespan,
    )

    @app.middleware("http")
    async def local_browser_only(request: Request, call_next):
        # Cross-site HTML forms can submit a multipart POST even without CORS.
        origin = request.headers.get("origin")
        if origin and origin != str(request.base_url).rstrip("/"):
            return JSONResponse({"detail": "Use the local application origin."}, status_code=403)
        return await call_next(request)

    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    @app.exception_handler(sqlite3.Error)
    @app.exception_handler(OSError)
    async def storage_error(request: Request, exc: Exception):
        log.error("Library storage operation failed (%s)", type(exc).__name__)
        return JSONResponse({"detail": "Library storage is unavailable."}, status_code=503)

    app.include_router(book_routes(store), responses={503: {"description": "Storage unavailable"}})
    app.include_router(ingestion_routes(pages))
    frontend = Path(__file__).resolve().parents[1] / "frontend"

    @app.get("/", include_in_schema=False)
    def library_page() -> FileResponse:
        return FileResponse(frontend / "index.html")

    for directory in ("css", "js"):
        app.mount(f"/{directory}", StaticFiles(directory=frontend / directory), name=directory)
    return app


app = create_app()
