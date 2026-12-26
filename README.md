# MedShelf · Phase 1

Local study library for Windows and Python 3.12. Antigravity owns the frontend. The backend currently manages PDFs only. No patient data, OCR, search or AI calls are needed.

## Run locally

1. Project folder mein PowerShell kholen. Existing virtual environment mein dependencies pehle se installed hain.
2. Server start karein.

```powershell
$python = Join-Path $HOME '.venv\Scripts\python.exe'
& $python -B -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

3. [Swagger UI](http://127.0.0.1:8000/docs) mein `POST /api/books` kholen. **Try it out** se ek ya kai authorized PDFs select karke **Execute** karein.
4. `GET /api/books` se ID lein. Browser mein `http://127.0.0.1:8000/api/books/<id>` se book kholen.
5. Server ko **Ctrl+C** se rokein. Wahi command dobara chalakar verify karein ki books ab bhi dikh rahi hain.

Keep the server on loopback. There are no accounts in this phase. For integration, read the [API contract](API.md) and [OpenAPI schema](http://127.0.0.1:8000/openapi.json). The interactive docs may load Swagger assets from a CDN. Library requests and PDFs stay local.

## Tests

Project root se poora suite chalayein. Tests temporary folders aur generated PDFs use karte hain.

```powershell
& "$HOME\.venv\Scripts\python.exe" -B -m pytest -v
```

For a fresh Python 3.12 environment, install `requirements-dev.txt` for development or `requirements.txt` for runtime. The existing environment was used without changing packages.

## Storage and restore

- Default location is `%LOCALAPPDATA%\MedShelf`. The folder contains `library.sqlite3` and `books\<id>.pdf`. An absolute `MEDSHELF_DATA_DIR` set before starting the server overrides it. Use a dedicated private local directory.
- Backup ke liye pehle server band karein. Poora data folder ek encrypted local drive par copy karein. Catalog aur PDF copies saath rakhein.
- Restore ke liye backup ko ek naye folder mein copy karein. PowerShell mein `$env:MEDSHELF_DATA_DIR` ko us folder ke full path par set karein. Server start karke listing aur kuch PDFs verify karein. Purana data tab tak sambhaal kar rakhein.
- MedShelf does not encrypt backup media. Keep books, database files, backups and credentials outside the repository. Only use copies you have permission to use.

## Project map

| Path | Responsibility |
| --- | --- |
| `backend/main.py` | App factory, local browser access, startup and errors |
| `backend/api/books.py` | FastAPI library routes |
| `backend/library.py` | Book model, filename and size checks, SHA-256 |
| `backend/storage/books.py` | SQLite, private copies, transactional cleanup and recovery |
| `backend/ingestion/pdf.py` | Replaceable PDF reader for structural validation only |
| `tests/` | Unit and API tests |
| `frontend/` | Reserved for Antigravity |
| `backend/retrieval/`, `backend/analysis/`, `backend/reports/` | Empty SRS folders reserved for later phases |

See [requirements](docs/SRS.md), [tasks](TASKS.md) and [verification history](PROGRESS.md).

## Local Git on this Windows machine

Windows blocked a `.git` directory and link in the OneDrive workspace. The local repository in `%LOCALAPPDATA%\MedShelf-Dev\med.git` uses this project as its working tree. Plain `git status` and automatic editor detection are unavailable in this folder. Use the following commands on this machine.

```powershell
$repo = Join-Path $env:LOCALAPPDATA 'MedShelf-Dev\med.git'
git --git-dir="$repo" status
git --git-dir="$repo" show --stat phase-1
```

Git history is local to this computer. The library and Git metadata live in separate directories.
