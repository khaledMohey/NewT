@echo off
chcp 65001 >nul
cd /d "%~dp0..\tasaheel_backend"
call venv\Scripts\activate.bat
echo.
echo استيراد العملاء من Excel...
echo ضع ملف Excel في هذا المجلد أو حدد المسار
echo.
set "EXCEL_PATH=%~1"
if "%EXCEL_PATH%"=="" set "EXCEL_PATH=pharmacy_customers.xlsx"
if not exist "%EXCEL_PATH%" (
    echo الملف غير موجود: %EXCEL_PATH%
    echo.
    echo الاستخدام: import_pharmacy_customers.bat "مسار_الملف.xlsx"
    echo مثال: import_pharmacy_customers.bat "C:\Users\...\أصحاب صيدليات مصر متصنفة (2).xlsx"
    pause
    exit /b 1
)
python manage.py import_pharmacy_customers "%EXCEL_PATH%"
echo.
pause
