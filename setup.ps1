# ============================================================
#  PROJECT ALPHA OS - setup / safe repair (Windows PowerShell 5.1)
#
#  Safe to re-run any time. It NEVER deletes data:
#   - backs up .env before repairing it (never overwrites set keys)
#   - backs up db\custom.db (VACUUM INTO snapshot) before any schema change
#   - schema sync runs through scripts/db_migrate.ts which PRESERVES the
#     knowledge_fts* FTS5 tables (prisma db push alone would drop them!)
#   - the mock market seed only runs when the database has NO instruments;
#     an existing database keeps its market records untouched
#
#  No login is configured: the password system was removed and the app
#  opens directly at http://localhost:3000.
#
#  Usage:
#    .\setup.ps1     first install OR safe repair (idempotent)
# ============================================================

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
if (-not $Root) { $Root = (Get-Location).Path }
Set-Location -LiteralPath $Root

function Write-Step([string]$msg)  { Write-Host ""; Write-Host "==> $msg" -ForegroundColor Cyan }
function Write-Ok([string]$msg)    { Write-Host "    $msg" -ForegroundColor Green }
function Write-Info([string]$msg)  { Write-Host "    $msg" }
function Write-Warn2([string]$msg) { Write-Host "    $msg" -ForegroundColor Yellow }
function Write-Fail([string]$msg)  { Write-Host "    $msg" -ForegroundColor Red }

$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$PortableDbUrl = 'file:../db/custom.db'
$Script:FailedSteps = 0
$Script:StepTimings = New-Object System.Collections.Generic.List[string]

function Start-StepTimer { $Script:StepT0 = [System.Diagnostics.Stopwatch]::StartNew() }
function Stop-StepTimer([string]$name) {
    $Script:StepT0.Stop()
    $Script:StepTimings.Add(("{0,-38} {1,5} s" -f $name, [math]::Round($Script:StepT0.Elapsed.TotalSeconds, 1)))
}
function Fail-Step([string]$msg, [int]$exitCode) {
    Write-Fail $msg
    $Script:FailedSteps++
    if ($exitCode -gt 0) { exit $exitCode }
}

# Finds a python command that actually runs and is Python 3.9+.
function Get-WorkingPythonCommand {
    foreach ($cmd in @('python', 'py -3', 'python3')) {
        try {
            $out = $null
            if ($cmd -eq 'py -3') { $out = & py -3 --version 2>&1 }
            else { $out = & $cmd --version 2>&1 }
            if ($LASTEXITCODE -eq 0 -and (($out -join ' ') -match 'Python 3')) { return $cmd }
        } catch { }
    }
    return $null
}

# Returns $true when the file: URL uses an absolute path whose parent
# folder does not exist on this machine (the "Error code 14" situation).
function Test-BrokenDbUrl([string]$url) {
    if (-not $url) { return $false }
    if (-not $url.StartsWith('file:')) { return $false }
    $p = $url.Substring(5)
    $q = $p.IndexOf('?')
    if ($q -ge 0) { $p = $p.Substring(0, $q) }
    $isAbs = ($p -match '^[A-Za-z]:[\\/]') -or $p.StartsWith('\\') -or $p.StartsWith('/')
    if (-not $isAbs) { return $false }
    $parent = Split-Path -Parent $p
    if (-not $parent) { $parent = $p }
    return (-not (Test-Path -LiteralPath $parent))
}

