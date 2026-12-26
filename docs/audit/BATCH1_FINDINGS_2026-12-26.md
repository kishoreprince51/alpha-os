# Audit Remediation Program — Batch 1 Baseline and Smoke Test Fix

Date: 2026-12-26. Target: `release/github-publication`.

## 1. Remote state verified

- Latest remote commit at start: `a62321965c1b01a1a4078c2541105046a67ea9f4` ("docs: honest status update; add engine smoke test script").
- Parent: `d2332fb` (deep-dive security audit report and Tauri CSP tightening).
- Local audit branch was at `be2f7a4` before the merge; it already had RAG, field encryption and the earlier release merge.
- `release/github-publication` was merged into `freebuff/069bc68441ae0caa353c2123` at `361311c` with no conflicts.
- Pre-existing uncommitted files (`package.json`, `bun.lock`, `temporal/`, two RAG report files) were preserved and not committed.

## 2. Skill orchestration status

No skill invocation tool exists in this environment. Guidance read earlier in this session was applied manually. No skill is marked INVOKED.

| Skill | Status | Note |
|---|---|---|
| mandatory-skill-orchestrator | READ | Applied manually; recursive invocation not attempted |
| unified-senior-engineer | READ | Cloud skill read in full |
| python-backend | READ | Cloud skill read |
| advanced-systems-engineering, security-engineering, performance-engineering, production-operations-engineer, fullstack-production-engineer, github-repo-polish, grill-with-docs | DISCOVERED | Local files exist; not read in full; cloud lookup unavailable |

## 3. Baseline audit table (current code at `a623219`)

| Component | Existing implementation | Missing functionality | Required action |
|---|---|---|---|
| Engine smoke test | `scripts/e2e_engine_smoke.mjs`: no login, accepts any HTTP status below 500, sends wrong payloads for `vectorized.risk` (`returns`) and `replay.validate_dataset` (`bars`) | Real auth, exact status/schema checks, calculations, persistence, negative tests | **FIXED in Batch 1** |
| Engine API routes | `/api/replay`, `/api/vectorized`, `/api/vectordb`, `/api/qdp` with `ownerGuard`; `/api/backtest` | No dedicated UI for replay/vectorized/vectordb/qdp routes; smoke coverage added in Batch 1 | Wire UI (Batch 4) |
| Event-driven replay engine | `engine/alpha/replay/*` (orderbook L1/L2/L3, matching, queue, latency, slippage, analytics, checkpoints); `test_replay_engine.py` 39 tests | Not exposed through Strategy Lab; no browser journey | Frontend integration |
| Vectorized research engine | `engine/alpha/vectorized.py`; risk metrics, signals, sweep, walk-forward, compare; API route | No frontend screen; no persisted experiment records | Frontend + persistence |
| Local vector DB (`engine/alpha/vectordb.py`) | TF-IDF JSON store; ingest/search/list/delete/stats; API route; verified through smoke test | Separate from `src/lib/knowledge` RAG store; two vector systems exist | Document clearly; decide integration (no silent switch) |
| Backtesting Laboratory | Real API/engine/UI, MOCK dataset backtest persisted in smoke test | No downloadable report; trade journal UI/export incomplete; docs still say scaffold | Complete Phase 2 workflow |
| Strategy Tournament | Script runs synthetic bars only; UI is scaffold | Real dataset comparison, persistence, API, leaderboard, out-of-sample | Phase 3 |
| Security and encryption | Owner guard, CSRF, rate limits, session hashes; Telegram field encryption added in earlier pass (`src/lib/crypto/field-cipher.ts`) | SQLite/backups/documents plaintext; `OwnerRecoveryConfig` legacy `v1` without key rotation; no backup encryption/restore test | Phase 5 |
| Quant research | MTF lite, forensic lite, F&O margin approximation | Full MTF alignment, forensic journal, validated margin | Phase 6 |
| Market data | Provider registry, MOCK and UNOFFICIAL labels, entitlement gate | No validated lawful free historical dataset verified; health depth incomplete | Phase 7 |
| Supply chain / CI | `bun.lock`, frozen install, `bun audit`; Python requirements unpinned; no coverage, Trivy, Gitleaks, Semgrep, OSV or Dependabot | Python lock/audit, secret/container scan, coverage reports | Phase 8 |
| Deployment | Non-root Docker, healthcheck, localhost binding, `no-new-privileges` | No `read_only`, `cap_drop`, resource limits, backup encryption/restore; Docker daemon unavailable here | Phase 9 |
| Docs | `IMPLEMENTATION_STATUS.md` partly honest; `README.md` still marks Backtesting Lab and Strategy Tournament as scaffold and lite MTF/forensics | Full reconciliation | Phase 10 |

