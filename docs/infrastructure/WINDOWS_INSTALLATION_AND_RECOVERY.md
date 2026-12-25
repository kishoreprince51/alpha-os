# Alpha OS — Windows Installation and Recovery

**Date:** 2026-12-25  
**Phase:** 5  
**Platform**: Windows 10/11 (64-bit)

## 1. Prerequisites

| Dependency | Version | Check Command (PowerShell) | Install |
|---|---|---|---|
| Bun | 1.4.4+ | `bun --version` | https://bun.sh/docs/installation |
| Node.js | 20+ | `node --version` | https://nodejs.org/ |
| Python | 3.11+ | `python --version` | https://www.python.org/downloads/ |
| Git | 2.40+ | `git --version` | https://git-scm.com/download/win |
| PowerShell | 5.1+ | `$PSVersionTable.PSVersion` | Built-in |

**Note**: All commands below use PowerShell. Git Bash is also supported for Unix-style commands.

## 2. Installation Procedure

### 2.1 Clone Repository

```powershell
git clone https://github.com/kishoreprince51/alpha-os.git
cd alpha-os
```

### 2.2 Install Dependencies

```powershell
bun install
```

**Expected**: Installs all Node.js dependencies. Takes 1-3 minutes depending on connection.

### 2.3 Generate Prisma Client

```powershell
bunx prisma generate
```

**Expected**: Generates Prisma client from `prisma/schema.prisma`.

### 2.4 Configure Environment

```powershell
Copy-Item .env.example .env
# Edit .env with your preferred editor (notepad, VS Code, etc.)
notepad .env
```

**Minimum required changes**:
- Set `AUTH_SESSION_SECRET` to a strong random string (32+ chars)
- Set `OWNER_SETUP_TOKEN` to a strong random string (32+ chars)
- Verify `LIVE_TRADING_ENABLED=false` and `ENABLE_LIVE_ORDER_EXECUTION=false`

### 2.5 Initialize Database

```powershell
bun run db:migrate
```

**Expected**: Creates `db/custom.db` with all tables, FTS5 indexes, and runs integrity checks.

### 2.6 Seed Database (Optional)

```powershell
bun run db:seed
```

**Expected**: Populates reference data (instruments, market sources, etc.).

### 2.7 Build Production

```powershell
bun run build
```

**Expected**: Creates `.next/standalone/` with production build. Takes 2-5 minutes.

### 2.8 Start Server

```powershell
bun run start
```

**Expected**: Starts on `http://127.0.0.1:3000`. Output mirrored to `server.log`.

### 2.9 Verify Health

```powershell
curl http://127.0.0.1:3000/api/health
```

**Expected**: JSON with `status: "UP"` or `"DEGRADED"` (DEGRADED acceptable if LLM not configured).

### 2.10 Bootstrap Owner (First Run Only)

```powershell
curl -X POST http://127.0.0.1:3000/api/auth/setup `
  -H "content-type: application/json" `
  -d '{"setupToken":"YOUR_OWNER_SETUP_TOKEN","ownerName":"Owner","username":"owner","password":"YOUR_PASSWORD","confirmPassword":"YOUR_PASSWORD","recoveryMethod":"EMAIL"}'
```

## 3. Development Mode

```powershell
# Hot-reload dev server
bun run dev
# → http://127.0.0.1:3000
```

## 4. Common Windows Issues and Fixes

### 4.1 Python Not Found

**Error**: `ENGINE_PYTHON=python` not found  
**Fix**: 
```powershell
# Check Python is in PATH
python --version
# If not, set ENGINE_PYTHON to full path
$env:ENGINE_PYTHON = "C:\Python311\python.exe"
```

### 4.2 Bun Not Found

**Error**: `bun: command not found`  
**Fix**: 
```powershell
# Install Bun
powershell -c "irm bun.sh/install.ps1 | iex"
# Restart PowerShell
```

### 4.3 Database Locked (SQLITE_BUSY)

**Error**: `database is locked`  
**Fix**: 
- Ensure only one Next.js instance is running
- Close any DB browser tools (DB Browser for SQLite, etc.)
- Restart the application

### 4.4 Port Already in Use

**Error**: `EADDRINUSE: address already in use :::3000`  
**Fix**:
```powershell
# Find process using port 3000
netstat -ano | findstr :3000
# Kill process (replace PID)
taskkill /PID <PID> /F
```