# Ensures .env exists with a working DATABASE_URL and ENGINE_PYTHON.
# NEVER overwrites keys the user has already set (secrets stay secret);
# only adds missing keys and repairs a provably broken DATABASE_URL.
# Nothing is ever printed back, so no key value leaks to the terminal.
function Ensure-EnvFile {
    $script:EnvPath = Join-Path $Root '.env'
    $required = @{
        'DATABASE_URL'   = $PortableDbUrl
        'ENGINE_MODE'    = 'cli'
        'ALPHA_AUTONOMY' = 'on'
    }

    if (-not (Test-Path -LiteralPath $script:EnvPath)) {
        Write-Step 'Creating .env (none found)'
        $py = Get-WorkingPythonCommand
        if (-not $py) { $py = 'python3' }
        $content = @"
# Project Alpha OS - local environment (gitignored, never commit)
# Created by setup.ps1 on $(Get-Date -Format 'yyyy-MM-dd HH:mm')
# See .env.example for the meaning of every variable.

# SQLite - RELATIVE url: Prisma resolves it against the prisma\ folder, so it
# always points at <project>\db\custom.db on any machine.
DATABASE_URL=$PortableDbUrl

# Python interpreter for the quant engine
ENGINE_PYTHON=$py
ENGINE_MODE=cli

ALPHA_AUTONOMY=on
LIVE_TRADING_ENABLED=false
"@
        [System.IO.File]::WriteAllText($script:EnvPath, $content, $Utf8NoBom)
        Write-Ok ".env created (ENGINE_PYTHON=$py)"
        return
    }

    # .env exists - inspect and repair in memory (backup only if changed)
    $text = [System.IO.File]::ReadAllText($script:EnvPath)
    $changed = $false

    # --- DATABASE_URL (the only key that may be REPAIRED, never blindly set) ---
    $m = [regex]::Match($text, '(?m)^\s*DATABASE_URL\s*=\s*(.*)\s*$')
    $currentUrl = ''
    if ($m.Success) { $currentUrl = $m.Groups[1].Value.Trim() }
    if (-not $m.Success) {
        $text = $text.TrimEnd("`r", "`n") + "`r`nDATABASE_URL=$PortableDbUrl`r`n"
        $changed = $true
        Write-Warn2 "DATABASE_URL was missing - added $PortableDbUrl"
    } elseif (Test-BrokenDbUrl $currentUrl) {
        $text = [regex]::Replace($text, '(?m)^(\s*DATABASE_URL\s*=\s*).*$', ('${1}' + $PortableDbUrl))
        $changed = $true
        Write-Warn2 "DATABASE_URL pointed to a folder that does not exist on this machine:"
        Write-Warn2 "  old: $currentUrl"
        Write-Warn2 "  new: $PortableDbUrl  (this was the cause of 'SQLite error code 14')"
    } else {
        Write-Ok "DATABASE_URL = $currentUrl"
    }

    # --- ENGINE_PYTHON (python3 rarely works on Windows) ---
    $py = Get-WorkingPythonCommand
    if ($py) {
        $m = [regex]::Match($text, '(?m)^\s*ENGINE_PYTHON\s*=\s*(.*)\s*$')
        $cur = ''
        if ($m.Success) { $cur = $m.Groups[1].Value.Trim() }
        if ($cur -ne $py) {
            if ($m.Success) {
                $text = [regex]::Replace($text, '(?m)^(\s*ENGINE_PYTHON\s*=\s*).*$', ('${1}' + $py))
            } else {
                $text = $text.TrimEnd("`r", "`n") + "`r`nENGINE_PYTHON=$py`r`n"
            }
            $changed = $true
            Write-Info "ENGINE_PYTHON set to '$py' (detected working interpreter)"
        }
    }

    # --- report (never print values of) integration keys ---
    $integrationKeys = @('ZAI_API_KEY','NVIDIA_API_KEY','GITHUB_TOKEN','TELEGRAM_BOT_TOKEN','KITE_API_KEY','OLLAMA_URL')
    $present = @()
    foreach ($k in $integrationKeys) {
        $km = [regex]::Match($text, ('(?m)^\s*' + $k + '\s*=\s*(\S+)'))
        if ($km.Success) { $present += $k }
    }
    if ($present.Count) { Write-Ok ("integration keys present in .env: " + ($present -join ', ')) }
    else { Write-Info 'no integration keys in .env yet (optional - see .env.example)' }

    if ($changed) {
        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        Copy-Item -LiteralPath $script:EnvPath -Destination (Join-Path $Root ".env.bak-$stamp") -Force
        [System.IO.File]::WriteAllText($script:EnvPath, $text, $Utf8NoBom)
        Write-Warn2 "backup written: .env.bak-$stamp"
        Write-Ok '.env updated (backup kept)'
    } else {
        Write-Ok '.env looks good - no changes needed'
    }
}

