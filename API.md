# MedShelf Library API · v0.1.0

Base URL is `http://127.0.0.1:8000`. [Interactive docs](http://127.0.0.1:8000/docs) and [OpenAPI](http://127.0.0.1:8000/openapi.json) are available while the server is running.

## Phase 2 ingestion

Start the local server to process existing and new books. Upload returns 201 once the book and its pending pages are committed. Poll processing status during extraction. Page numbers start at 1.

| Method | Endpoint | Result |
| --- | --- | --- |
| GET | `/api/books/{book_id}/processing` | 200 with `status`, `percentage`, `total_pages`, `completed_pages` and `failed_pages` (objects containing `number` and `error`). |
| POST | `/api/books/{book_id}/retry` | 202 with `queued_pages`. Omit parameters to retry all failed pages, or pass `?page_number=2`. Zero means no matching failed page. |
| GET | `/api/search?q=lighthouse&limit=25&offset=0` | 200 with a list of `book_id`, `book_name`, `page_number` and `snippet` for each matching completed page. No matches gives an empty list. |

Status progresses from `queued` to `processing`, then `completed` or `completed_with_errors`. Percentage counts attempted pages, including failures. Retrying can reduce it. Completed pages are searchable during processing. Search uses a literal, case-insensitive substring, 1-200 query characters, a limit of 1-100 and a nonnegative offset. Unknown book IDs return 404 and invalid parameters return 422.

One background worker runs with the local FastAPI process. Native text and English OCR are stored locally in SQLite. Deleting a book also removes pending work, extracted text and failure records.

## Antigravity integration

Use relative URLs from the same origin. A local development proxy can forward `/api` to FastAPI while preserving the browser's Host and Origin. Accepted hosts are `127.0.0.1` and `localhost`. A mismatched Origin returns 403. This is a local single-user study tool without login.

| Method | Path | Success |
| --- | --- | --- |
| GET | `/api/books` | 200, array of books, newest first. An empty library returns `[]`. |
| POST | `/api/books` | 201, array of added books in request order, even for one file |
| GET | `/api/books/{book_id}` | 200, inline `application/pdf`. A valid byte range returns 206. |
| DELETE | `/api/books?id={book_id}` | 204, no body. Removes one catalog entry and its managed copy. |

Use the UUID from the book object in both open and delete requests. The original upload source stays untouched. Never pass a filesystem path. Render names and editions as plain text.

### Upload

Send `multipart/form-data`. Repeat the same field name `files` once per PDF. Let the browser set the multipart boundary. Do not send extra text fields.

```javascript
const body = new FormData()
for (const file of selectedFiles) body.append("files", file)
const response = await fetch("/api/books", { method: "POST", body })
if (!response.ok) throw new Error(await response.text())
const addedBooks = await response.json()
```

- The current defaults are 1–20 files per request, 100 MiB per file, 301 MiB for the full multipart request including overhead. These limits are implementation choices. The SRS specifies size validation without numeric limits.
- Use plain filenames with a `.pdf` extension. The server accepts PDF, generic binary or unspecified MIME types, then verifies the header, trailer, readable page references and document structure. Empty files, damaged or repaired PDFs and PDFs that require a password are rejected. No text extraction runs.
- Uploads are atomic. A duplicate or invalid file cancels the entire batch. SHA-256 detects identical bytes even with different filenames. Different PDFs may share a filename.
- To open a book, link to its GET URL. On successful deletion, refresh the list without parsing a response body.

### Example book

```json
{
  "id": "4a2823ec-5cde-4435-9240-47ffc8fb5804",
  "name": "Sample Study Book.pdf",
  "sha256": "bd5ef8a16d8b423d9ac5df28fb50ed23a77b34239ad74794d96a55985d4df455",
  "size_bytes": 15680,
  "page_count": 8,
  "edition": null,
  "year": null,
  "added_at": "2026-12-26T14:00:00Z"
}
```

`added_at` is UTC. Edition and publication year use explicit PDF Info fields `Edition` and `Year` only. Display unknown values as “Not provided”. The app does not infer them from the filename or scan date.

### Errors

| Status | Meaning | Frontend action |
| --- | --- | --- |
| 400 | Invalid multipart request, too many files, unexpected text fields or invalid host | Check form and host. |
| 403 | Origin mismatch | Check the local proxy and use the same origin. |
| 404 | Unknown or unavailable book | Refresh the catalog. |
| 409 | Duplicate within the request or existing library | Remove the duplicate and retry the batch. |
| 413 | File or request too large | Split the batch or select a smaller file. |
| 416 | Invalid byte range | Request the file again without a range. |
| 422 | Missing input, invalid UUID or unacceptable PDF | Check the field or choose a readable PDF. |
| 503 | Storage unavailable | Check access, file locks and disk space. Reload the catalog before retrying. |

Application errors usually return a JSON `detail` string. FastAPI validation errors use a `detail` array. Some HTTP limits return plain text. Check the status first and handle either response type.

The local browser interface is served at `/`. Stylesheets and JavaScript modules are served at `/css/` and `/js/`.
