# Project Alpha OS — Implementation Status

**Updated:** 2026-12-06 (living document; updated at the end of each phase)
**Status vocabulary:** VERIFIED (tested, evidence exists) · IMPLEMENTED (code present, tests passing) · PARTIAL (subset done) · BLOCKED (external dependency) · NOT IMPLEMENTED

## Phase 0 — Repository discovery and baseline

| Item | Status | Evidence |
|---|---|---|
| Repository inventory (frontend, API, engine, risk, data, orders, DB, agents, workflows, Telegram, skills, Docker) | VERIFIED | `reports/BASELINE_RESULTS.md` §2; module maps in the remediation changelog |
| Baseline test run (Python 125, strict factor 4F/3P, health, tsc, prisma, lint, build) | VERIFIED | `reports/BASELINE_RESULTS.md` §1 |
| Stale findings reconciled (`.zscripts`, GET /health) | VERIFIED | re-executed, both pass at baseline |
| `reports/BASELINE_RESULTS.md` | VERIFIED | this file set |
| `reports/IMPLEMENTATION_STATUS.md` | VERIFIED | this file |
| `reports/REMEDIATION_CHANGELOG.md` | VERIFIED | this file set |

## Phase 1 — Backtesting engine (P0)

| Item | Status | Evidence |
|---|---|---|
| Entry-day stop/target evaluation | VERIFIED | `engine/tests/test_backtest_execution.py::test_entry_day_stop_is_evaluated`, `::test_entry_day_target_is_evaluated` |
| Both-barriers intrabar policy (conservative default) | VERIFIED | `::test_entry_day_both_barriers_conservative_stop_first`, `::..._target_first_policy` |
| Gap-through-stop honest fills (long and short) | VERIFIED | `::test_gap_below_stop_for_long_fills_at_open`, `::test_gap_above_stop_for_short_fills_at_open` |
| Direction-correct targets + long/short symmetry | VERIFIED | `::test_long_short_target_symmetry` (12 parameter combinations), `::test_short_stop_is_above_entry` |
| NEXT_OPEN rule exits (never same-close) | VERIFIED | `::test_rule_exit_fills_at_next_open_never_same_close` |
| MARKET_ON_CLOSE guard (close-computed signals rejected) | VERIFIED | `::test_market_on_close_rejected_for_close_computed_signals`, `::..._allowed_for_pre_close_signals` |
| LIMIT / STOP_MARKET / STOP_LIMIT exit policies with TTL | VERIFIED | `::test_limit_exit_policy_fills_at_limit`, `::test_limit_exit_expires_to_market_after_ttl` |
| Final equity == metrics final equity == ledger identity | VERIFIED | `::test_final_equity_equals_metrics_and_ledger`, `::test_end_of_test_liquidation_recorded_before_final_point` |
| Entry rejection + partial entry/exit under liquidity caps | VERIFIED | `::test_entry_rejected_when_capital_cannot_buy_one_share`, `::test_partial_entry_under_liquidity_cap`, `::test_partial_exit_carries_remainder_to_next_open` |
| Independent vs continuous evaluation modes | VERIFIED | `::test_independent_mode_never_concaturates`, `::test_continuous_mode_carries_capital_across_boundaries` |
| Monthly calendar attribution (month/year transitions, gaps) | VERIFIED | `::test_monthly_return_uses_month_end_not_next_month_first_day`, `::test_monthly_handles_year_transition_and_missing_months`, `::test_months_without_positions_still_report_flat_equity` |
| Golden transaction-cost tests (effective-dated, segment-specific) | VERIFIED | `engine/tests/test_cost_golden.py` (9 tests) |
| Multi-symbol portfolio backtesting (shared cash, limits, membership, liquidity, turnover, portfolio stop) | VERIFIED | `engine/alpha/backtest_portfolio.py`, `engine/tests/test_backtest_portfolio.py` (10 tests) |
| Execution fidelity modes (DAILY_OHLC, INTRADAY_BAR; TICK/ORDER_BOOK named but rejected) | VERIFIED | `::test_unimplemented_fidelity_modes_are_rejected`, `::test_supported_fidelity_modes_run`, `::test_run_reports_execution_metadata` |

## Phase 2 — Quantitative research and ML correctness