# ============================================================
# Main
# ============================================================
Write-Host '============================================================' -ForegroundColor DarkCyan
Write-Host '  PROJECT ALPHA OS - setup / safe repair' -ForegroundColor DarkCyan
Write-Host "  project root: $Root" -ForegroundColor DarkCyan
Write-Host '  this tool never deletes data; reruns are safe' -ForegroundColor DarkCyan
Write-Host '============================================================' -ForegroundColor DarkCyan

# ---- 0. shell check ----
Write-Step 'Checking shell'
$psMajor = $PSVersionTable.PSVersion.Major
if ($psMajor -ge 6) {
    Write-Warn2 "PowerShell $($PSVersionTable.PSVersion) detected - this script targets Windows PowerShell 5.1 but runs fine here."
} else {
    Write-Ok "Windows PowerShell $($PSVersionTable.PSVersion) detected"
}

# ---- 1. toolchain ----
Write-Step 'Checking required software'
Start-StepTimer
$bun = Get-Command bun -ErrorAction SilentlyContinue
if ($bun) {
    $bunVer = (bun --version)
    Write-Ok "bun $bunVer"
    try {
        $bunMajor = [int]($bunVer.Split('.')[0])
        if ($bunMajor -lt 1) { Write-Warn2 "bun $bunVer is old - 1.1+ recommended (bun upgrade)" }
    } catch { }
} else {
    Write-Fail 'bun was NOT found.'
    Write-Fail 'Install it (PowerShell):  powershell -c "irm bun.sh/install.ps1 | iex"'
    Write-Fail 'Then CLOSE and REOPEN this PowerShell window and re-run .\setup.ps1'
    exit 1
}
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
    $nodeVer = (node --version)
    Write-Ok "node $nodeVer"
    try {
        $nodeMajor = [int]($nodeVer.TrimStart('v').Split('.')[0])
        if ($nodeMajor -lt 18) { Write-Warn2 "node $nodeVer is old - 18+ recommended (start.ps1 uses it to launch Next.js)" }
    } catch { }
} else {
    Write-Warn2 'node not found (optional - bun runs everything, but node is the preferred dev-server runtime)'
}
$py = Get-WorkingPythonCommand
if ($py) {
    $pyVer = (& { if ($py -eq 'py -3') { py -3 --version } else { & $py --version } }) 2>&1
    Write-Ok "python found: $py ($pyVer)"
} else {
    Write-Warn2 'python not found - optional (quant engine + mock seeding need Python 3.9+)'
    Write-Warn2 'install Python 3.11+ from python.org (check "Add to PATH"), then re-run .\setup.ps1'
}
Stop-StepTimer 'toolchain check'

# ---- 2. .env ----
Write-Step 'Environment configuration (.env)'
Start-StepTimer
Ensure-EnvFile
# Adds ONLY missing keys (AUTH_SESSION_SECRET for owner sessions, live-trading
# flags, engine mode). Never overwrites anything the owner has already set.
& node scripts/ensure_env.mjs
if ($LASTEXITCODE -ne 0) { Write-Warn2 'env helper reported a problem - continuing (it only adds missing keys)' }
Stop-StepTimer 'environment config'

# ---- 3. dependencies ----
Write-Step 'Dependencies (bun install - idempotent, repairs copied folders)'
Start-StepTimer
& bun install
if ($LASTEXITCODE -ne 0) { Fail-Step 'bun install failed - read the message above.' 1 }
Stop-StepTimer 'dependencies'
Write-Ok 'dependencies OK'

