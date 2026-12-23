# PHASE_2B_TEST_REPORT.md

**Environment:** SIMULATION_ONLY; Windows host (Git Bash), WSL2 Ubuntu 26.04, isolated venv Python 3.14.4 / nautilus-trader 2.0.0rc11; Alpha engine tested in separate 3.11 venv (`experiments/alpha_engine_venv`). Host free RAM was extremely low during the final live-API attempt (14–40 MB of 6.1 GB), which affected one check below.

## 1. Summary

| Suite | Command | Result |
|---|---|---|
| Phase 2B integration/financial/security/reliability | `bun run scripts/test_simulation_nautilus.mjs` | **55 / 55 PASS**, exit 0 (`out/phase2b_test_results.json`) |
| Existing Alpha engine regression subset (8 test modules incl. backtest, execution, cost golden, paper, risk, risk hardening, orders, portfolio accounting) | `experiments/alpha_engine_venv/Scripts/python.exe -m pytest engine/tests/test_backtest.py engine/tests/test_backtest_execution.py engine/tests/test_cost_golden.py engine/tests/test_paper.py engine/tests/test_risk.py engine/tests/test_risk_hardening.py engine/tests/test_orders.py engine/tests/test_portfolio_accounting.py -q` | **186 passed** in 18.54 s |
| Backtest verdict regression | `bun run scripts/test_backtest_verdict.ts` | **32 passed, 0 failed** |
| TypeScript typecheck (backend modules, route v1, pipeline) | `bunx tsc --noEmit` | **exit 0** (before final UI panel + route preset/comparison edits) |
| TypeScript typecheck (final state incl. UI panel) | `bunx tsc --noEmit` | **NOT COMPLETED** — command timed out under host memory exhaustion; must be re-run when memory is available |
| System Python 3.11 regression (`engine` pytest in original env) | `python -m pytest tests/` | **Pre-existing failure**: collection errors `ModuleNotFoundError: pandas` (recorded in Phase 2A, untouched; not caused by this phase) |
| Engine comparison | `compare_alpha.py` + `bun run scripts/run_simulation_comparison.mjs` | PASS — same dataset, explained differences, repeatable |
| PoC regression (Phase 2A) | 6 PoC unittest tests | Previously 6/6 PASS (not re-run in 2B; engine untouched) |

## 2. Phase 2B test coverage (55 tests)

- **Job validation (13):** canonical job, missing field, over-budget capital, hard ceiling, options instrument, futures instrument, non-EQUITY type, path traversal, tampered config hash, non-SIMULATION_ONLY env, unsupported slippage/execution, bad job id, rejected job creates no state.
- **Real integration (11):** health shows Python 3.14.4 + Nautilus 2.0.0rc11; real submit → COMPLETED and independently validated (≥25 checks, detailed orders/fills/positions/equity curve, SIMULATION_ONLY, label); persisted retrieval; idempotent replay; duplicate-conflict rejection; timeout → FAILED; engine process failure → FAILED; cancellation of running job → CANCELLED; terminal cancel no-op / unknown job rejected; repeatability (identical metrics on second run).
- **Financial calculations (10):** gross/net P&L arithmetic mismatches, fees vs fill commissions, capital/budget match, drawdown arithmetic, position arithmetic (FLAT non-zero qty), fill record validity (negative price/bad side), partial-fill count mismatch and correct recount, slippage under NONE.
- **Result validation (11):** baseline real result passes; duplicate fill event; duplicate/missing order ids; unexpected field; missing field; job/run/config hash mismatch; strategy version mismatch; dataset provenance/instrument/date mismatch; incomplete/RUNNING/FAILED/REJECTED statuses → INVALID_RESULT; unsupported order status; tampered environment/label; trade count consistency.
- **Pipeline decision (2):** validated positive result does **not** auto-promote (`autoPromote: false`, `progression: AWAITING_EXISTING_PIPELINE_REVIEW`, mapped stage VALIDATE); invalid result fails stage.
- **Comparison (1):** same dataset, strategy conditions, differences explained, deterministic.
- **Security static/boundary (7):** no ledger/OMS/risk/paper/DB imports in simulation modules; no broker creds/live-order handlers; API route owner-guarded and only four actions (`cancel`, `health`, `status`, `submit`); no live-order endpoints under `src/app/api/simulation`; pipeline writes only `EvidenceRecord`/`PipelineStage`; service enforces SIMULATION_ONLY, EQUITY only, path containment, budget, no broker/network imports; adapter writes only under `out/` and has no network calls; injected result claims cannot change capital authority.

