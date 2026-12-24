@echo off
chcp 65001 >nul
title تساهيل — starttest
cd /d "%~dp0"

echo.
echo ========================================
echo   تشغيل نسخة الاختبار (Test)
echo   الويب:   http://localhost:5173
echo   الباكند: http://localhost:8000
echo   قاعدة:   tasaheel_test
echo ========================================
echo.

set PYTHON=python
if exist "tasaheel_backend\venv\Scripts\python.exe" set PYTHON=tasaheel_backend\venv\Scripts\python.exe

echo [1/2] الباكند...
start "Tasahel TEST Backend" cmd /k "cd /d "%~dp0tasaheel_backend" && set TASAHEEL_ENV_FILE=.env.test && "%PYTHON%" manage.py init_core_tables 2>nul && "%PYTHON%" manage.py create_default_admin 2>nul && echo. && echo http://localhost:8000 ^| DB: tasaheel_test && echo. && "%PYTHON%" manage.py runserver 127.0.0.1:8000"

timeout /t 4 /nobreak >nul

echo [2/2] الويب...
start "Tasahel TEST Web" cmd /k "cd /d "%~dp0tasaheel_desktop" && npm run dev:react"

echo.
echo افتح: http://localhost:5173
echo دخول افتراضي: admin / admin123
echo لإيقاف التيست: اقفل النافذتين
echo السيرفر 128.140.127.179 لا يتأثر
echo.
pause