### 4.5 Build Fails (Missing .next/standalone)

**Error**: `production build not found (.next/standalone/server.js)`  
**Fix**: Run `bun run build` first, then `bun run start`

### 4.6 Path Issues with Spaces

**Error**: Commands fail with paths containing spaces  
**Fix**: Quote paths in PowerShell:
```powershell
bun run scripts/db_snapshot.ts "db/custom.db" "db/backups/backup.db"
```

## 5. Recovery Procedures

### 5.1 Application Won't Start

1. Check `server.log` for errors
2. Run health check: `bun run db:check`
3. Verify `.env` exists and has required variables
4. Rebuild: `bun run build`
5. Restart: `bun run start`

### 5.2 Database Corruption Recovery

```powershell
# 1. List backups
Get-ChildItem db\backups\*.db | Sort-Object LastWriteTime -Descending

# 2. Restore (dry-run first)
bun run db:restore db\backups\<latest>.db db\custom.db

# 3. Execute restore
bun run db:restore db\backups\<latest>.db db\custom.db --confirm --allow-overwrite

# 4. Verify
bun run db:check
```

### 5.3 Interrupted Installation Recovery

If installation was interrupted:

1. **Check what's installed**:
   ```powershell
   Test-Path node_modules       # Dependencies
   Test-Path .next\standalone   # Build
   Test-Path db\custom.db       # Database
   Test-Path .env               # Configuration
   ```

2. **Resume from failure point**:
   - Missing `node_modules` → `bun install`
   - Missing `.next/standalone` → `bun run build`
   - Missing `db/custom.db` → `bun run db:migrate`
   - Missing `.env` → `Copy-Item .env.example .env` then edit

3. **Full reset (data loss!)**:
   ```powershell
   Remove-Item -Recurse -Force node_modules, .next
   Remove-Item db\custom.db, db\custom.db-wal, db\custom.db-shm -ErrorAction SilentlyContinue
   bun install
   bunx prisma generate
   bun run db:migrate
   bun run build
   ```

### 5.4 Update Procedure

```powershell
# 1. Backup database first
bun scripts/db_snapshot.ts db\custom.db db\backups\pre-update-$(Get-Date -Format "yyyyMMdd-HHmmss").db

# 2. Pull latest code
git pull origin feature/alpha-os-futuristic-frontend

# 3. Install new dependencies
bun install

# 4. Generate Prisma client
bunx prisma generate

# 5. Migrate database
bun run db:migrate

# 6. Rebuild
bun run build

# 7. Restart
bun run start
```

**Safety**: Update never overwrites user data. Database migration creates backup first. Git pull may conflict with local changes — resolve manually.

### 5.5 Log Inspection

```powershell
# View server log (last 50 lines)
Get-Content server.log -Tail 50

# Search for errors
Select-String -Path server.log -Pattern "ERROR|FATAL|error:" | Select-Object -Last 20

# Clear log (after archiving)
Rename-Item server.log server.log.old
```

### 5.6 Safe Shutdown

```powershell
# Graceful shutdown: Ctrl+C in the terminal running bun run start
# Or find and kill the process:
Get-Process -Name "bun" | Stop-Process -Force
```

### 5.7 Service Restart

```powershell
# Restart the application
# 1. Stop (Ctrl+C or kill process)
# 2. Start
bun run start
```

## 6. Verification Checklist

After installation or recovery, verify:

- [ ] `bun --version` returns 1.4.4+
- [ ] `python --version` returns 3.11+
- [ ] `bun run db:check` returns `dbConnect=ok`
- [ ] `curl http://127.0.0.1:3000/api/health` returns `status: UP` or `DEGRADED`
- [ ] `LIVE_TRADING_ENABLED=false` in `.env`
- [ ] `ENABLE_LIVE_ORDER_EXECUTION=false` in `.env`
- [ ] No `.env` file committed to git (`git status` shows clean for .env)
- [ ] At least one backup exists in `db/backups/`

## 7. Tested Environments

| Environment | OS | Bun | Python | Status |
|---|---|---|---|---|
| Development | Windows 11 | 1.4.4 | 3.11 | VERIFIED (this session) |
| CI | Ubuntu 22.04 | 1.4.4 | 3.11 | VERIFIED (GitHub Actions) |
| Docker | Linux (Alpine) | 1.4.4 | 3.11 | NOT TESTED (Dockerfile exists, not built) |
