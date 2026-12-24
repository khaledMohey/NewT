@echo off
chcp 65001 >nul
title تساهيل - بناء نسخة الويب للإنتاج
cd /d "%~dp0tasaheel_desktop"

echo.
echo ========================================
echo   بناء الويب للإنتاج (npm run build)
echo   يستخدم: .env.production
echo   API: http://128.140.127.179:8000
echo ========================================
echo.
echo ملاحظة: هذا البناء للسيرفر — لا يؤثر على اختبار localhost:5173
echo.

call npm run build
if errorlevel 1 (
    echo فشل البناء.
    pause
    exit /b 1
)

echo.
echo ========================================
echo   تم البناء بنجاح
echo   المجلد: tasaheel_desktop\dist
echo   انسخ dist إلى السيرفر عند الجاهزية
echo ========================================
echo.
pause
