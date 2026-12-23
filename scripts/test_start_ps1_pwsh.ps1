# ============================================================
# Validation of the fixed start.ps1, run under PowerShell 7.4 on Linux.
# (The target is Windows PowerShell 5.1; the sandbox has no Windows, so
# this is the closest executable validation: language-parser syntax check,
# AST scan for PS7-only constructs, and behavioural fixture tests of the
# Test-NextInstall function extracted VERBATIM from the real start.ps1.)
#
# Fixtures simulate the real layouts:
#   bun on Windows  -> node_modules/.bin/next.exe   (compiled shim)
#   npm on Windows  -> node_modules/.bin/next.cmd + next.ps1
#   bun/npm on Linux+macOS -> node_modules/.bin/next (extensionless)
#   shimless        -> only node_modules/next/dist/bin/next (confirmed
#                      present on the user's machine)
#   broken variants -> missing node_modules / next package / any launcher
# ============================================================
param(
    [string]$StartPs1 = '/home/z/my-project/start.ps1',
    [string]$SetupPs1 = '/home/z/my-project/setup.ps1'
)

$ErrorActionPreference = 'Stop'
$script:Failures = 0

function Assert([bool]$cond, [string]$label) {
    if ($cond) {
        Write-Host "PASS  $label"
    } else {
        $script:Failures++
        Write-Host "FAIL  $label" -ForegroundColor Red
    }
}

# ---------- 1. syntax parse ----------
$text = [System.IO.File]::ReadAllText($StartPs1)
$tokens = $null; $errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseInput($text, [ref]$tokens, [ref]$errors)
Assert ($errors.Count -eq 0) ("syntax parse of start.ps1: 0 errors (found: $($errors.Count))")
foreach ($e in $errors) {
    Write-Host ("      line {0}: {1}" -f $e.Extent.StartLineNumber, $e.Message)
}

$setupText = [System.IO.File]::ReadAllText($SetupPs1)
$tokens2 = $null; $errors2 = $null
[System.Management.Automation.Language.Parser]::ParseInput($setupText, [ref]$tokens2, [ref]$errors2) | Out-Null
Assert ($errors2.Count -eq 0) ("syntax parse of setup.ps1: 0 errors (found: $($errors2.Count))")
foreach ($e in $errors2) {
    Write-Host ("      line {0}: {1}" -f $e.Extent.StartLineNumber, $e.Message)
}

# ---------- 2. PS 5.1 compatibility: no PS7-only constructs ----------
# AST scan for ternary / pipeline chains (&&, ||) - types that exist in PS7:
$ps7Nodes = $ast.FindAll({
    param($node)
    $node -is [System.Management.Automation.Language.TernaryExpressionAst] -or
    $node -is [System.Management.Automation.Language.PipelineChainAst]
}, $true)
Assert ($ps7Nodes.Count -eq 0) "start.ps1 uses no PS7 ternary or &&/|| chains: 0 found ($($ps7Nodes.Count))"

# Raw scan for PS7-only operator sequences (?? and ?.) anywhere in the file:
$seqHits = @()
$lineNo = 0
foreach ($line in ($text -split "`r?`n")) {
    $lineNo++
    if ($line -match '\?\?' -or $line -match '\?\.') {
        $seqHits += "line ${lineNo}: $line"
    }
}
Assert ($seqHits.Count -eq 0) "start.ps1 contains no '??' / '?.' sequences ($($seqHits.Count))"
foreach ($h in $seqHits) { Write-Host "      $h" }

# ---------- 3. extract the REAL Test-NextInstall and fixture-test it ----------
$m = [regex]::Match($text, '(?ms)^function Test-NextInstall.*?^\}')
Assert $m.Success "Test-NextInstall function found verbatim in start.ps1"
Invoke-Expression $m.Value

$fxRoot = '/tmp/ps-fixtures'
if (Test-Path $fxRoot) { Remove-Item -Recurse -Force $fxRoot }
New-Item -ItemType Directory -Force -Path $fxRoot | Out-Null

function New-Fixture([string]$name, [string[]]$files, [string]$manifestJson) {
    $dir = Join-Path $fxRoot $name
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    foreach ($f in $files) {
        $p = Join-Path $dir $f
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $p) | Out-Null
        if ($f -eq 'node_modules/next/package.json' -and $manifestJson) {
            [System.IO.File]::WriteAllText($p, $manifestJson)
        } else {
            [System.IO.File]::WriteAllText($p, "stub`n")
        }
    }
    return $dir
}

