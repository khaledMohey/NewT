@echo off
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=
title Desktop
start /B npm run dev:react
timeout /t 10 /nobreak >nul
npx electron .
pause
