@echo off
cd /d "%~dp0"

echo.
echo Starting Backend and Desktop...
echo.

start cmd /k "cd /d %~dp0tasaheel_backend && run.bat"

echo Waiting 10 seconds...
timeout /t 10 /nobreak >nul

start cmd /k "cd /d %~dp0tasaheel_desktop && run.bat"

timeout /t 6 /nobreak >nul
start http://localhost:5173

echo.
echo Done. Web: http://localhost:5173  Login: admin / admin123
echo.
pause
