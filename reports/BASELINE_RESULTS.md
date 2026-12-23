# Project Alpha OS — Baseline Results (Phase 0)

**Audit baseline date:** 2026-12-06
**Environment:** Python 3.12.16, Node/Bun (sandbox Linux), Prisma 6.19.2, SQLite (WAL)
**Baseline commit:** `b1f6d48` (pre-remediation HEAD)
**Method:** every audit finding was re-executed before any fix was applied. Results below are actual command output, not documentation claims.

---

## 1. Reproduced audit findings

| # | Audit finding | Reproduction command | Baseline result | Status |
|---|---|---|---|---|
| 1 | Python suite: 125 passed, 20 warnings | `cd engine && python3 -m pytest tests/ -q` | **125 passed, 20 warnings** (13.58s) | REPRODUCED |
| 2 | Strict factor tests: 4 failed, 3 passed | `python3 -m pytest tests/test_factors.py -q -W error::RuntimeWarning` | **4 failed, 3 passed** — `RuntimeWarning: invalid value encountered in divide` from numpy covariance (zero-variance factor columns) | REPRODUCED |
| 3 | `tests/python-runtime-build.sh` failed (missing `.zscripts`) | `bash tests/python-runtime-build.sh` | **PASS** — `.zscripts/` is present and tracked in git; finding is STALE (fixed before this remediation) | NOT REPRODUCED (already fixed) |
| 4 | GET `/health` → 405 | production server + `curl` | **GET /api/health → 200**, `{"ok":true,...}` with real per-component state (7/12 operational; LLM/Telegram unconfigured by design) | NOT REPRODUCED (already fixed) |
| 5 | POST `/health` → 200 | `POST /api/health {"action":"engine_ping"}` | **200** — real Python engine subprocess probe returned `engine_version 1.0.0`, numpy/pandas/sklearn versions | VERIFIED |
| 6 | Frontend build: not executed | `bun run build` | **BUILD OK** — `.next/BUILD_ID` written, full route table emitted, standalone output produced | VERIFIED (was never broken, only never executed) |
| 7 | Docker build: not executed | `bash tests/python-runtime-container.sh` | **BLOCKED** — `docker: command not found` in this sandbox; cannot verify Docker builds here | BLOCKED (environment) |
| 8 | Browser tests: not executed | Playwright availability check | Python Playwright package present; browser E2E suite not part of the existing repo tests; see FINAL_TEST_RESULTS | PARTIAL |
| 9 | Real broker integration: not tested | — | No broker credentials exist in this environment; live trading remains disabled by policy (`LIVE_TRADING_ENABLED=false`) | BLOCKED (by design) |

## 2. Additional baseline checks

| Check | Command | Result |
|---|---|---|
| TypeScript validation | `bunx tsc --noEmit` | **clean, exit 0** |
| Prisma schema validation | `bunx prisma validate` | **valid** |
| ESLint | `bunx eslint .` | **2 errors** (`scripts/gen_report.cjs` require() imports), 4 warnings |
| Production server startup | `bun run start` (port 3100) | started, served health endpoint, stopped cleanly |
| Runtime DB integrity | via `/api/health` | `journal_mode=wal`, `integrity=ok` |
| Git tree | `git status` | clean at baseline (only the uploaded prompt file untracked) |

## 3. Baseline verdict

- The application **builds, type-checks, starts in production mode and serves a real health endpoint** at baseline.
- The **backtesting engine defects** (entry-day barriers, short targets, same-close rule exits, final-equity mismatch, capital restart, monthly attribution) were confirmed by direct code inspection of `engine/alpha/backtest.py` before rewriting it (see `reports/REMEDIATION_CHANGELOG.md`).
- The **strict factor failures** were confirmed as a real zero-variance numerical defect, not a test artifact.
- Two audit findings (`.zscripts` missing, GET /health 405) were **already fixed** in the current HEAD and are recorded as stale rather than re-fixed.

## 4. Blockers carried forward

- Docker/Compose build verification requires a Docker daemon (absent here).
- LLM, Telegram, Kronos and broker integrations cannot be exercised without credentials; all remain explicitly unverified, never claimed.
- Browser E2E coverage is limited to what the existing harness supports; Playwright-based workflow tests are added incrementally.
