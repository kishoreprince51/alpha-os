@echo off
REM ============================================================
REM  Project Alpha OS - Windows installer (one-time)
REM
REM  AOS-02: every critical stage is checked and the script exits
REM  non-zero when a stage fails. Python dependencies go into a
REM  project-local virtual environment (.venv) - never into the
REM  global interpreter. Seeding is REQUIRED by default; set
REM  ALPHA_ALLOW_EMPTY_SEED=1 only when you intentionally want an
REM  empty database.
REM ============================================================
setlocal EnableExtensions
title Project Alpha OS - Installer
set "ROOT=%~dp0..\.."
pushd "%ROOT%" || (echo [ERROR] cannot enter %ROOT% & pause & exit /b 1)
set "VENV=.venv"
set "VPY=%ROOT%\%VENV%\Scripts\python.exe"

echo ============================================
echo  Project Alpha OS - AI Investment Committee
echo  Windows installer
echo  Project root: %ROOT%
echo ============================================

REM ---------- 1. prerequisites ----------
where python >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python 3.11+ not found on PATH.
  echo         Install from https://www.python.org/downloads/ and tick "Add Python to PATH".
  popd & pause & exit /b 1
)
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 20+ not found on PATH. Install from https://nodejs.org/
  popd & pause & exit /b 1
)
echo [1/9] Python and Node found:
python --version || (echo [ERROR] "python --version" failed & popd & pause & exit /b 1)
node --version || (echo [ERROR] "node --version" failed & popd & pause & exit /b 1)

echo [2/9] Checking Bun (the project scripts run through Bun)...
where bun >nul 2>nul
if errorlevel 1 (
  echo Bun not found - installing globally via npm...
  call npm install -g bun
  if errorlevel 1 (
    echo [ERROR] Automatic Bun install failed. Install it manually:
    echo         powershell -c "irm bun.sh/install.ps1 ^| iex"
    popd & pause & exit /b 1
  )
  where bun >nul 2>nul
  if errorlevel 1 (
    echo [ERROR] Bun is installed but not on PATH. Reopen this window and run the installer again.
    popd & pause & exit /b 1
  )
)
call bun --version || (echo [ERROR] "bun --version" failed & popd & pause & exit /b 1)

REM ---------- 2. project-local virtual environment ----------
echo [3/9] Creating the project Python virtual environment (%VENV%)...
if not exist "%VPY%" (
  python -m venv "%VENV%"
  if errorlevel 1 (
    echo [ERROR] "python -m venv %VENV%" failed. Install the venv module or reinstall Python.
    popd & pause & exit /b 1
  )
)
if not exist "%VPY%" (
  echo [ERROR] virtual environment interpreter not found at %VPY%
  popd & pause & exit /b 1
)
"%VPY%" --version || (echo [ERROR] the virtual environment interpreter does not run & popd & pause & exit /b 1)

echo [4/9] Installing Python engine dependencies into %VENV%...
"%VPY%" -m pip install --upgrade pip
if errorlevel 1 (
  echo [ERROR] "pip install --upgrade pip" failed inside the virtual environment.
  popd & pause & exit /b 1
)
"%VPY%" -m pip install -r engine\requirements.txt
if errorlevel 1 (
  echo [ERROR] installing engine\requirements.txt failed. Read the pip output above, fix the cause, then rerun.
  popd & pause & exit /b 1
)
"%VPY%" -c "import pandas, numpy" 
if errorlevel 1 (
  echo [ERROR] the engine dependencies are not importable from %VENV%.
  echo         Fix the pip errors above before continuing.
  popd & pause & exit /b 1
)

echo [5/9] Installing Node dependencies...
call bun install
if errorlevel 1 (
  echo [ERROR] "bun install" failed. Check the network and bun.lock, then rerun.
  popd & pause & exit /b 1
)

REM ---------- 3. environment file ----------
echo [6/9] Environment file (.env) + owner session signing key...
set "ALPHA_ENGINE_PYTHON=%VPY%"
node scripts\ensure_env.mjs
if errorlevel 1 (
  echo [ERROR] "node scripts\ensure_env.mjs" failed - .env was not prepared.
  popd & pause & exit /b 1
)

REM ---------- 4. database ----------
echo [7/9] Checking the database and applying the safe migration...
REM db_migrate.ts is backup-first and never uses "prisma db push", which would
REM drop the knowledge_fts index.
call bun run scripts/db_migrate.ts
if errorlevel 1 (
  echo [ERROR] database migration failed. Nothing was destroyed; read the log above.
  echo         Common fixes: stop any process holding db\custom.db, check DATABASE_URL in .env.
  popd & pause & exit /b 1
)
call bun run scripts/db_healthcheck.ts
if errorlevel 1 (
  echo [ERROR] the database health check failed - the schema is not usable.
  popd & pause & exit /b 1
)

echo [8/9] Seeding the deterministic MOCK dataset...
call bun run scripts/seed.ts
if errorlevel 1 (
  if /I "%ALPHA_ALLOW_EMPTY_SEED%"=="1" (
    echo [WARNING] seeding failed, but ALPHA_ALLOW_EMPTY_SEED=1 is set - continuing with an EMPTY database.
  ) else (
    echo [ERROR] seeding failed. The application needs the seed data.
    echo         Fix the seed error above, or set ALPHA_ALLOW_EMPTY_SEED=1 to accept an empty database.
    popd & pause & exit /b 1
  )
)

echo [9/9] Applying the office migration...
call bun run scripts/migrate_office.ts
if errorlevel 1 (
  echo [ERROR] the office migration failed. Repair it before starting the application.
  popd & pause & exit /b 1
)

echo.
echo Install complete.
echo   Engine python : %VPY%
echo   First run     : set AUTH_SESSION_SECRET and OWNER_SETUP_TOKEN in .env
echo                   then open http://localhost:3000/setup to initialize the owner.
echo   Start         : scripts\windows\start_windows.bat
echo   Health        : http://localhost:3000/api/health
popd
pause
exit /b 0
