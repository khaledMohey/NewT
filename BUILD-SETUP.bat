@echo off
chcp 65001 >nul
title تساهيل - بناء نسخة العميل والتثبيت
cd /d "%~dp0"

echo.
echo ========================================
echo   بناء نسخة العميل وملف Setup
echo ========================================
echo.

echo [1/2] بناء نسخة العميل (Vite build)...
cd tasaheel_desktop
call npm run build
if errorlevel 1 (
    echo فشل البناء.
    pause
    exit /b 1
)

echo.
echo [2/2] بناء ملف التثبيت (Electron Builder)...
call npm run build:electron
if errorlevel 1 (
    echo فشل بناء Setup.
    pause
    exit /b 1
)

echo.
echo ========================================
echo   تم البناء بنجاح
echo   ملف Setup موجود في: tasaheel_desktop\dist-electron\
echo ========================================
echo.
explorer "%~dp0tasaheel_desktop\dist-electron"
pause