## 3. Live API checks (Next.js dev server, owner auth)

| Check | Result |
|---|---|
| `GET /api/simulation/nautilus` without session | **401 `UNAUTHENTICATED`** — PASS |
| `POST /api/auth/login` with test owner password | 200 — PASS |
| Authenticated `GET /api/simulation/nautilus` | 200; `engine_available: true`, `python_version: 3.14.4`, `nautilus_version: 2.0.0rc11`, comparison artifact loaded, disk 0.47 MB at that moment — PASS |
| Authenticated `POST submit` preset through dev server | **NOT COMPLETED**: first POST left job `api-e2e-001` in `RUNNING`; the host was out of physical memory and WSL failed to start a new instance (`Wsl/Service/CreateInstance/CreateVm/HCS/0x800705aa`, insufficient system resources). Adapter's stale-running recovery was added after this finding. The identical adapter submit path passed 55/55 test-suite runs (including 3 real COMPLETED jobs) when memory was available. |
| Invalid job id / unknown action via HTTP | Not reached because the curl chain aborted at the stalled POST (both are covered by unit tests: validator bad job id, route action allowlist). |
| DB evidence/audit persistence via API | **Not verified end-to-end** (submit did not finish). Code/typecheck covered; `attachSimulationEvidence` writes only `EvidenceRecord`, `PipelineStage`, audit. |

### Issues found and fixed during testing

1. **UnicodeDecodeError** reading the synthetic fixture header (Windows cp1252 em dash) → service decodes with `errors="replace"`; fixtures rewritten as UTF-8.
2. **False positive derivative rejection:** regex `CE$` matched `RELIANCE` → replaced with token-based derivative detection.
3. **Zero-crossing dataset:** first 240/300-bar fixture produced no SMA 20/50 crosses → regenerated a deterministic LCG random-walk TEST_ONLY fixture with 6 crossovers (300 rows).
4. **Incorrect equity:** Nautilus account report is cash-only; reported final equity dropped when shares were held → service now builds mark-to-market equity from bar closes and fill cash flows; drawdown/win-rate/trade counts recomputed from position records. Verified: net P&L = 1112.70 = gross 1212.70 − fees 100.00.
5. **Stale RUNNING state after service restart/resource failure** → adapter converts RUNNING/QUEUED older than 180 s to FAILED with `STALE_RUNNING_JOB_RECOVERED`; cancellation is preserved over late results.
6. **Host memory exhaustion** during dev-server + WSL concurrency → WSL shutdown/recovery attempted; documented as environment limitation, not hidden.

## 4. Not tested / not verified

- **UI visual/E2E:** the new Nautilus panel was not viewed in a browser or screenshotted. It follows existing `Card`/`Badge`/`Button` patterns; visual and keyboard behaviour should be checked by the owner.
- **Final full typecheck** after UI additions (timed out under memory pressure).
- **DB evidence + audit row creation through HTTP** (see above).
- **Corrupted output file** and **storage failure** paths: implemented but not fault-injected end-to-end.
- **Partial fills from Nautilus:** only validator count arithmetic is tested with a synthetic extra fill; the engine configuration does not generate partial fills.
- **Real market data**, options/F&O, intraday, multi-instrument, slippage models.
- **Original system-Python 3.11 engine suite:** pre-existing pandas collection errors, unchanged.

## 5. Artifacts

`experiments/nautilus_poc/out/phase2b_test_results.json`, `out/phase2b_comparison.json`, `out/job_compare-nautilus-001_result.json`, `out/api_e2e/health.json`, `out/jobs/*.state.json`.
