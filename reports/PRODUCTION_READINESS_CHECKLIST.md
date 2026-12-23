# Project Alpha OS — Production Readiness Checklist

**Date:** 2026-12-06
**Statuses:** PASS · FAIL · PARTIAL · NOT IMPLEMENTED · NOT TESTED · BLOCKED

## GATE 0 — Trading correctness

| Item | Status | Evidence |
|---|---|---|
| Backtesting regressions (entry-day barriers, targets, rule exits, final equity, capital modes, monthly) | **PASS** | `engine/tests/test_backtest_execution.py` 40/40 |
| Financial accounting invariants (ledger identity, atomic fills) | **PASS** | `test_final_equity_equals_metrics_and_ledger`, `scripts/test_paper_ledger.mjs` 22/22 |
| Fee calculation golden tests | **PASS** | `engine/tests/test_cost_golden.py` 9/9 |
| Leakage tests (purged walk-forward, split purge) | **PASS** | `engine/tests/test_quant_leakage.py` |
| Factor warning tests (strict mode) | **PASS** | strict suite 32/32 |
| Data permission tests | **PASS** | market-data suite 82/82 incl. permission enforcement |
| Atomic ledger tests | **PASS** | duplicate-fill idempotency, outbox, reconciliation |

## GATE 1 — Research credibility

| Item | Status | Evidence |
|---|---|---|
| Reproducible data and experiments (content fingerprint) | **PASS** | fingerprint tests (price-change sensitive, meta-sensitive) |
| Point-in-time validation | **PASS** | membership windows + DELISTED force-close (portfolio tests) |
| Correct chronological evaluation | **PASS** | INDEPENDENT + CONTINUOUS modes with capital_base labelling |
| Portfolio backtests | **PASS** | `backtest_portfolio.py` + 10 tests |
| Cost-aware results | **PASS** | cost-aware factor spreads + golden charge tests |
| Strategy promotion controls | **PARTIAL** | model lifecycle evidence gates PASS; strategy tournament promotion controls not re-verified this cycle |

## GATE 2 — Operational production

| Item | Status | Evidence |
|---|---|---|
| Production frontend build | **PASS** | `bun run build` success, TS errors unmasked |
| Docker startup | **NOT TESTED** | no Docker daemon in sandbox; Dockerfile/compose corrected and reviewed |
| Authentication and secrets | **PASS** | production refuses to start without persistent AUTH_SESSION_SECRET; compose fail-fast |
| Database migrations | **PASS** | backup-first, non-destructive, integrity-checked (applied 3× this session) |
| PostgreSQL migration plan (multi-worker) | **NOT IMPLEMENTED** | documented as deferred; SQLite single-writer is explicit |
| Monitoring | **PARTIAL** | real 12-component health endpoint; no metrics pipeline |
| Backup/restore | **PARTIAL** | snapshot script exists + migration backups verified; full restore drill not executed |
| Worker recovery | **PARTIAL** | graceful shutdown + durable workflows exist; fault-injection suite not expanded |
| Security scanning | **BLOCKED** | Gitleaks/Trivy/CodeQL/SBOM absent from sandbox |

## GATE 3 — Broker readiness

| Item | Status | Evidence |
|---|---|---|
| Selected broker + verified authorized integration | **NOT IMPLEMENTED** | no broker selected; adapter contract deferred |
| Exchange/SEBI requirement verification | **NOT IMPLEMENTED** | requires current official circulars at implementation time |
| Reconciliation against broker confirms | **NOT IMPLEMENTED** | internal reconciliation only |

## GATE 4 — Restricted pilot

| Item | Status | Evidence |
|---|---|---|
| Approved pilot release | **NOT IMPLEMENTED** | permanently out of scope for the coding agent; `LIVE_TRADING_ENABLED=false` |

## Permanent policy statements

- `LIVE_TRADING_ENABLED=false` and `ENABLE_LIVE_ORDER_EXECUTION=false` are hardcoded policy in this build; enabling them requires a separately authorized, compliant release process.
- No broker credentials were requested, stored or simulated.
- Paper fills are SIMULATED and labelled as such everywhere (UI, API, journal).
- The coding agent did not cross into Gates 3–4 and will not.

---

## 2026-12-06 (second loop) — re-audit after the autonomous fix cycle

| Gate | Item | Status |
|---|---|---|
| 0 | Portfolio accounting invariants (all 15 required synthetic scenarios) | **PASS** |
| 0 | Financial golden tests (verified official schedule, 22 tests) | **PASS** |
| 0 | Market-data permission bypass tests (17, every interface) | **PASS** |
| 0 | Risk validation rejects all reproduced invalid inputs | **PASS** |
| 1 | Reproducible experiments + point-in-time validation | **PASS** |
| 1 | Strategy promotion controls / tournament registry | **PARTIAL** (registry not built; comparison analytics exist) |
| 2 | Production build + startup + auth secret fail-fast | **PASS** |
| 2 | Docker image build | **NOT TESTED** (no daemon — unchanged) |
| 2 | Security scanning | **BLOCKED** (tools absent — unchanged) |
| 2 | Observability pipeline | **PARTIAL** (health endpoint + audit trail; no metrics export) |
| 3 | Broker readiness | **NOT IMPLEMENTED** (policy) |
| 4 | Restricted pilot | **NOT IMPLEMENTED** (policy) |

Second-loop verdict: Gate 0 fully passes for the first time (previously blocked by
portfolio accounting, charge schedule, permission bypasses and risk validation).
Gate 1 passes with the tournament registry disclosed as partial. `LIVE_TRADING_ENABLED=false` remains permanent.
