from uuid import UUID
from fastapi import APIRouter, HTTPException, Query


def ingestion_routes(pages):
    router = APIRouter(tags=["Ingestion"])

    @router.get("/api/books/{book_id}/processing")
    def status(book_id: UUID):
        result = pages.status(str(book_id))
        if result is None:
            raise HTTPException(404, "Book not found")
        return result

    @router.post("/api/books/{book_id}/retry", status_code=202)
    def retry(book_id: UUID, page_number: int | None = Query(None, ge=1)):
        count = pages.retry(str(book_id), page_number)
        if count is None:
            raise HTTPException(404, "Book not found")
        return {"queued_pages": count}

    @router.get("/api/search")
    def search(q: str = Query(min_length=1, max_length=200), limit: int = Query(25, ge=1, le=100),
               offset: int = Query(0, ge=0)):
        if not q.strip():
            raise HTTPException(422, "Enter a keyword")
        return pages.search(q.strip(), limit, offset)

    return router
