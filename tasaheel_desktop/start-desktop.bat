@echo off
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=
echo تشغيل Vite...
start /B npm run dev:react
timeout /t 8 /nobreak >nul
echo تشغيل تطبيق الديسكتوب...
npx electron .
if errorlevel 1 (
    echo حدث خطأ في تشغيل الديسكتوب.
    echo جرب تشغيل: npm run dev
)
pause
