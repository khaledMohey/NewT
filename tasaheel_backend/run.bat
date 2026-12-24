@echo off
cd /d "%~dp0"
set PYTHON=C:\Users\DELL\AppData\Local\Python\bin\python.exe
if not exist "%PYTHON%" set PYTHON=python
if exist "venv\Scripts\python.exe" set PYTHON=venv\Scripts\python.exe
set TASAHEEL_ENV_FILE=.env.production
title Backend (production DB)
"%PYTHON%" manage.py init_core_tables 2>nul
"%PYTHON%" manage.py create_default_admin 2>nul
echo Server: http://localhost:8000
echo Database: tasaheel_db (from .env.production)
"%PYTHON%" manage.py runserver 0.0.0.0:8000
pause
