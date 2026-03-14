@echo off
chcp 65001 >nul
title تساهيل - الديسكتوب فقط
echo تشغيل تطبيق الديسكتوب...
echo.
cd /d "%~dp0tasaheel_desktop"
set ELECTRON_RUN_AS_NODE=
call start-desktop.bat
pause