# ---- 4. prisma client (always regenerate: fast, fixes stale clients) ----
Write-Step 'Prisma client generation'
Start-StepTimer
$prismaCli = Join-Path (Join-Path (Join-Path (Join-Path $Root 'node_modules') 'prisma') 'build') 'index.js'
$generated = $false
if ($node -and (Test-Path -LiteralPath $prismaCli)) {
    & node $prismaCli generate
    $generated = ($LASTEXITCODE -eq 0)
} 
if (-not $generated) {
    & bunx prisma generate
    $generated = ($LASTEXITCODE -eq 0)
}
if (-not $generated) { Fail-Step 'prisma generate failed.' 1 }
Stop-StepTimer 'prisma generate'
Write-Ok 'prisma client generated'

# ---- 5. database: SAFE migration (backup + FTS preservation + verify) ----
Write-Step 'Database (safe migration - FTS preserved, backup first)'
Start-StepTimer
$dbFile = Join-Path $Root 'db\custom.db'
$dbWasFresh = -not (Test-Path -LiteralPath $dbFile)
New-Item -ItemType Directory -Force -Path (Join-Path $Root 'db') | Out-Null

if ($dbWasFresh) {
    Write-Info 'no database yet - a fresh one will be created (and backed up before any future change)'
} else {
    $sizeMb = [math]::Round((Get-Item -LiteralPath $dbFile).Length / 1MB, 2)
    Write-Ok "existing database found ($sizeMb MB) - it will be backed up, then migrated non-destructively"
}

# scripts/db_migrate.ts:
#   - sets WAL + busy_timeout
#   - VACUUM INTO backup into db\backups\ (verified readable)
#   - generates the prisma diff SQL, SKIPS every knowledge_fts* statement
#   - ABORTS on destructive changes to regular tables unless --allow-destructive
#   - applies additive statements with SQLITE_BUSY retry
#   - ensures the FTS virtual table independently
#   - verifies integrity + row counts after
& bun run scripts/db_migrate.ts
$migCode = $LASTEXITCODE
if ($migCode -eq 2) {
    Fail-Step ('The schema diff wants to DROP existing tables. NOTHING was changed.' + "`n" +
               '    This means prisma/schema.prisma removed/renamed a model that has data.' + "`n" +
               '    Review the list above; if you really want the data loss, run:' + "`n" +
               '        bun run scripts/db_migrate.ts --allow-destructive') 2
} elseif ($migCode -ne 0) {
    Fail-Step 'database migration failed - read the messages above (nothing was force-deleted; a verified backup exists in db\backups).' 1
}
Stop-StepTimer 'database migration'
Write-Ok 'database schema in sync (knowledge_fts preserved)'

# ---- 6. office singletons + agent profiles (idempotent upserts) ----
Write-Step 'Office singletons + agent profiles (idempotent)'
Start-StepTimer
& bun run scripts/migrate_office.ts
if ($LASTEXITCODE -ne 0) {
    Fail-Step 'migrate_office failed (singleton ensure) - see above.' 1
} else {
    Write-Ok 'office singletons ensured (scheduler, telegram, kronos agent)'
}
Stop-StepTimer 'office singletons'

Write-Step 'Alpha 3.0 organisation (19 departments, roster, skills)'
Start-StepTimer
& bun run scripts/migrate_alpha3.ts
if ($LASTEXITCODE -ne 0) {
    Fail-Step 'migrate_alpha3 failed - see above.' 1
} else {
    Write-Ok 'departments, roster, budget config, skills registry ensured'
}
Stop-StepTimer 'alpha3 organisation'

Write-Step 'Market Data Engineering department (providers, calendar)'
Start-StepTimer
& bun run scripts/migrate_market_data.ts
if ($LASTEXITCODE -ne 0) {
    Fail-Step 'migrate_market_data failed - see above.' 1
} else {
    Write-Ok 'provider registry + agent profiles + verified calendar ensured'
}
Stop-StepTimer 'market-data department'

Write-Step 'Investment Office v4 (owner finance + CEO knowledge backfill)'
Start-StepTimer
# --conditions react-server: migrate_v4 imports the knowledge module which is
# marked "server-only"; the react-server condition satisfies the guard outside Next.js.
& bun --conditions react-server scripts/migrate_v4.ts
if ($LASTEXITCODE -ne 0) {
    Fail-Step 'migrate_v4 failed - see above.' 1
} else {
    Write-Ok 'owner finance singleton + knowledge backfill done (existing FTS rows untouched)'
}
Stop-StepTimer 'office v4 + knowledge'

