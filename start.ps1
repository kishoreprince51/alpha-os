# ============================================================
#  PROJECT ALPHA OS - one-command launcher (Windows PowerShell 5.1)
#
#  Starts the dev server on http://localhost:3000 after checking
#  Bun, .env, the database folder, the Prisma client and the database
#  connection (with integrity + WAL verification). Auto-repairs a
#  broken DATABASE_URL (backs up .env first).
#
#  After launching it POLLS /api/health and prints a real component
#  status table (database, FTS, LLM, CEO, scheduler, telegram, engine),
#  then stays attached until the server exits.
#
#  Dependency validation accepts EVERY install layout: bun-on-Windows
#  installs compiled .exe shims in node_modules\.bin, npm installs
#  .cmd/.ps1 shims, bun/npm on Linux+macOS install extensionless shims,
#  and every layout ships the real CLI entry at
#  node_modules\next\dist\bin\next - any of these counts as installed.
#  Valid installs are NEVER reinstalled. Next.js is started by running
#  that CLI entry with node directly, independent of .bin shims.
#
#  Bundler: WEBPACK. Next.js 16 defaults to Turbopack, which crashed
#  with "FATAL ERROR: Zone Allocation failed - process out of memory"
#  on this machine. Webpack dev mode is verified working, so we pass
#  --webpack explicitly and clean .next when switching bundlers
#  (mixed Turbopack/Webpack state causes "Cannot find module .../chunks/..."
#  server errors after a crash).
#
#  Usage:   .\start.ps1
#  Stop:    Ctrl+C in this window (the server is shut down cleanly)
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
$LaunchT0 = [System.Diagnostics.Stopwatch]::StartNew()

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

# Validates the 'next' install under $root across package-manager layouts.
function Test-NextInstall([string]$root) {
    $nm = Join-Path $root 'node_modules'
    $binDir = Join-Path $nm '.bin'
    $nextDir = Join-Path $nm 'next'
    $script:NextPkgJson = Join-Path $nextDir 'package.json'
    $script:NextDistBin = Join-Path (Join-Path (Join-Path $nextDir 'dist') 'bin') 'next'
    $candidates = @(
        (Join-Path $binDir 'next.exe'),
        (Join-Path $binDir 'next.cmd'),
        (Join-Path $binDir 'next.ps1'),
        (Join-Path $binDir 'next')
    )
    $script:NextShimFound = $null
    foreach ($p in $candidates) {
        if (Test-Path -LiteralPath $p) { $script:NextShimFound = $p; break }
    }
    $hasNm = Test-Path -LiteralPath $nm
    $hasPkg = Test-Path -LiteralPath $script:NextPkgJson
    $hasLauncher = ($null -ne $script:NextShimFound) -or (Test-Path -LiteralPath $script:NextDistBin)
    return ($hasNm -and $hasPkg -and $hasLauncher)
}

Write-Host '============================================================' -ForegroundColor DarkCyan
Write-Host '  PROJECT ALPHA OS - starting' -ForegroundColor DarkCyan
Write-Host "  project root: $Root" -ForegroundColor DarkCyan
Write-Host '============================================================' -ForegroundColor DarkCyan

# ---- 1. toolchain ----
Write-Step 'Checking Bun'
$bun = Get-Command bun -ErrorAction SilentlyContinue
if ($bun) {
    Write-Ok ("bun " + (bun --version))
} else {
    Write-Fail 'bun was NOT found. Install it first:'
    Write-Fail '  powershell -c "irm bun.sh/install.ps1 | iex"'
    Write-Fail 'Then reopen PowerShell. Guide: WINDOWS_SETUP.md'
    exit 1
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCmd) {
    Write-Ok ("node " + (node --version) + "  (used to launch Next.js)")
} else {
    Write-Warn2 'node not on PATH - Next.js will be launched via bunx instead'
}

