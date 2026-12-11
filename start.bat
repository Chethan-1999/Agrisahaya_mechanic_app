@echo off
REM Quick start script for AgriSahaya project
REM This script sets up and runs the development server

echo.
echo ======================================
echo   AgriSahaya - Quick Start
echo ======================================
echo.

REM Set up PATH
for /f "tokens=*" %%i in ('reg query "HKEY_LOCAL_MACHINE\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" /v PATH ^| findstr /i path') do set "SYSPATH=%%i"
for /f "tokens=*" %%i in ('reg query "HKEY_CURRENT_USER\Environment" /v PATH ^| findstr /i path') do set "USERPATH=%%i"

REM Check Node.js
echo [1/3] Checking Node.js...
if exist "C:\Program Files\nodejs\node.exe" (
    echo ✓ Node.js found
    "C:\Program Files\nodejs\node.exe" --version
) else (
    echo ✗ Node.js not found. Please install from https://nodejs.org/
    pause
    exit /b 1
)

REM Check dependencies
echo.
echo [2/3] Checking npm packages...
if exist "node_modules" (
    echo ✓ Dependencies installed
) else (
    echo Installing dependencies...
    call "C:\Program Files\nodejs\npm.cmd" install
)

REM Check .env file
echo.
echo [3/3] Checking .env configuration...
if exist ".env" (
    echo ✓ .env file found
    echo Please ensure Firebase credentials are filled in .env file
) else (
    echo ✗ .env file not found. Creating from .env.example...
    copy .env.example .env
    echo ⚠ Please fill in Firebase credentials in .env file before running dev server
)

echo.
echo ======================================
echo   Ready to start!
echo ======================================
echo.
echo Choose which app to run:
echo   1) Mechanic App (Technician UI) - http://localhost:5173
echo   2) Admin App (Admin UI) - http://localhost:5174
echo   3) Exit
echo.

set /p choice="Enter your choice (1-3): "

if "%choice%"=="1" (
    echo Starting Mechanic App...
    call "C:\Program Files\nodejs\npm.cmd" run dev
) else if "%choice%"=="2" (
    echo Starting Admin App...
    echo Note: Admin app uses port 5174
    call "C:\Program Files\nodejs\npm.cmd" run dev -- --config vite.admin.config.ts
) else (
    echo Exiting...
    exit /b 0
)

pause
