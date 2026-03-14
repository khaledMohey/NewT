@echo off
cd /d "%~dp0"
set PYTHON=C:\Users\DELL\AppData\Local\Python\bin\python.exe
if not exist "%PYTHON%" set PYTHON=python
title Backend
"%PYTHON%" manage.py init_core_tables 2>nul
"%PYTHON%" manage.py create_default_admin 2>nul
echo Server: http://localhost:8000
"%PYTHON%" manage.py runserver 0.0.0.0:8000
pause