# ---- 2. .env ----
Write-Step 'Environment (.env)'
$envPath = Join-Path $Root '.env'
if (-not (Test-Path -LiteralPath $envPath)) {
    Write-Fail '.env not found. Run the one-time setup first:'
    Write-Fail '  .\setup.ps1'
    exit 1
}
$text = [System.IO.File]::ReadAllText($envPath)
$m = [regex]::Match($text, '(?m)^\s*DATABASE_URL\s*=\s*(.*)\s*$')
$currentUrl = ''
if ($m.Success) { $currentUrl = $m.Groups[1].Value.Trim() }
if (Test-BrokenDbUrl $currentUrl) {
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    Copy-Item -LiteralPath $envPath -Destination (Join-Path $Root ".env.bak-$stamp") -Force
    $text = [regex]::Replace($text, '(?m)^(\s*DATABASE_URL\s*=\s*).*$', ('${1}' + $PortableDbUrl))
    [System.IO.File]::WriteAllText($envPath, $text, $Utf8NoBom)
    Write-Warn2 "DATABASE_URL pointed to a missing folder - repaired automatically:"
    Write-Warn2 "  old: $currentUrl"
    Write-Warn2 "  new: $PortableDbUrl   (backup: .env.bak-$stamp)"
} else {
    Write-Ok "DATABASE_URL = $currentUrl"
}

# Owner sessions need AUTH_SESSION_SECRET to sign cookies. Adds it only when
# missing (and the hard-disabled live-trading flags); never overwrites.
& node scripts/ensure_env.mjs
if ($LASTEXITCODE -ne 0) { Write-Warn2 'env helper reported a problem - continuing (it only adds missing keys)' }

# ---- 3. dependencies + prisma client ----
Write-Step 'Dependencies'
$depsOk = Test-NextInstall $Root
if (-not $depsOk) {
    Write-Fail 'Dependencies missing or broken (this happens when the project folder was copied).'
    Write-Fail ("    node_modules folder    : " + $(if (Test-Path -LiteralPath (Join-Path $Root 'node_modules')) { 'present' } else { 'MISSING' }))
    Write-Fail ("    next package manifest  : " + $(if (Test-Path -LiteralPath $NextPkgJson) { 'present' } else { 'MISSING' }))
    Write-Fail ("    next CLI entry / shim  : " + $(if ($NextShimFound) { $NextShimFound } elseif (Test-Path -LiteralPath $NextDistBin) { $NextDistBin } else { 'MISSING' }))
    Write-Fail 'Run the one-time setup, it repairs them:  .\setup.ps1'
    exit 1
}
$nextVersion = ''
try {
    $vm = [regex]::Match([System.IO.File]::ReadAllText($NextPkgJson), '"version"\s*:\s*"([^"]+)"')
    if ($vm.Success) { $nextVersion = ' v' + $vm.Groups[1].Value }
} catch { }
Write-Ok ("node_modules OK (next$nextVersion)")

$prismaClient = Join-Path $Root 'node_modules\.prisma\client\index.js'
if (-not (Test-Path -LiteralPath $prismaClient)) {
    Write-Info 'Prisma client missing - generating...'
    $prismaCli = Join-Path (Join-Path (Join-Path (Join-Path $Root 'node_modules') 'prisma') 'build') 'index.js'
    if ($nodeCmd -and (Test-Path -LiteralPath $prismaCli)) {
        & node $prismaCli generate
    } else {
        & bunx prisma generate
    }
    if ($LASTEXITCODE -ne 0) { Write-Fail 'prisma generate failed.'; exit 1 }
    Write-Ok 'prisma client generated'
} else {
    Write-Ok 'prisma client present'
}

# ---- 4. database ----
Write-Step 'Database'
$dbDir = Join-Path $Root 'db'
if (-not (Test-Path -LiteralPath $dbDir)) {
    New-Item -ItemType Directory -Force -Path $dbDir | Out-Null
    Write-Info 'db\ folder created'
}
$dbFile = Join-Path $dbDir 'custom.db'
if (Test-Path -LiteralPath $dbFile) {
    $sizeMb = [math]::Round((Get-Item -LiteralPath $dbFile).Length / 1MB, 1)
    Write-Ok "db\custom.db present ($sizeMb MB)"
} else {
    Write-Warn2 'db\custom.db not found - it will be created, but the schema must be pushed first.'
    Write-Warn2 'If you have never run .\setup.ps1, stop and run it now.'
}

