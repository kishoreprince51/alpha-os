# WINDOWS E2E TEST RESULTS

**Date:** 2026-12-06
**Harnesses:** `scripts/test_alpha3_e2e.mjs`, `scripts/test_paper_upgrade_e2e.mjs`
**Environment:** Windows 11, Bun 1.4.4, Node 24.19.0, Python 3.11.9

## Portable-harness fixes applied
- `scripts/lib/e2e_runtime.mjs` — project-root discovery (no hardcoded Linux paths), `os.tmpdir()` isolation, `netstat`/`taskkill` port cleanup, junctioned `node_modules` for the temp copy, process-tree teardown.
- `src/lib/engine.ts` — `resolvePython()` prefers `python` on Windows (was hardcoded `python3`).
- `src/lib/db.ts` — WAL + `busy_timeout=15000` for Windows file locking.

## Results
| Harness | Command | Result |
|---|---|---|
| Alpha 3.0 company | `bun scripts/test_alpha3_e2e.mjs` | **61 passed, 0 failed** (exit 0) |
| Positive paper trading | `bun scripts/test_paper_upgrade_e2e.mjs` | **85 passed, 0 failed** (exit 0) |

## Alpha 3.0 coverage (61 checks)
19 departments / 57 employees; budget gate; skills discovery→evaluation→gap→training→proposal→approval→deploy→rollback; approval security (wrong user, expiry, replay); two-way Telegram router + callbacks; intraday multi-timeframe; decision ledger; real-DB canary untouched.

## Paper-trading coverage (85 checks)
Accounts, budget config, universal market-data MCP (16+ tools), market order lifecycle, risk gates, limit orders, stop-loss market exit, trailing stops, loss forensics, strategy backtesting (multi-axis verdict, never EDGE), data status surface, paper/live isolation, real-DB canary.

## Honest limitations
- Harnesses run against an isolated copy of the DB; the real `db/custom.db` is canary-checked and was not mutated.
- Windows-specific process cleanup (`taskkill`) is exercised; Docker daemon absent on this host (BLOCKED, not PASS).
- No browser/Electron automation was run.

## Evidence
- `/tmp/alpha3-run2.log`, `/tmp/paper-run4.log` (local).
- `reports/evidence/` contains supporting logs.