## 4. Phase 1 finding: smoke test false positive — CONFIRMED and FIXED

Old behaviour in `scripts/e2e_engine_smoke.mjs`:

- `const ok = r.status < 500;` accepted 401, 403, 404 and validation errors as PASS.
- No login. No cookie. Protected routes therefore returned 401 and still counted as PASS.
- `vectorized.risk` was sent `returns` instead of `bars`; the engine would return `INSUFFICIENT_DATA` and still be counted as PASS.
- `replay.validate_dataset` was sent `bars`; the engine expects a `dataset` descriptor with `dataset_id`, `source`, `fidelity`.
- No response schema, calculation, persistence or error-path checks.

New behaviour:

- Real owner login via `POST /api/auth/login`; session cookie is kept and sent on protected calls. Wrong password must return 401 `INVALID_CREDENTIALS`.
- Unauthenticated calls to `/api/vectordb`, `/api/vectorized`, `GET/POST /api/backtest` must return 401 `UNAUTHENTICATED`.
- Every success call must return the exact expected HTTP status, `{ok:true,data:...}` envelope and schema checks.
- Vectorized risk metrics cross-checked against a JS calculation (`n_bars`, `total_return_pct` within 0.02, drawdown sign, label `SIMULATED`).
- Signals checked for length and value domain.
- Empty bars must return 422 `INSUFFICIENT_DATA`; unknown commands must return 400 `BAD_COMMAND`.
- Replay dataset validation checks both valid `LEVEL_2` and invalid `LEVEL_3` without order ids; matching must fill 30 units at 100.5 against a level-2 book.
- Vector DB workflow uses a temporary store: ingest, separate-process search (proves disk persistence), list, stats, delete, stats after delete; source text and metadata provenance asserted.
- QuantDinger pipeline status must be `HONEST_STATUS` with `backtest` starting with `BLOCKED`; unknown command rejected.
- Backtest endpoint rejects unknown strategy with 400; a real `RELIANCE` `SMA_CROSS` MOCK run must persist and appear in `GET /api/backtest` with metrics, costs and verdict.
- Optional `SMOKE_ENGINE_DOWN=1` mode points the app at a dead engine transport and requires fail-closed 500 `INTERNAL_ERROR` (no fake data).
- Any failure exits non-zero.

CI: added a step in the `browser-e2e` job after the browser tests: `bun run scripts/e2e_engine_smoke.mjs`.

## 5. Batch 1 verification evidence

Environment: production build served on `127.0.0.1:3100` with an isolated migrated + seeded SQLite DB (`/tmp/smoke-audit.db`), owner created through `/api/auth/setup` (201). `bun run build` exit 0.

| Run | Result |
|---|---|
| `BASE_URL=http://127.0.0.1:3100 E2E_USERNAME=owner ... bun scripts/e2e_engine_smoke.mjs` | **28 passed, 0 failed**, exit 0 |
| Engine-down server (`ENGINE_MODE=http ENGINE_PORT=1`, port 3101) with `SMOKE_ENGINE_DOWN=1` | **8 passed, 0 failed**, exit 0; engine call returned 500 `INTERNAL_ERROR` |

Smoke checks passed: 4 unauthorized rejections, wrong-password rejection, login + cookie, persisted backtest list, vectorized risk + exact cross-check, signals, 422 empty bars, 400 unknown commands (vectorized, replay, vectordb, qdp), replay dataset valid/invalid, replay matching fill at 100.5, vectordb ingest/search/list/stats/delete/zero, QDP honest status, backtest 400 invalid strategy, backtest real run + persisted listing.

Not run in Batch 1: Docker build (no daemon), external scanners (not installed), browser E2E for new engine screens (no screens yet), Windows runtime.

## 6. Later batches — not started

Batches 2–7 (Phases 2–10) remain open. The release decision stays **NOT RELEASE READY**.
