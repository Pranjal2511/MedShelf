from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse

from backend.library import (
    MAX_FILES,
    MAX_REQUEST_BYTES,
    Book,
    BookNotFound,
    DuplicateBook,
    InvalidUpload,
    TooLarge,
    Upload,
)
from backend.storage.books import BookStore

NOT_FOUND = {404: {"description": "Book not found"}}


def book_routes(store: BookStore) -> APIRouter:
    router = APIRouter(prefix="/api/books", tags=["Library"])

    @router.get("")
    def list_books() -> list[Book]:
        """List books, newest first."""
        return store.list_books()

    @router.post(
        "",
        status_code=201,
        max_body_size=MAX_REQUEST_BYTES,
        form_limits={"max_files": MAX_FILES, "max_fields": 0},
        responses={
            400: {"description": "Invalid multipart form or too many parts"},
            409: {"description": "Duplicate PDF in library or batch"},
            413: {"description": "File or request is too large"},
            422: {"description": "Missing, empty, invalid or password-protected PDF"},
        },
    )
    def add_books(
        files: Annotated[list[UploadFile], File(description="Repeat files for each PDF")],
    ) -> list[Book]:
        """Add all PDFs together or reject the whole request."""
        uploads = [Upload(f.filename or "", f.content_type, f.file) for f in files]
        try:
            return store.add(uploads)
        except DuplicateBook as exc:
            raise HTTPException(409, str(exc)) from exc
        except TooLarge as exc:
            raise HTTPException(413, str(exc)) from exc
        except InvalidUpload as exc:
            raise HTTPException(422, str(exc)) from exc

    @router.get(
        "/{book_id}",
        response_class=FileResponse,
        responses={
            200: {"content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}}},
            206: {"description": "Requested byte range of the PDF"},
            **NOT_FOUND,
        },
    )
    def open_book(book_id: UUID) -> FileResponse:
        """Open the stored copy in the browser's PDF viewer."""
        try:
            book, path = store.open_book(book_id)
        except BookNotFound as exc:
            raise HTTPException(404, str(exc)) from exc
        return FileResponse(
            path,
            media_type="application/pdf",
            filename=book.name,
            content_disposition_type="inline",
            headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
        )

    @router.delete("", status_code=204, responses=NOT_FOUND)
    def remove_book(book_id: Annotated[UUID, Query(alias="id")]) -> None:
        """Remove one managed copy by ID. The original file is untouched."""
        try:
            store.remove(book_id)
        except BookNotFound as exc:
            raise HTTPException(404, str(exc)) from exc

    return router
