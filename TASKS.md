# MedShelf tasks

## Phase 1 — Medical Book Library

- [x] Inspect the workspace, dependencies and the seven-page SRS.
- [x] Establish SRS folders and exclude books, secrets and runtime files from Git.
- [x] FR-1. Store one or several PDFs, list them and verify persistence.
- [x] FR-2. Detect duplicates, open PDFs and remove a selected book.
- [x] Check validation, failed uploads, recovery, backups and the PDF reader interface.
- [x] Document the [API](API.md) and [local run commands](README.md) for Antigravity.
- [x] Run all tests and the manual checks on SRS page 6. [Record defects and evidence](PROGRESS.md).
- [x] Tag the passing revision locally as `phase-1`.

Frontend implementation is assigned to Antigravity. Pranjal approved Phase 2.

- [x] Serve the existing Phase 1 frontend from FastAPI.

## Phase 2 - Ingestion

- [x] Verify Phase 1 acceptance records and rerun all 36 existing tests.
- [x] FR-3. Extract native text, OCR scanned pages and store one-based page numbers with their books.
- [x] FR-4. Process in the background, show progress, list failed pages and retry them.
- [x] Backfill existing books, queue new uploads, resume after restart and cascade deletions.
- [x] Implement basic keyword search, document endpoints and verify a scanned book through live HTTP.
- [x] Verify blurry and rotated input, damaged input, interrupted upload and process restart.
