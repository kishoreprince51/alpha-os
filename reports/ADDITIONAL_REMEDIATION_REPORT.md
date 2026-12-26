# Additional Audit Remediation Report

Date: 2026-12-26. Repository: `kishoreprince51/alpha-os`.
Target branch: `release/github-publication`.
Known audit baseline: `a62321965c1b01a1a4078c2541105046a67ea9f4`.
Latest remote release merged during this pass: `e46c75f` (QuantDinger Strategy API V2 adapter).

## Status summary

Batch 1 (Phases 0–1) is complete. Batches 2–7 (Phases 2–10) are not started. Final release verdict: **NOT RELEASE READY**.

## Batch 1 — skill orchestration and smoke test

### Skill orchestration (Phase 0)

No skill invocation tool exists in this environment. Guidance read earlier in this session was applied manually. No skill is marked INVOKED.

| Skill | Status |
|---|---|
| mandatory-skill-orchestrator | READ (applied manually) |
| unified-senior-engineer | READ |
| python-backend | READ |
| security-engineering, advanced-systems-engineering, performance-engineering, production-operations-engineer, fullstack-production-engineer, github-repo-polish, agent-browser | DISCOVERED (local files; not read in full; cloud lookup unavailable) |

### Smoke test repair (Phase 1)

Baseline finding (verified in `a623219`): `scripts/e2e_engine_smoke.mjs` accepted every HTTP status below 500 as a pass, had no login, used a hardcoded default password, sent wrong payloads (`returns` instead of `bars`; `bars` instead of a `dataset` descriptor), and checked no calculations or persistence.

Implementation in `scripts/e2e_engine_smoke.mjs`:

- Hardcoded default password removed. `E2E_PASSWORD` is required; the script exits 1 when missing. `E2E_USERNAME` defaults to `owner`.
- Real owner login through `POST /api/auth/login`; session cookie is captured from `Set-Cookie` and sent on authenticated calls.
- Unauthenticated calls to `/api/vectordb`, `/api/vectorized`, `GET/POST /api/backtest` must return 401 `UNAUTHENTICATED`.
- Wrong password must return 401 `INVALID_CREDENTIALS`.
- `GET /api/auth/session` must confirm `authenticated: true`.
- A tampered session cookie must return 401.
- `POST /api/auth/logout` must return `revoked: true`; reusing the old cookie must return 401 (`SESSION_EXPIRED` or `UNAUTHENTICATED`).
- `/api/vectorized`: risk metrics are cross-checked against a JS calculation (`n_bars`, `total_return_pct` within 0.02, negative drawdown, `label: SIMULATED`); signals checked for length and domain; empty bars must return 422 `INSUFFICIENT_DATA`; unknown command must return 400 `BAD_COMMAND`.
- `/api/replay`: dataset descriptor accepted for `LEVEL_2`; `LEVEL_3` without order ids rejected by the engine result; matching of a 30-unit market buy fills at 100.5 against the level-2 book; unknown command returns 400 `BAD_COMMAND`.
- Malformed JSON body (`{not-valid-json`) to `/api/replay` must return 400 with `ok: false`.
- `/api/vectordb`: temporary store; ingest, search from a separate CLI process (proves disk persistence), list, stats, delete, stats after delete; source text, metadata provenance and chunk id asserted; unknown command returns 400.
- `/api/qdp`: `pipeline_status` must be `HONEST_STATUS` with `backtest` starting with `BLOCKED`; unknown command returns 400.
- `/api/backtest`: unknown strategy returns 400 `BAD_REQUEST`; a real `RELIANCE` `SMA_CROSS` MOCK run must persist and appear in `GET /api/backtest` with metrics, costs and verdict.
- Optional modes: `SMOKE_ENGINE_DOWN=1` (dead engine transport must fail closed with 500 `INTERNAL_ERROR`) and `SMOKE_DB_FAILURE=1` (missing `BacktestRun` table must fail closed with 500 `INTERNAL_ERROR`); `SMOKE_SKIP_BACKTEST=1` for environments without seeded bars.
- Every failed assertion exits non-zero. Unused code removed.

CI: `.github/workflows/ci.yml` runs the smoke test in the `browser-e2e` job after the browser tests. The CI environment already supplies `E2E_PASSWORD`, `BASE_URL` and `ENGINE_PYTHON`.

### Verification evidence

Environment: production build (`bun run build` exit 0), standalone server, isolated migrated and seeded SQLite DB, owner created through `/api/auth/setup` (HTTP 201). Values below are actual command output.

| Command / mode | Result |
|---|---|
| `bun scripts/e2e_engine_smoke.mjs` without `E2E_PASSWORD` | Exit 1, "E2E_PASSWORD environment variable is required" |
| Main server, `E2E_PASSWORD=... bun scripts/e2e_engine_smoke.mjs` | **33 passed, 0 failed**, exit 0 |
| Engine-down server (`ENGINE_MODE=http ENGINE_PORT=1`), `SMOKE_ENGINE_DOWN=1` | **8 passed, 0 failed**, exit 0; 500 `INTERNAL_ERROR` |
| DB-failure server (`BacktestRun` renamed), `SMOKE_DB_FAILURE=1` | **8 passed, 0 failed**, exit 0; 500 `INTERNAL_ERROR` |
| `bun run build` | Exit 0 |

Passed main checks: 4 unauthorized rejections, wrong password 401, login + cookie, session confirmation, tampered cookie 401, persisted backtest list, vectorized risk cross-check, signals, 422 empty bars, 400 unknown commands (vectorized, replay, vectordb, qdp), replay dataset valid/invalid, replay matching fill, malformed JSON 400, vectordb ingest/search/list/stats/delete/zero, QDP honest status, backtest 400 invalid strategy, backtest real run + persisted listing, logout revoke + revoked cookie 401.

Limitations: no test creates a natural session timeout (only signature tamper and logout revocation); the engine-down and DB-failure modes were verified on separate local server instances and are not separate CI jobs; Docker, external scanners and Windows/Tauri runtime were not available; browser E2E for new engine screens was not run.

## Batches 2–7

Not started in this pass. See `reports/REMAINING_WORK_REGISTER.md`.
