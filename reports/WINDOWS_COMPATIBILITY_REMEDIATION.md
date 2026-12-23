# WINDOWS COMPATIBILITY REMEDIATION

Target: Windows 10/11, Git Bash + PowerShell, Node 24.19.0, Bun 1.4.4,
Python 3.11.9. The audit found the application's test harnesses could not run on
the intended OS at all.

## Defects found and fixed

### 1. Hard-coded Linux project path (harnesses)

`scripts/test_alpha3_e2e.mjs` and `scripts/test_paper_upgrade_e2e.mjs` used
`const SRC = "/home/z/my-project"`.

**Fix:** `scripts/lib/e2e_runtime.mjs` → `projectRoot()` walks up from the script
to the first directory containing `package.json` + `prisma/`; `ALPHA_PROJECT_ROOT`
overrides it. No machine-specific path remains.

### 2. `lsof` dependency for port cleanup

Both harnesses ran `lsof -ti :PORT | xargs -r kill -9`; `lsof` is absent on
Windows.

**Fix:** `killPort(port)` — on Windows it parses `netstat -ano -p tcp` for a
`LISTENING` row on the port and runs `taskkill /PID <pid> /F /T`; on POSIX it
tries `lsof` then `fuser`. Verified: a bound test server on :31999 was killed and
the port reported `PORT_FREE`.

### 3. `process.kill(-pid)` for process trees

Negative-PID signalling is POSIX-only; on Windows it fails silently, leaking
`next dev` servers.

**Fix:** `stopTree(child)` uses `taskkill /T` on Windows and `kill(-pid)` on
POSIX. All server/mock shutdowns now call it.

### 4. Unix-only shell verbs (`cp -al`, `rm -rf`, `mkdir -p`, `cd &&`, `grep`)

The harnesses shelled out for file operations.

**Fix:** `copyProject()` (fs.cpSync + a node_modules junction/symlink),
`fs.rmSync`, `runIn()` (execFileSync with `cwd`, no shell), and
`readFlagLines()` replacing `grep`. Directory junctions need no admin rights.

### 5. Fixed `/tmp` paths

`const T = "/tmp/..."` → `makeTempDir()` under `os.tmpdir()` (honours
`ALPHA_E2E_TMP`), one directory per PID so parallel runs do not collide.

### 6. `python3` hard-coded in the Python engine bridge

`src/lib/engine.ts` spawned `process.env.ENGINE_PYTHON || "python3"`. A standard
Windows Python install provides `python` / `py`, not `python3`, so **every**
engine call (`risk.evaluate`, `intraday.suite`, committee meetings, backtests)
failed with `ENGINE_SPAWN_FAILED: Python was not found`.

**Fix:** `resolvePython()` probes candidates per platform
(`python`, `python3`, `py` on Windows; `python3`, `python` elsewhere) once via
`<candidate> --version`, caches the first that works, and still honours an
explicit `ENGINE_PYTHON`. This is an application-runtime fix, not a test-only
workaround.

### 7. Readiness race in the harnesses

The health poller used a 5 000 ms per-request timeout while a cold `next dev`
health response measured ~5.0 s and was observed at 12.6 s on a cold compile,
so every poll aborted and the harness reported a server that never came up.

**Fix:** the readiness poll now allows 30 s per attempt (total budget unchanged);
a 20 s heartbeat prints the tail of the server log while waiting.

## Verified on Windows

| Check | Result | Evidence |
|---|---|---|
| `bunx tsc --noEmit` | exit 0 | terminal |
| `bun run build` (standalone) | exit 0 | build log |
| Python bridge (`python` resolved) | engine calls succeed | paper E2E |
| Project-root discovery | works from any cwd | both harnesses |
| Port cleanup | verified `PORT_FREE` | :31999 test |
| Isolated temp copies | `%TEMP%\alpha*-e2e-<pid>` | harness logs |
| Real DB untouched | canary unchanged | harness assert |

## Known remaining Windows limitations

- `scripts/*.sh` helper scripts (e.g. `test_auth_e2e.sh`,
  `stability_test.sh`) are POSIX shell and are not part of the Windows path;
  they were not rewritten because the Node harnesses cover the same flows.
- SQLite remains the only supported database (PostgreSQL is NOT_IMPLEMENTED,
  unchanged from baseline).
- The PowerShell installers (`setup.ps1`, `start.ps1`) were not executed against
  the real `.env`/working DB; running them is destructive by design and is out
  of scope for an unattended run. Their manual equivalents were exercised.