$hcT0 = [System.Diagnostics.Stopwatch]::StartNew()
$hc = ''
try { $hc = (& bun run scripts/db_healthcheck.ts) -join "`n" } catch { $hc = "error: $_" }
$hcT0.Stop()
if ($hc -match 'dbConnect=ok') {
    Write-Ok ("database connection: OK (" + [math]::Round($hcT0.Elapsed.TotalSeconds, 1) + "s incl. WAL/FTS verification)")
    if ($hc -match 'dbJournal=(\w+)') { if ($Matches[1] -eq 'wal') { Write-Ok 'journal mode: WAL (concurrent-read safe)' } else { Write-Warn2 ("journal mode: " + $Matches[1] + " (expected wal) - another process may have reset it") } }
    if ($hc -match 'dbIntegrity=ok') { Write-Ok 'integrity: ok' }
    if ($hc -match 'knowledgeInSync=false') { Write-Warn2 'knowledge FTS out of sync - run .\setup.ps1 to repair (non-destructive backfill)' }
} else {
    Write-Fail 'database connection FAILED:'
    Write-Fail $hc
    Write-Fail 'Most likely fixes: WINDOWS_SETUP.md "Common Windows issues", or re-run .\setup.ps1'
    exit 1
}

# ---- 5. build state ----
Write-Step 'Build state (.next)'
$nextDir = Join-Path $Root '.next'
$bundlerFile = Join-Path $nextDir '.alpha-bundler'
$lastBundler = ''
if (Test-Path -LiteralPath $bundlerFile) {
    $lastBundler = ([System.IO.File]::ReadAllText($bundlerFile)).Trim()
}
if ((Test-Path -LiteralPath $nextDir) -and $lastBundler -ne 'webpack') {
    # Either a fresh checkout, or remains of a Turbopack build / a crashed run.
    # Stale chunk references break the server with module-not-found errors.
    try {
        Remove-Item -LiteralPath $nextDir -Recurse -Force -ErrorAction Stop
        Write-Warn2 ".next contained a non-webpack build ('$lastBundler') - cleaned to avoid stale chunk errors"
    } catch {
        Write-Warn2 "could not fully clean .next ($_). If the server later reports missing chunks, close this window and delete the .next folder manually."
    }
}
if (-not (Test-Path -LiteralPath $nextDir)) {
    New-Item -ItemType Directory -Force -Path $nextDir | Out-Null
}
[System.IO.File]::WriteAllText($bundlerFile, 'webpack', $Utf8NoBom)
Write-Ok 'bundler: webpack (stable on this machine; Turbopack OOM-crashed)'

# ---- 6. port ----
Write-Step 'Port 3000'
$portBusy = $false
$portOwnerPid = $null
try {
    $conn = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
    if ($conn) { $portBusy = $true; $portOwnerPid = ($conn | Select-Object -First 1).OwningProcess }
} catch {
    $netstat = netstat -ano | Select-String ':3000\s.*LISTENING'
    if ($netstat) {
        $portBusy = $true
        if ($netstat -match '(\d+)\s*$') { $portOwnerPid = $Matches[1] }
    }
}
if ($portBusy) {
    $ownerName = ''
    try { if ($portOwnerPid) { $ownerName = (Get-Process -Id ([int]$portOwnerPid) -ErrorAction SilentlyContinue).ProcessName } } catch { }
    Write-Warn2 "Port 3000 is ALREADY in use (PID ${portOwnerPid}$([string]::Join('', @(" $ownerName" | Where-Object { $_ }))))"
    Write-Warn2 'Another server is running - often a second copy of this project or an orphaned node.exe.'
    if ($ownerName) {
        Write-Warn2 ("To stop it:   taskkill /PID " + $portOwnerPid + " /F")
    } else {
        Write-Warn2 'To find and stop it: see WINDOWS_SETUP.md "Common Windows issues".'
    }
    Write-Warn2 'Next.js will try the next free port and tell you the URL it picked.'
} else {
    Write-Ok 'port 3000 free'
}

# ---- 7. ready ----
Write-Host ''
Write-Host '============================================================' -ForegroundColor Green
Write-Host '  Starting Project Alpha OS ...' -ForegroundColor Green
Write-Host '  Open       : http://localhost:3000' -ForegroundColor Green
Write-Host '  Health     : http://localhost:3000/api/health' -ForegroundColor Green
Write-Host '  Login      : owner account - first run: create the password at /login' -ForegroundColor Green
Write-Host '  Stop       : Ctrl+C in this window (clean shutdown)' -ForegroundColor Green
Write-Host '============================================================' -ForegroundColor Green
Write-Host ''

