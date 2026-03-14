@echo off
chcp 65001 >nul
set REPO=https://github.com/Ahmedeid532003/tas.git
echo رفع المشروع إلى GitHub...
echo.

if "%GITHUB_TOKEN%"=="" (
    echo أدخل التوكن عند الطلب (كلمة المرور)
    set "USE_TOKEN="
) else (
    echo استخدام GITHUB_TOKEN من المتغير
    set "USE_TOKEN=%GITHUB_TOKEN%"
)

cd /d "%~dp0"
if not exist "tasaheel_desktop\package.json" (echo خطأ: شغّل من مجلد المشروع. & pause & exit /b 1)

where git >nul 2>&1
if errorlevel 1 (echo Git غير مثبت. & pause & exit /b 1)

if not exist .git (
    git init
    git branch -M main
    git add .
    git commit -m "Initial commit - Tasahel"
) else (
    git add .
    git diff --staged --quiet 2>nul || git commit -m "Update - Tasahel"
)

git remote remove origin 2>nul
if defined USE_TOKEN (
    git remote add origin https://Ahmedeid532003:%USE_TOKEN%@github.com/Ahmedeid532003/tas.git
) else (
    git remote add origin %REPO%
)
git push -u origin main

if errorlevel 1 (
    echo.
    echo الرفع فشل. جرّب: set GITHUB_TOKEN=توكنك ثم شغّل الملف مرة أخرى.
)
pause
