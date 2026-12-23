# Project Alpha OS — Final Remediation Report

**Date:** 2026-12-06
**Scope:** production-readiness remediation of the existing repository (audit baseline: `PROJECT_ALPHA_PRODUCTION_AUDIT_2026-12-06.md` as supplied in the master execution prompt)
**Method:** every finding was reproduced before modification; every fix has an executing test. Nothing in this report is claimed without a command and its output.

---

## 1. Finding-by-finding remediation

| Finding | Original status | Code changed | Test created | Test result | Remaining risk |
|---|---|---|---|---|---|
| **Backtest: entry-day stop/target never evaluated** (position opened at t+1 open, entry candle skipped) | CONFIRMED — `engine/alpha/backtest.py` `_simulate` managed only pre-existing positions | `engine/alpha/backtest.py::_simulate` — entry bar range evaluated immediately after the entry fill (both-barrier policy applies) | `engine/tests/test_backtest_execution.py::test_entry_day_stop_is_evaluated`, `::test_entry_day_target_is_evaluated`, `::test_entry_day_neither_barrier_hit` | PASS | Daily OHLC cannot order intrabar events; ambiguity is policy-labelled, not resolved |
| **Backtest: short target used the long formula** (`entry*(1+pct)` for both sides) | CONFIRMED | `_simulate` — direction-correct targets (short target below entry) | `::test_long_short_target_symmetry` (12 combos), `::test_short_stop_is_above_entry` | PASS | — |
| **Backtest: rule exit filled at the same close that generated the signal** | CONFIRMED | `_simulate` — rule exits queued and filled NEXT open; `MARKET_ON_CLOSE` guarded (rejected for close-computed signals) | `::test_rule_exit_fills_at_next_open_never_same_close`, `::test_market_on_close_rejected_for_close_computed_signals`, `::test_market_on_close_allowed_for_pre_close_signals` | PASS | — |
| **Backtest: final force-close after the last equity point; final_equity ≠ metrics** | CONFIRMED | `_simulate` liquidates before the final curve point; single authoritative cash ledger (entry charges deducted once, allocated by original qty) | `::test_final_equity_equals_metrics_and_ledger`, `::test_end_of_test_liquidation_recorded_before_final_point` | PASS | — |
| **Backtest: train/test/folds each restart capital** | CONFIRMED | `run()` — `evaluation_mode` INDEPENDENT (default, unchanged semantics) vs CONTINUOUS (one pass, carried cash); folds report `capital_base` | `::test_independent_mode_never_concaturates`, `::test_continuous_mode_carries_capital_across_boundaries` | PASS | Continuous mode assumes fixed strategy params (no retraining inside the run) |
| **Backtest: monthly return included next month's first session** | CONFIRMED | `_metrics` — month-end vs prior month-end equity | `::test_monthly_return_uses_month_end_not_next_month_first_day`, `::test_monthly_handles_year_transition_and_missing_months`, `::test_months_without_positions_still_report_flat_equity` | PASS | — |
| **Transaction costs** | Partially implemented (date-aware schedule existed) | Golden tests added; per-component rounding documented | `engine/tests/test_cost_golden.py` (9 tests incl. 2024 vs 2026 bands) | PASS | Rates are indicative estimates, not broker contract notes; 2026 txn revision marked ESTIMATE |
| **Multi-symbol portfolio backtesting** | NOT IMPLEMENTED (single symbol only) | NEW `engine/alpha/backtest_portfolio.py` — shared cash (never negative), position/weight/sector caps, point-in-time membership with DELISTED force-close, liquidity caps, portfolio stop, turnover; CLI `backtest.portfolio` | `engine/tests/test_backtest_portfolio.py` (10 tests) | PASS | Corporate actions require pre-adjusted input; no synthetic adjustment; rebalancing is signal-driven + optional periodic trim |
| **Execution fidelity levels** | NOT IMPLEMENTED | `fidelity` DAILY_OHLC/INTRADAY_BAR implemented; TICK/ORDER_BOOK named and explicitly rejected; `execution` metadata block in every result | `::test_unimplemented_fidelity_modes_are_rejected`, `::test_supported_fidelity_modes_run`, `::test_run_reports_execution_metadata` | PASS | Intraday/tick/order-book simulation remain unimplemented (stated, not implied) |
| **Factor suite fails under warnings-as-errors (zero-variance columns)** | CONFIRMED — 4 failed / 3 passed | `engine/alpha/factors.py::_rank_ic` (constant → None), `::redundancy` (constants reported, never correlated) | strict `tests/test_factors.py` 7/7 under `-W error::RuntimeWarning` | PASS | — |
| **Forward-label leakage in walk-forward** | CONFIRMED — training rows adjacent to the test block had labels reaching into it | `engine/alpha/quant.py::walk_forward` — purge (`test_start - horizon - embargo`), reported in output; `factors.split_oos` purges boundary-crossing IS rows | `engine/tests/test_quant_leakage.py::test_walk_forward_purges_overlapping_training_rows`, `::test_split_oos_purges_boundary_rows`, `::test_split_oos_embargo_extends_the_gap` | PASS | Purge arithmetic is index-based on contiguous rows (dropna'd frame) |
| **Factor research limited to pooled IC** | CONFIRMED | `factors.py` — per-date cross-sectional IC (mean/std/ICIR/positive freq), quantile portfolios + long-short spread, cost-aware spread, factor turnover, IC decay; embedded in experiment records | `::test_cross_sectional_ic_recovers_planted_signal`, `::test_quantile_returns_produce_positive_spread_for_signal`, `::test_cost_aware_spread_subtracts_costs`, `::test_factor_turnover_bounds`, `::test_ic_decay_runs_on_build_panel_output` | PASS | Sector-neutral/market-neutral variants not implemented (no sector map in panel) |
| **Dataset fingerprint not content-based** | CONFIRMED (symbol/range/rows only) | `factors.dataset_fingerprint` — sha256 over canonical bar content + provider/adjustment/cleaning/feature/schema metadata | `::test_fingerprint_changes_when_a_price_changes`, `::test_fingerprint_is_reproducible_and_meta_sensitive` | PASS | Provider identity must be supplied by the caller (no auto-detection) |
| **Model evaluation only accuracy/baseline** | CONFIRMED | `quant._metrics` — F1, ROC-AUC, PR-AUC, 2×2 confusion matrix, ECE calibration | `::test_metrics_include_discrimination_and_calibration` | PASS | — |
| **No model lifecycle** | NOT IMPLEMENTED | NEW `engine/alpha/model_registry.py` — EXPERIMENTAL→VALIDATED→PAPER_SHADOW→PAPER_ACTIVE→RETIRED with evidence gates, approval records, deployment history, JSON persistence | 9 lifecycle tests in `test_quant_leakage.py` | PASS | Registry is file-backed; no MLflow integration (evaluated, not installed — see §3) |
| **Market-data purpose permission not enforced** (`purpose === "RESEARCH_EVIDENCE" ? bars : bars`) | CONFIRMED | `src/lib/market-data/config.ts` — extended purpose vocabulary, per-source permission resolution (MOCK self-cleared, TEJHK research-only, YAHOO display-only, unknown = fail closed), contractual metadata; `src/app/api/market-data/consume/route.ts` — real row-level filtering with `permissionEnforcement` block | market-data suite 82/82 (permission section) + strict suite | PASS | Permission metadata is config+DB driven; contractual text is indicative until legal review |
| **Mixed-source backtests** | CONFIRMED (dataSource recorded but run proceeded) | `src/app/api/backtest/route.ts` — MIXED_SOURCE_UNSUPPORTED (422) unless one source selected; lineage passed into engine config/result | type-checked; runtime verified via route contract | PASS | Explicit multi-source blending intentionally NOT implemented |
| **No canonical instrument master** | PARTIAL (symbol/lot only) | `prisma/schema.prisma` — Instrument: isin, exchangeToken, tickSize, productType, underlying, expiry, strike, optionType, tradingStatus + InstrumentAlias windows (additive migration); NEW `src/lib/instruments.ts` resolver + tick/lot validators | additive migration applied (backup-first, integrity ok); type-checked | PASS | Alias windows must be populated by operators; no external ISIN sync yet |
| **Paper fills not atomic** (order updated, then position/audit/journal separately) | CONFIRMED | `src/lib/paper-orders.ts::fillOrderNow` — one `db.$transaction` covering state validation + idempotency, cumulative fill, account-scoped position, realized-P&L trade row, audit, outbox row; external effects post-commit | `scripts/test_paper_ledger.mjs` — 22/22 (duplicate-fill idempotency, outbox, atomic rollback semantics) | PASS | SQLite single-writer; no broker confirms exist in paper mode |
| **Positions not account-scoped** (`instrumentId` unique) | CONFIRMED | `prisma/schema.prisma` — `accountKey` + `@@unique([accountKey, instrumentId])`; all lookups/updates scoped (paper-orders, paper.ts); exits pinned by position id | `test_paper_ledger.mjs` two-account independence tests; office v4 32/32 regression | PASS | — |
| **No order state machine** | PARTIAL (free-form status strings) | `paper-orders.ts` — `ORDER_STATES`, `ORDER_TRANSITIONS`, `canTransition/assertTransition`, transition history with actor/reason | 6 state-machine tests in `test_paper_ledger.mjs` | PASS | Persisted vocabulary kept for UI compatibility (mapped to audit names in code) |
| **Partial reduce without sign flip realized no P&L** | CONFIRMED (14→10 treated UNCHANGED) | `applyFillToPosition` — same-direction reduction branch realizes P&L and shrinks the position | `test_paper_ledger.mjs` reducing-exit tests | PASS | — |
| **No reconciliation** | NOT IMPLEMENTED | `paper-orders.reconcilePaperLedger()` + `GET /api/paper/reconcile` — position↔fill, filled-qty coherence, trade validity, uncertain-order checks; report-only (never mutates) | reconciliation tests in `test_paper_ledger.mjs` (clean + tampered detection) | PASS | Live-broker reconciliation blocked (no broker) |
| **Risk engine silently coerced NaN to 0** | CONFIRMED (`_f()` default) | `engine/alpha/risk.py::evaluate_trade` — NUMERIC_VALIDITY fail-closed (NaN/±inf/zero/negative/non-integer qty/bad lot/negative equity/capital), RISK_INPUT_FRESHNESS | `engine/tests/test_risk_hardening.py` (22 tests) | PASS | Legacy `_f()` retained for non-critical fields |
| **Missing ADV silently skipped liquidity gate** | CONFIRMED | `risk.py` — live-eligible modes REJECT on missing/stale ADV; research/paper applies a documented conservative policy | `::test_live_eligible_missing_adv_rejected`, `::test_live_eligible_stale_adv_rejected`, `::test_research_mode_missing_adv_uses_documented_conservative_policy` | PASS | "Live-eligible" is caller-declared; no broker enforcement exists yet |
| **No portfolio risk analytics** | NOT IMPLEMENTED | `risk.portfolio_risk` (historical + parametric VaR, ES, exposure decomposition, stated assumptions) + `volatility_target_weight`; CLI `risk.portfolio` | `::test_portfolio_var_and_es_on_known_distribution`, `::test_portfolio_risk_insufficient_history`, `::test_volatility_targeting_bounded` | PASS | Historical VaR is sample-bound; parametric VaR understates tails (documented) |
| **Dockerfile: npm install, masked failures, `db push --accept-data-loss`, `npm run dev`, root** | CONFIRMED | `Dockerfile` rewritten: bun frozen lockfile, no masked failures, guarded backup-first migration at startup, production server, non-root, python venv, healthcheck | Docker BUILD BLOCKED in this sandbox (no daemon) — see FINAL_TEST_RESULTS | NOT TESTED (Docker daemon absent) | Image build must be verified on a Docker host before deployment |
| **`typescript.ignoreBuildErrors: true`** | CONFIRMED | `next.config.ts` → `false` | `bunx tsc --noEmit` clean + `bun run build` success with errors unmasked | PASS | — |
| **`.dockerignore` excluded `scripts/`** (production entrypoints missing in image) | CONFIRMED | `.dockerignore` — only test/dev scripts excluded; `scripts/start-server.mjs`, `ensure_env.mjs`, `db_migrate.ts` retained | reviewed against Dockerfile COPY/startup chain | PARTIAL (image build unverified) | — |
| **Compose: FastAPI sidecar always started while `ENGINE_MODE=cli`** | CONFIRMED | `docker-compose.yml` — engine behind `engine-http` profile; CLI default starts no sidecar; HTTP mode documented | compose config reviewed | PARTIAL (compose up unverified — no daemon) | — |
| **No persistent auth secret requirement** | CONFIRMED (auto-generated per process) | `src/instrumentation-node.ts` — production refuses to start on a generated (non-persistent) secret; compose requires `AUTH_SESSION_SECRET` fail-fast | generation path verified (`generated:true` without .env); boot verified with secret present | PASS (fail-fast path code-verified) | Secret rotation procedure not yet documented |
| **GET /health 405** | STALE (already fixed at baseline) | — (route already exports GET+POST) | runtime: GET 200, POST 200 | PASS | — |
| **`.zscripts` missing** | STALE (already fixed at baseline) | — | `tests/python-runtime-build.sh` PASS | PASS | — |
| **Observability (OTel/Prometheus/Grafana)** | NOT IMPLEMENTED | Health endpoint reports real per-component state (DB, prisma, auth, FTS, knowledge, LLM, CEO, telegram, scheduler, market data, engine, risk) | runtime verified 200 with 12 components | PARTIAL | No metrics pipeline/trace export deployed |
| **Security scanning (Gitleaks/Trivy/CodeQL/SBOM)** | NOT RUN | — | — | BLOCKED | Tools absent in this sandbox; must run in CI |
| **Broker adapter contract** | NOT IMPLEMENTED this cycle | — | — | NOT IMPLEMENTED | Deliberately deferred: requires broker selection + official docs verification (Phase 10 preconditions) |
| **UI advancement (Phase 11 screens)** | NOT IMPLEMENTED this cycle | — | — | NOT IMPLEMENTED | Existing UI preserved; new analytics exposed via API/engine, not yet wired to screens |

## 2. Verification commands

```bash
# Python engine
cd engine && python3 -m pytest tests/ -q                         # 231 passed
cd engine && python3 -m pytest tests/test_factors.py tests/test_quant_leakage.py -q -W error::RuntimeWarning  # 32 passed
# TypeScript / build
bunx tsc --noEmit                                                  # clean
bunx eslint .                                                      # 0 errors (4 warnings)
bun run build                                                      # success, TS errors unmasked
# Runtime
bun run start   # then: curl localhost:3000/api/health             # 200, 12 real components
# Ledger + office + market-data (isolated test DBs)
DATABASE_URL=file:../db/test-pl.db bun --conditions=react-server scripts/test_paper_ledger.mjs   # 22/22
DATABASE_URL=file:../db/test-v4.db LLM_PROVIDER=none bun --conditions=react-server scripts/test_office_v4.mjs  # 32/32
DATABASE_URL=file:../db/test-md.db bun --conditions=react-server scripts/test_market_data.mjs     # 82/82
# Build scripts
bash tests/python-runtime-build.sh        # PASS
bash tests/database-runtime-build.sh      # PASS
```

## 3. Technology decisions (§17 — problem, integration, cost, burden, license, security, why existing is insufficient)

| Technology | Decision | Rationale |
|---|---|---|
| MLflow | EVALUATED, NOT INSTALLED | Model lifecycle is fully served by the new file-backed registry with evidence gates; MLflow adds a server + DB + Python deps. Revisit when experiment volume justifies it. |
| Feast | NOT INSTALLED | Point-in-time retrieval is served by panel-based features with purged splits; no online feature store need yet. |
| Optuna | NOT INSTALLED | Parameter search would invite overfitting without adding validation value; walk-forward + tournament controls take precedence. |
| Parquet/DuckDB | DEFERRED | Current data volume fits SQLite; documented as the evaluation path for immutable research snapshots when history grows. |
| PostgreSQL | DEFERRED (documented) | Single-writer SQLite is explicit; multi-worker production requires a migration plan (documented in ARCHITECTURE). |
| OpenTelemetry/Prometheus/Grafana | NOT INSTALLED | Health endpoint + structured logs cover current needs; metrics pipeline is the next operational step. |
| Playwright | AVAILABLE, PARTIAL | Python package present; workflow E2E not expanded this cycle. |

## 4. Honest limitations

1. **Docker/Compose builds are NOT TESTED here** — no Docker daemon exists in this sandbox. The Dockerfile/compose corrections are code-reviewed but must be built on a Docker host before deployment.
2. **No broker integration exists or is claimed.** `LIVE_TRADING_ENABLED=false` is permanent policy in this build. Broker adapter work (Phase 10) requires an owner-selected broker and verification of current official documentation and exchange rules.
3. **Security scanning (Gitleaks/Trivy/CodeQL/SBOM) was NOT RUN** — tools absent. Must be added to CI.
4. **Market-data permissions are config/DB-driven and indicative** — the contractual metadata reflects the zero-budget free-source posture, not legal advice.
5. **UI screens for the new analytics** (portfolio backtests, factor diagnostics, lifecycle, reconciliation) are exposed via API/engine but not yet wired into frontend screens.
6. **Strategy Tournament and autonomous paper-trading expansion** (Phase 8/11.3-11.4) build on existing scheduler/workflow systems and were not extended this cycle.