# ---- 8. start (webpack, attached child with health polling) ----
# Launch node directly against the Next.js CLI entry file (works in EVERY
# layout). The server runs as a child of this script; we poll /api/health
# until it answers, print the component status, then stay attached.
# Ctrl+C: the console delivers it to BOTH processes; the finally block also
# kills the child if it is somehow still alive when the script unwinds, so no
# orphaned server is left holding port 3000.
$proc = $null
$healthSummaryPrinted = $false
try {
    if ($nodeCmd -and (Test-Path -LiteralPath $NextDistBin)) {
        Write-Host "    command: node `"$NextDistBin`" dev --webpack -p 3000"
        $proc = Start-Process -FilePath "node" -ArgumentList @("`"$NextDistBin`"", "dev", "--webpack", "-p", "3000") -NoNewWindow -PassThru
    } else {
        Write-Host '    command: bunx next dev --webpack -p 3000'
        $proc = Start-Process -FilePath "bunx" -ArgumentList @("next", "dev", "--webpack", "-p", "3000") -NoNewWindow -PassThru
    }
    if (-not $proc) { throw 'failed to spawn the dev server process' }

    # ---- health polling: up to 240 s (webpack cold compile takes ~90 s here) ----
    Write-Host ''
    Write-Host '  waiting for the server to answer /api/health ' -NoNewline
    $deadline = (Get-Date).AddSeconds(240)
    while ((Get-Date) -lt $deadline -and -not $proc.HasExited) {
        Start-Sleep -Seconds 3
        Write-Host '.' -NoNewline
        try {
            $resp = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:3000/api/health' -TimeoutSec 4
            if ($resp.StatusCode -eq 200) {
                Write-Host ' UP'
                $healthSummaryPrinted = $true
                try {
                    $health = $resp.Content | ConvertFrom-Json
                    $comps = $health.data.components
                    Write-Host ''
                    Write-Host '  ── startup health (real checks, not just env vars) ──' -ForegroundColor Cyan
                    if ($comps) {
                        $comps.PSObject.Properties | ForEach-Object {
                            $c = $_.Value
                            $colour = 'Green'
                            if ($c.status -eq 'DEGRADED') { $colour = 'Yellow' }
                            if ($c.status -eq 'DOWN' -or $c.status -eq 'NOT_CONFIGURED') { $colour = 'DarkGray' }
                            $line = ('    {0,-16} {1,-15} {2}' -f $_.Name, $c.status, $(if ($c.error) { $c.error.Substring(0, [Math]::Min(70, $c.error.Length)) } else { '' }))
                            Write-Host $line -ForegroundColor $colour
                        }
                    }
                    $llmErr = $health.data.components.llm.error
                    if ($llmErr) {
                        Write-Host ''
                        Write-Host "    LLM provider: $llmErr" -ForegroundColor Yellow
                        Write-Host '    Fix credentials in .env (see .env.example), then test in Settings.' -ForegroundColor Yellow
                    }
                } catch {
                    Write-Host "    (health endpoint answered 200 but the summary could not be parsed: $_)" -ForegroundColor Yellow
                }
                Write-Host ''
                Write-Host ("  server ready in " + [math]::Round($LaunchT0.Elapsed.TotalSeconds, 1) + "s (incl. pre-checks and webpack cold compile)") -ForegroundColor Green
                break
            }
        } catch {
            # not up yet - keep polling
        }
    }
    if (-not $healthSummaryPrinted -and -not $proc.HasExited) {
        Write-Host ' TIMED OUT'
        Write-Warn2 'the server did not answer /api/health within 240s - it may still be compiling;'
        Write-Warn2 'open http://localhost:3000 in a browser, and check the console output above for errors.'
    }
    if ($proc.HasExited) {
        Write-Fail ("the dev server exited immediately with code " + $proc.ExitCode + " - read its output above.")
    }

    # ---- stay attached until the server exits ----
    while ($proc -and -not $proc.HasExited) {
        Start-Sleep -Milliseconds 500
    }
} finally {
    if ($proc -and -not $proc.HasExited) {
        Write-Warn2 'cleaning up the dev server process...'
        try { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue } catch { }
    }
}
if ($proc -and $proc.ExitCode -ne 0) {
    Write-Host ''
    Write-Fail "Next.js exited with code $($proc.ExitCode). (Ctrl+C also produces a non-zero code - that is normal.)"
    Write-Fail 'If it reported missing chunks/modules: close this window, delete the .next folder, then run .\start.ps1 again.'
}
