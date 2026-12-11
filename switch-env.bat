@echo off
REM Environment Switcher for Firebase Multi-Environment Setup
REM Usage: switch-env.bat [dev|prod|show]

setlocal enabledelayedexpansion

if "%1%"=="" (
    goto show_current
) else if "%1%"=="dev" (
    goto switch_dev
) else if "%1%"=="development" (
    goto switch_dev
) else if "%1%"=="prod" (
    goto switch_prod
) else if "%1%"=="production" (
    goto switch_prod
) else if "%1%"=="show" (
    goto show_current
) else (
    echo.
    echo [ERROR] Invalid environment: %1%
    echo.
    goto usage
)

:switch_dev
echo.
echo [*] Switching to DEVELOPMENT environment...
if not exist ".env.development" (
    echo [ERROR] .env.development file not found!
    echo.
    echo Please create .env.development with your Dev Firebase credentials:
    echo   VITE_FIREBASE_API_KEY=your-dev-key
    echo   VITE_FIREBASE_AUTH_DOMAIN=agrisahay-mechanic-app-dev.firebaseapp.com
    echo   VITE_FIREBASE_PROJECT_ID=agrisahay-mechanic-app-dev
    echo   ...
    echo.
    goto end
)
copy /Y ".env.development" ".env" >nul
if %errorlevel% equ 0 (
    echo [+] ✓ Switched to DEVELOPMENT
    echo [+] Firebase Project: agrisahay-mechanic-app-dev
    echo [+] File: .env ^(from .env.development^)
    echo.
    echo [!] Next: npm run dev
    echo.
) else (
    echo [ERROR] Failed to switch to development
)
goto end

:switch_prod
echo.
echo [*] Switching to PRODUCTION environment...
if not exist ".env.production" (
    echo [ERROR] .env.production file not found!
    echo.
    echo Please create .env.production with your Prod Firebase credentials:
    echo   VITE_FIREBASE_API_KEY=your-prod-key
    echo   VITE_FIREBASE_AUTH_DOMAIN=agrisahay-mechanic-app.firebaseapp.com
    echo   VITE_FIREBASE_PROJECT_ID=agrisahay-mechanic-app
    echo   ...
    echo.
    goto end
)
copy /Y ".env.production" ".env" >nul
if %errorlevel% equ 0 (
    echo [+] ✓ Switched to PRODUCTION
    echo [+] Firebase Project: agrisahay-mechanic-app
    echo [+] File: .env ^(from .env.production^)
    echo.
    echo [!] Next: npm run dev
    echo.
) else (
    echo [ERROR] Failed to switch to production
)
goto end

:show_current
echo.
echo [i] Current Environment Configuration:
echo.
if exist ".env" (
    echo --- Current .env ---
    for /f "tokens=*" %%a in ('findstr /R "VITE_FIREBASE_PROJECT_ID" .env') do (
        echo %%a
    )
    for /f "tokens=*" %%a in ('findstr /R "VITE_FIREBASE_AUTH_DOMAIN" .env') do (
        echo %%a
    )
    echo.
) else (
    echo [!] No .env file found. Create one or switch environments first.
    echo.
)
goto end

:usage
echo Usage: switch-env.bat [dev^|prod^|show]
echo.
echo Examples:
echo   switch-env.bat dev              - Switch to development
echo   switch-env.bat production       - Switch to production
echo   switch-env.bat show             - Show current environment
echo   switch-env.bat help             - Show this help
echo.
echo After switching, run:
echo   npm run dev    - Start development server
echo.

:end
endlocal
