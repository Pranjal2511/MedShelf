/**
 * Thin client for MedShelf Library API v0.1.0.
 * Uses relative same-origin URLs only.
 */

const BOOKS_URL = "/api/books";

export class ApiError extends Error {
  constructor(status, message, rawDetail = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.rawDetail = rawDetail;
  }
}

const STATUS_FALLBACKS = {
  400: "Invalid upload request. Check the selected files and host.",
  403: "Request blocked because the origin does not match the local MedShelf server.",
  404: "Book not found. Refresh the catalog to sync with the server.",
  409: "Duplicate PDF detected in the batch or existing library. Remove it and retry.",
  413: "File or upload batch exceeds the size limit (100 MiB/file, 301 MiB/batch).",
  416: "Invalid byte range requested for this PDF.",
  422: "One or more selected files are missing, empty, damaged, or password-protected.",
  503: "Library storage is temporarily unavailable. Check disk space and retry.",
};

async function parseErrorResponse(response) {
  let detail = null;
  let message = STATUS_FALLBACKS[response.status] || `Request failed (HTTP ${response.status}).`;

  try {
    const contentType = response.headers.get("content-type") || "";
    const text = await response.text();
    if (text) {
      if (contentType.includes("application/json")) {
        const parsed = JSON.parse(text);
        detail = parsed.detail ?? parsed;
        if (typeof parsed.detail === "string" && parsed.detail.trim()) {
          message = parsed.detail.trim();
        } else if (Array.isArray(parsed.detail) && parsed.detail.length > 0) {
          const msgs = parsed.detail
            .map((item) => (typeof item === "string" ? item : item?.msg))
            .filter(Boolean);
          if (msgs.length > 0) message = msgs.join(" ");
        }
      } else {
        const trimmed = text.trim();
        if (trimmed && trimmed.length < 300) {
          message = trimmed;
        }
      }
    }
  } catch {
    // Keep fallback message for unreadable error bodies.
  }

  return new ApiError(response.status, message, detail);
}

/**
 * Fetch all books (newest first).
 * @returns {Promise<Array<object>>}
 */
export async function listBooks() {
  let response;
  try {
    response = await fetch(BOOKS_URL, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
  } catch {
    throw new ApiError(
      0,
      "Cannot reach the MedShelf server. Make sure the local backend is running on the same origin."
    );
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const data = await response.json();
  if (!Array.isArray(data)) {
    throw new ApiError(500, "Unexpected response format from /api/books.");
  }
  return data;
}

/**
 * Upload 1–20 PDFs atomically using repeated "files" fields.
 * @param {File[]} files
 * @returns {Promise<Array<object>>}
 */
export async function uploadBooks(files) {
  const body = new FormData();
  for (const file of files) {
    body.append("files", file);
  }

  let response;
  try {
    response = await fetch(BOOKS_URL, {
      method: "POST",
      body,
    });
  } catch {
    throw new ApiError(
      0,
      "Upload failed due to a network error. Verify the backend is running and retry."
    );
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return response.json();
}

/**
 * Build the inline PDF URL for preview or opening in a new tab.
 * @param {string} bookId
 * @returns {string}
 */
export function getBookPdfUrl(bookId) {
  return `${BOOKS_URL}/${encodeURIComponent(bookId)}`;
}

/**
 * Delete a single managed book copy by UUID.
 * Returns void on HTTP 204 without parsing a body.
 * @param {string} bookId
 * @returns {Promise<void>}
 */
export async function deleteBook(bookId) {
  const url = `${BOOKS_URL}?id=${encodeURIComponent(bookId)}`;
  let response;
  try {
    response = await fetch(url, {
      method: "DELETE",
    });
  } catch {
    throw new ApiError(
      0,
      "Could not reach the server to remove this book. Please try again."
    );
  }

  if (response.status === 204) {
    return;
  }

  throw await parseErrorResponse(response);
}

/**
 * Fetch Phase 2 processing status for a single book.
 * @param {string} bookId
 * @returns {Promise<{status:string, percentage:number, total_pages:number, completed_pages:number, failed_pages:Array<{number:number, error:string}>}>}
 */
export async function getBookProcessing(bookId) {
  const url = `${BOOKS_URL}/${encodeURIComponent(bookId)}/processing`;
  let response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "Unable to fetch extraction status from the local server.");
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return response.json();
}

/**
 * Retry failed pages for a book. Omit pageNumber to retry all failed pages.
 * @param {string} bookId
 * @param {number|null} [pageNumber]
 * @returns {Promise<{queued_pages:number}>}
 */
export async function retryBookPages(bookId, pageNumber = null) {
  let url = `${BOOKS_URL}/${encodeURIComponent(bookId)}/retry`;
  if (pageNumber !== null && pageNumber !== undefined) {
    url += `?page_number=${encodeURIComponent(String(pageNumber))}`;
  }
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { Accept: "application/json" },
    });
  } catch {
    throw new ApiError(0, "Unable to reach the server to retry failed pages.");
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return response.json();
}

/**
 * Search extracted text across completed pages (literal, case-insensitive substring).
 * @param {string} query
 * @param {object} [options]
 * @param {number} [options.limit=25]
 * @param {number} [options.offset=0]
 * @returns {Promise<Array<{book_id:string, book_name:string, page_number:number, snippet:string}>>}
 */
export async function searchExtractedText(query, { limit = 25, offset = 0 } = {}) {
  const params = new URLSearchParams({
    q: query,
    limit: String(limit),
    offset: String(offset),
  });
  let response;
  try {
    response = await fetch(`/api/search?${params.toString()}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "Cannot reach the MedShelf server for search.");
  }

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const data = await response.json();
  if (!Array.isArray(data)) {
    throw new ApiError(500, "Unexpected response format from /api/search.");
  }
  return data;
}