# ---- 7. market data seed: ONLY when the database has no instruments ----
Write-Step 'Market data (deterministic MOCK-labelled dataset)'
Start-StepTimer
$seedNeeded = $true
if (Test-Path -LiteralPath $dbFile) {
    $hc = (& bun run scripts/db_healthcheck.ts) -join "`n"
    if ($hc -match 'instruments=(\d+)') {
        $n = [int]$Matches[1]
        if ($n -gt 0) {
            $seedNeeded = $false
            Write-Ok "existing market data preserved ($n instruments - NOT reseeded; reruns never wipe market records)"
        }
    }
}
if ($seedNeeded) {
    if ($py) {
        Write-Info 'seeding fresh database (43 instruments, ~21,500 MOCK-labelled bars - development dataset)'
        & bun run scripts/seed.ts
        if ($LASTEXITCODE -ne 0) {
            Write-Warn2 'seeding failed - the app still runs; retry later with: bun run scripts/seed.ts'
        } else {
            Write-Ok 'seeded (every value labelled MOCK - never presented as real market data)'
        }
    } else {
        Write-Warn2 'python not found - skipped seeding. The app runs, but with no market data.'
        Write-Warn2 'install Python 3.11+ (Add to PATH), then run:  .\setup.ps1'
    }
}
Stop-StepTimer 'market data seed'

# ---- 8. final verification ----
Write-Step 'Final verification'
Start-StepTimer
$verify = (& bun run scripts/db_healthcheck.ts) -join "`n"
Write-Info $verify
$verifyOk = $true
if ($verify -notmatch 'dbConnect=ok') { $verifyOk = $false; Write-Fail 'database connection check FAILED' }
if ($verify -match 'dbJournal=(\w+)') {
    if ($Matches[1] -ne 'wal') { $verifyOk = $false; Write-Fail ("journal mode is " + $Matches[1] + ", expected wal") }
    else { Write-Ok 'database: WAL journal mode active' }
}
if ($verify -match 'dbIntegrity=(\w+)') {
    if ($Matches[1] -ne 'ok') { $verifyOk = $false; Write-Fail ('integrity check: ' + $Matches[1]) }
    else { Write-Ok 'database: integrity check passed' }
}
if ($verify -match 'knowledgeFtsRows=(-?\d+)') {
    if ([int]$Matches[1] -lt 0) { Write-Warn2 'knowledge FTS table missing (CEO retrieval will be empty until documents are indexed)' }
    else { Write-Ok ("knowledge FTS index: " + $Matches[1] + " rows") }
}
if ($verify -match 'knowledgeInSync=(\w+)') {
    if ($Matches[1] -ne 'true') { Write-Warn2 'knowledge chunks and FTS rows differ - run: bun run scripts/migrate_v4.ts' }
    else { Write-Ok 'knowledge: chunks and FTS rows in sync' }
}
if (-not $verifyOk) { Fail-Step 'verification FAILED - see above.' 1 }
Stop-StepTimer 'final verification'

# ---- summary ----
Write-Host ''
Write-Host '============================================================' -ForegroundColor Green
Write-Host '  SETUP COMPLETE' -ForegroundColor Green
Write-Host '============================================================' -ForegroundColor Green
if ($Script:StepTimings.Count) {
    Write-Host '  step timings:' -ForegroundColor Green
    foreach ($t in $Script:StepTimings) { Write-Host "    $t" -ForegroundColor Green }
}
Write-Host '  Start the app :  .\start.ps1' -ForegroundColor Green
Write-Host '  Open          :  http://localhost:3000' -ForegroundColor Green
Write-Host '  Health check  :  http://localhost:3000/api/health' -ForegroundColor Green
Write-Host '  Login         :  owner account - first run creates the password at /login' -ForegroundColor Green
Write-Host '============================================================' -ForegroundColor Green
if ($Script:FailedSteps -gt 0) { exit 1 }
