@echo off
REM ============================================================
REM  Project Alpha - Windows launcher (CMD)
REM  Prepares .env (adds missing keys only), then starts the
REM  Next.js dev server on http://localhost:3000.
REM  The Python engine runs in CLI mode (spawned per call) -
REM  no separate engine process needed by default.
REM ============================================================
title Project Alpha - Server
cd /d "%~dp0..\.."

if not exist node_modules (
  echo Dependencies missing. Run scripts\windows\install_windows.bat first.
  pause & exit /b 1
)

REM Adds AUTH_SESSION_SECRET / live-trading flags only when absent.
node scripts\ensure_env.mjs >nul 2>nul

echo Starting Project Alpha on http://localhost:3000 ...
echo First run: create the owner password at http://localhost:3000/login
echo (Keep this window open. Press Ctrl+C to stop.)
echo.
call npm run dev
pause
