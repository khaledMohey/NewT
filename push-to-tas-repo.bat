@echo off
chcp 65001 >nul
set REPO_URL=https://github.com/Ahmedeid532003/tas.git

echo ========================================
echo   رفع مشروع تساهيل إلى GitHub
echo   https://github.com/Ahmedeid532003/tas
echo ========================================
echo.

where git >nul 2>&1
if errorlevel 1 (
    echo [خطأ] Git غير مثبت. ثبّته من: https://git-scm.com/download/win
    pause
    exit /b 1
)

cd /d "%~dp0"
echo المجلد الحالي: %CD%
echo يجب أن ترى هنا: tasaheel_desktop, tasaheel_backend, README.md
echo.
if not exist "tasaheel_desktop\package.json" (
    echo [خطأ] لا يوجد tasaheel_desktop هنا. شغّل الملف من مجلد المشروع الرئيسي.
    pause
    exit /b 1
)

if not exist .git (
    echo [1/4] تهيئة Git...
    git init
    git branch -M main
)

echo [2/4] إضافة كل الملفات...
git add .
git status
for /f %%i in ('git status --short ^| find /c /v ""') do set COUNT=%%i
if %COUNT%==0 (
    echo.
    echo [تحذير] لا توجد ملفات مضافة. تحقق من .gitignore أو المجلد.
) else (
    echo.
    echo تم إضافة ملفات للرفع.
)

echo [3/4] عمل commit...
if not exist .git\refs\heads\main (
    git commit -m "Initial commit - Tasahel project"
) else (
    git diff --staged --quiet 2>nul
    if errorlevel 1 (
        git commit -m "Update - Tasahel project"
    ) else (
        echo لا توجد تغييرات جديدة لـ commit.
    )
)

echo [4/4] ربط المستودع والرفع...
git remote remove origin 2>nul
git remote add origin "%REPO_URL%"
git push -u origin main

if errorlevel 1 (
    echo.
    echo ===== الرفع فشل =====
    echo 1. تأكد أن المستودع موجود: https://github.com/Ahmedeid532003/tas
    echo 2. عند طلب كلمة المرور: استخدم Personal Access Token من GitHub
    echo 3. جرّب من Command Prompt لرؤية الخطأ كاملاً:
    echo    cmd /k "cd /d %CD% && git push -u origin main"
) else (
    echo.
    echo تم الرفع بنجاح: https://github.com/Ahmedeid532003/tas
)
echo.
pause
