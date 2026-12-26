# MedShelf requirements index

Source of truth is Pranjal's seven-page *MedShelf: SRS and project documentation*, dated 26 December 2026. This is a working index for tests. The original PDF remains outside Git.

## Study use and ownership (pp. 1–2, 7)

Run on the user's own machine. Use only authorized PDF copies and synthetic cases. No final diagnosis, prescribing, dosing advice, image analysis or public self-diagnosis. Clinical use is outside the project at this stage. Keep books and credentials out of Git. Antigravity owns the browser interface.

## Phase 1 — Medical Book Library (pp. 2–6)

| ID | Acceptance check |
| --- | --- |
| FR-1 | Add one PDF or several, list them and retain them across server restarts. |
| FR-2 | Identify duplicate files by content, open a stored PDF and remove an individual book. |
| NFR-2 | A failed upload leaves no partial book. Keep the local catalog and files together for backup and restore. |
| NFR-3 | Check file type and size. Accounts and hosted HTTPS are outside this local phase. |
| NFR-7 | Keep the PDF reader replaceable behind an interface. |

Use FastAPI in `backend/api/`, isolated PyMuPDF access in `backend/ingestion/`, SQLite and local files in `backend/storage/`. The browser uses only the API. Page 4 specifies GET, POST and DELETE on `/api/books`. Keep the book name and hash. Show edition and year when known. Never infer an edition from the upload date.

Run module and integration tests for normal, wrong and empty inputs. Run the entire suite each phase. Manually exercise duplicate, damaged and large PDFs and restart the server. Record pass, fail or untested with evidence, including open bugs. Do not skip or weaken tests. Report bugs and wait for approval before fixing them. Tag a passing revision locally as `phase-1`. Wait for explicit approval before the next phase.

## Later phases, outside the current scope (pp. 2–7)

| Phase | Requirements | Exit check |
| --- | --- | --- |
| 2 | FR-3, FR-4 page extraction, OCR, status and failed pages | Search a scanned book. |
| 3 | FR-5 keyword and semantic retrieval with book and page, React interface | At least 85% top-five retrieval over 100 reviewed questions. |
| 4 | FR-6 through FR-9 structured intake, urgent alerts before analysis, cited answers and weak-evidence fallback | At least 95% supported claims, at least 90% correct abstentions and 100% listed emergency alerts. |
| 5 | FR-10, FR-11 editable reports, human review before export and patient records | Synthetic case through PDF export. |
| 6 | FR-12 accounts, isolation, audit, privacy and user testing | Security, restore and user checks pass. |

NFR-1 proposes search under 3 seconds and analysis under 20 seconds with 20 books. NFR-4 to NFR-6 address privacy, traceability and accessible interfaces. Targets are unmeasured here. Later evaluation requires a medically reviewed test set.
