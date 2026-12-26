# MedShelf progress

## 26 December 2026 — Inspection

- The selected workspace was empty with no Git history, prototype or earlier tests. A fresh backend follows the SRS structure.
- Read all seven pages of the 26 December 2026 SRS in Downloads. See [requirements index](docs/SRS.md).
- Confirmed Python 3.12.10, SQLite 3.49.1, FastAPI, PyMuPDF, multipart parsing and TestClient in the provided virtual environment. Tesseract is installed. No OCR or model runtime is needed for Phase 1.
- Found three readable PDFs in the local books folder. Original files stay outside the project.
- Standard shell directory creation and Git initialization failed in the OneDrive workspace. The editor can create source files here.

## Phase 1 backend results

| Requirement | Result | Evidence |
| --- | --- | --- |
| FR-1 single and batch uploads, persistence | Pass | One-file API tests and three local books in one live POST. Four complete PDFs matched byte for byte after a new Uvicorn process started. |
| FR-2 duplicates, open and remove | Pass | Byte-identical uploads returned 409 under a different name. Full and range reads returned 200 and 206. DELETE returned 204 for managed copies. A second restart showed an empty catalog. |
| NFR-2 rollback and restore | Pass for the local library | Tests simulate a failed stream, failed SQLite insert and interrupted writes. Duplicate batches roll back. Offline copy and restore verified the original metadata and bytes. Live SQLite integrity check returned `ok`. |
| NFR-3 type and size checks | Pass for local uploads | Wrong filename, MIME type, structure, empty content, truncation and password protection rejected. File and total body limits tested. |
| NFR-7 PDF abstraction | Pass for Phase 1 | A substitute reader worked with the same storage code. The real reader has separate unit tests. |
| Browser interface and later SRS targets | Not tested | Frontend belongs to Antigravity. Search, OCR, accounts, clinical workflows and deployment are outside Phase 1. |

### Test history and defects

- First full run had 25 passes and 1 failure. A file with a PDF header and end marker but invalid internals produced 503 instead of 422. The catalog rolled back, but the parser's traceback retained a Windows file handle and blocked immediate cleanup. Reopening the store cleared the temporary copy.
- After Pranjal approved the Phase 1 fix, the reader released the parser exception before raising the validation error. The original failing test and a new repeated file-handle regression test passed. Intermediate result was 27/27.
- Five direct PDF reader checks brought the final suite to **32 passed, 0 failed, 0 skipped** with Python 3.12.10 and pytest 9.2.0. No prior phases or existing tests were present. Run `python -B -m pytest -v` using the supplied environment.
- No known unresolved Phase 1 backend defects. The Windows Git discovery limitation is described below.

### Manual checks with local HTTP requests

Used an isolated temporary library and three separate Uvicorn processes on loopback. No patient data or external services were involved.

| Check | Observed |
| --- | --- |
| Three authorized local PDFs | 201. Page counts were 552, 3,174 and 702. SHA-256 matched the source files. Explicit edition and year fields were absent. |
| Renamed duplicate | 409. No extra entry. |
| Truncated and internally malformed PDF | Both 422. Only the three original managed copies remained. |
| Large synthetic PDF | 41,943,903 bytes accepted with 201. |
| Above the 100 MiB limit | 104,858,465 bytes rejected with 413. Four valid files remained. |
| Server restart and open | All four catalog records matched and all four returned complete original bytes. |
| Remove, then restart again | Four 204 responses. Zero records and zero managed files remained. Source hashes were unchanged. |

Stopped all test servers and cleaned up the temporary library. The default user library was not populated. No original books or credentials are tracked.

### Local release

The SRS specifies validation but leaves numeric limits open. This build uses 100 MiB per file, 20 files per request and 301 MiB total including multipart overhead. Uploads are all-or-nothing. See [API.md](API.md).

Windows blocked both a Git directory and a Git link under OneDrive. Local Git metadata is in `%LOCALAPPDATA%\MedShelf-Dev\med.git` with this project as its working tree. Use the [README Git commands](README.md#local-git-on-this-windows-machine) to access the local `phase-1` tag. No remote or push is involved.

Phase 1 closed pending approval at that time.

## D drive checkout

D:\MedShelf has a standard local Git checkout and stores library files in its ignored data directory. Start-MedShelf.cmd uses the existing Python 3.12 environment. The original Phase 1 tag is preserved.

Integrated the existing Phase 1 frontend with the local FastAPI server.
Full suite passed (36 tests). Headless Chrome loaded the root page, all nine CSS/JS assets and /api/books with HTTP 200 and rendered a synthetic catalog entry. The optional browser favicon request returned 404.

## Phase 2 - FR-3 and FR-4

Approved and implemented on `phase-2-ingestion`. Before changes, 36/36 Phase 1 tests passed. Prior live acceptance records covered large, duplicate and damaged files, persistence and browser integration. Tesseract reported English and orientation data installed.

FR-3 passed native, mixed and image-only extraction with actual English Tesseract on synthetic rotated and mildly blurred scans. FR-4 passed status, selective and batch retry, migration from a legacy catalog, and abrupt process termination during page two. Completed pages survived restart. The UI and deletion remained responsive during processing. Deletion removed stored text and pending pages.

Live Uvicorn checks interrupted a multipart upload before completion, restarted with zero books and zero managed files, then uploaded a blurry rotated scan. Its keyword was found on page 1 at 100% completion. Final suite passed 40/40 with zero skips. All test libraries were temporary. Accuracy on severely damaged scans and performance over the full medical collection remain unmeasured.