$manifest = '{"name":"next","version":"16.1.3"}'

# Fixture 1: bun on Windows -> .exe shim (per Bun 1.4 release notes, Windows
# .bin shims are compiled executables)
$d = New-Fixture 'bun-windows' @(
    'node_modules/.bin/next.exe',
    'node_modules/next/package.json',
    'node_modules/next/dist/bin/next'
) $manifest
$r = Test-NextInstall $d
Assert ($r -eq $true) 'bun-windows layout (next.exe + dist): accepted'
Assert ($script:NextShimFound -like '*next.exe') "bun-windows: shim detected = $([System.IO.Path]::GetFileName($script:NextShimFound))"

# Fixture 2: npm on Windows -> .cmd + .ps1 shims
$d = New-Fixture 'npm-windows' @(
    'node_modules/.bin/next.cmd',
    'node_modules/.bin/next.ps1',
    'node_modules/next/package.json',
    'node_modules/next/dist/bin/next'
) $manifest
$r = Test-NextInstall $d
Assert ($r -eq $true) 'npm-windows layout (next.cmd/.ps1 + dist): accepted'
Assert ($script:NextShimFound -like '*next.cmd') "npm-windows: shim detected = $([System.IO.Path]::GetFileName($script:NextShimFound))"

# Fixture 3: bun/npm on Linux+macOS -> extensionless shim
$d = New-Fixture 'linux-bun' @(
    'node_modules/.bin/next',
    'node_modules/next/package.json',
    'node_modules/next/dist/bin/next'
) $manifest
$r = Test-NextInstall $d
Assert ($r -eq $true) 'linux/macOS layout (extensionless next + dist): accepted'
Assert ($script:NextShimFound -like '*next' -and $script:NextShimFound -notlike '*next.*') "linux/macOS: shim detected = $([System.IO.Path]::GetFileName($script:NextShimFound))"

# Fixture 4: shimless - only the dist CLI entry (the user's confirmed evidence)
$d = New-Fixture 'dist-only' @(
    'node_modules/next/package.json',
    'node_modules/next/dist/bin/next'
) $manifest
$r = Test-NextInstall $d
Assert ($r -eq $true) 'shimless layout (dist CLI entry only): accepted - NOT reported missing'
Assert ($null -eq $script:NextShimFound) 'shimless: no .bin shim reported (expected)'
Assert (Test-Path -LiteralPath $script:NextDistBin) 'shimless: $NextDistBin points at an existing file (launch gate for node)'

# version regex (same literal as used in start.ps1 section 3)
$vm = [regex]::Match([System.IO.File]::ReadAllText($script:NextPkgJson), '"version"\s*:\s*"([^"]+)"')
Assert ($vm.Success -and $vm.Groups[1].Value -eq '16.1.3') "version extraction: '$($vm.Groups[1].Value)'"

# Fixture 5: nothing installed at all
$d = New-Fixture 'empty' @() $null
$r = Test-NextInstall $d
Assert ($r -eq $false) 'empty project: rejected (directed to setup.ps1)'

# Fixture 6: node_modules exists but the next package is absent
$d = New-Fixture 'no-next' @('node_modules/react/package.json') $null
$r = Test-NextInstall $d
Assert ($r -eq $false) 'node_modules without the next package: rejected'

# Fixture 7: next manifest exists but neither dist entry nor any shim
$d = New-Fixture 'next-no-launcher' @('node_modules/next/package.json') $manifest
$r = Test-NextInstall $d
Assert ($r -eq $false) 'next package without any launcher: rejected (structurally broken install)'

# ---------- 4. no dangling references ----------
$goto = [regex]::Matches($text, 'Goto\.md')
Assert ($goto.Count -eq 0) "no references to the non-existent Goto.md remain ($($goto.Count))"

# the old broken check was:  $nextBin = Join-Path $Root 'node_modules\.bin\next'
$oldCheck = [regex]::Matches($text, 'node_modules\\\.bin\\next')
Assert ($oldCheck.Count -eq 0) "old bare 'node_modules\.bin\next' check is gone ($($oldCheck.Count))"

# ---------- summary ----------
Write-Host ''
if ($script:Failures -eq 0) {
    Write-Host 'RESULT: ALL POWERSHELL VALIDATIONS PASSED'
    exit 0
} else {
    Write-Host "RESULT: $($script:Failures) VALIDATION(S) FAILED"
    exit 1
}
