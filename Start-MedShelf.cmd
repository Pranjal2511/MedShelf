@echo off
cd /d "%~dp0"
"%USERPROFILE%\.venv\Scripts\python.exe" -B -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
if errorlevel 1 pause
