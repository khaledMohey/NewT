@echo off
chcp 65001 >nul
echo ========================================
echo   رفع مشروع تساهيل (كامل) إلى GitHub
echo   ليعمل عليه أي مطور بعد الاستنساخ
echo ========================================
echo.

where git >nul 2>&1
if errorlevel 1 (
    echo [خطأ] Git غير مثبت أو غير مضاف إلى المسار.
    echo الرجاء تثبيت Git من: https://git-scm.com/download/win
    echo ثم أعد تشغيل هذا الملف.
    pause
    exit /b 1
)

cd /d "%~dp0"

if not exist .git (
    echo تهيئة المستودع...
    git init
    git add .
    git commit -m "Initial commit - Tasahel"
    git branch -M main
    echo.
    echo تم إنشاء المستودع المحلي وعمل أول commit.
) else (
    echo المستودع موجود. جاري إضافة التغييرات...
    git add .
    git status
    set /p do_commit="هل تريد عمل commit للتغييرات؟ (y/n): "
    if /i "%do_commit%"=="y" (
        set /p msg="رسالة الـ commit (أو Enter لاستخدام: Update): "
        if "%msg%"=="" set msg=Update
        git commit -m "%msg%"
    )
)

echo.
set /p repo_url="أدخل رابط المستودع على GitHub (مثال: https://github.com/username/Tasahel.git): "
if "%repo_url%"=="" (
    echo لم يتم إدخال رابط. إنهاء.
    pause
    exit /b 0
)

git remote remove origin 2>nul
git remote add origin "%repo_url%"
echo.
echo جاري الرفع إلى GitHub...
git push -u origin main
if errorlevel 1 (
    echo.
    echo إذا طُلب منك تسجيل الدخول، استخدم Personal Access Token بدل كلمة المرور.
    echo من GitHub: Settings - Developer settings - Personal access tokens
)
echo.
pause