| Item | Status | Evidence |
|---|---|---|
| Zero-variance factor handling (strict warning-clean suite) | VERIFIED | `engine/tests/test_factors.py` 7/7 under `-W error::RuntimeWarning` |
| Forward-label purge in walk-forward + embargo | VERIFIED | `engine/tests/test_quant_leakage.py::test_walk_forward_purges_overlapping_training_rows`, `::test_split_oos_purges_boundary_rows`, `::test_split_oos_embargo_extends_the_gap` |
| Per-date cross-sectional IC, ICIR, positive-IC frequency | VERIFIED | `::test_cross_sectional_ic_recovers_planted_signal`, `::test_cross_sectional_ic_skips_constant_cross_sections` |
| Quantile portfolios, long-short spread, cost-aware spread | VERIFIED | `::test_quantile_returns_produce_positive_spread_for_signal`, `::test_cost_aware_spread_subtracts_costs` |
| Factor turnover + IC decay | VERIFIED | `::test_factor_turnover_bounds`, `::test_ic_decay_runs_on_build_panel_output` |
| Content-based dataset fingerprint (price-change sensitive, meta-sensitive) | VERIFIED | `::test_fingerprint_changes_when_a_price_changes`, `::test_fingerprint_is_reproducible_and_meta_sensitive` |
| Model metrics: F1, ROC-AUC, PR-AUC, confusion matrix, ECE calibration | VERIFIED | `::test_metrics_include_discrimination_and_calibration` |
| Model lifecycle registry (EXPERIMENTAL→VALIDATED→PAPER_SHADOW→PAPER_ACTIVE→RETIRED, evidence gates, deployment history) | VERIFIED | `engine/alpha/model_registry.py`, 9 lifecycle tests |

## Phases 3–12

Tracked in `reports/FINAL_REMEDIATION_REPORT.md` as they complete; see the changelog for per-change detail. Items not finished in this session are recorded there with explicit NOT IMPLEMENTED / BLOCKED status — never implied complete.

## Phase 3 — Market-data engineering

| Item | Status | Evidence |
|---|---|---|
| Real purpose-permission enforcement (per-source, fail-closed) | VERIFIED | market-data suite 82/82; `enforceBarPurposes` + `permissionEnforcement` response block |
| Mixed-source backtest rejection + lineage | VERIFIED | `MIXED_SOURCE_UNSUPPORTED` in backtest route; `execution.data_source` in results |
| Canonical instrument master (ISIN/tick/product/expiry/alias windows) | VERIFIED | additive migration applied (backup-first); `src/lib/instruments.ts` resolver + validators |
| Extended purpose vocabulary + contractual metadata | VERIFIED | `PERMISSION_CATEGORY_META`, `SOURCE_PURPOSES` |
| Historical storage evaluation (Parquet/DuckDB/PostgreSQL) | DOCUMENTED | MARKET_DATA_GUIDE — evaluated, deployment deferred |

## Phase 4 — Order management and financial ledger

| Item | Status | Evidence |
|---|---|---|
| Transactional atomic fills (order+position+trade+audit+outbox) | VERIFIED | `scripts/test_paper_ledger.mjs` 22/22 |
| Idempotent duplicate-fill protection | VERIFIED | duplicate-fill test (second callback → ORDER_NOT_OPEN) |
| Account-scoped position identity | VERIFIED | composite unique `(accountKey, instrumentId)`; two-account independence test |
| Order state machine with validated transitions | VERIFIED | 6 state-machine tests |
| Partial-reduce P&L bugfix | VERIFIED | reducing-exit tests |
| Reconciliation service + endpoint | VERIFIED | clean + tampered-detection tests; `/api/paper/reconcile` |

## Phase 5 — Risk management

| Item | Status | Evidence |
|---|---|---|
| Numerical safety (fail-closed on NaN/inf/invalid) | VERIFIED | `test_risk_hardening.py` 22/22 |
| Liquidity fail-closed (live-eligible) + documented conservative paper policy | VERIFIED | missing/stale ADV rejection tests |
| Portfolio risk (VaR historical+parametric, ES, exposure) | VERIFIED | known-distribution golden test |
| Volatility targeting | VERIFIED | bounded-weight tests |
| Derivatives risk (Greeks/margin scenarios) | PARTIAL | existing `fno.py` research utilities; no live margin inference (by design) |

## Phase 6 — Docker, database and production deployment

| Item | Status | Evidence |
|---|---|---|
| Dockerfile corrections (bun frozen lockfile, no accept-data-loss, no masked failures, production server, non-root, venv, healthcheck) | IMPLEMENTED — NOT TESTED (Docker daemon absent) | code-reviewed; build must be verified on a Docker host |
| `typescript.ignoreBuildErrors` off | VERIFIED | tsc clean + build success unmasked |
| `.dockerignore` keeps required production scripts | IMPLEMENTED | reviewed against startup chain |
| Compose auth secret fail-fast + optional engine profile | IMPLEMENTED | compose config reviewed |
| Production auth-secret fail-fast at boot | VERIFIED | generation path returns `generated:true` without .env; boot verified with secret |
| GET `/health` | VERIFIED | runtime 200 (12 components) |
| Versioned migrations | PARTIAL | backup-first non-destructive push with integrity checks; full versioned migration files deferred |
