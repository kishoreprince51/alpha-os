# Project Alpha OS — Remediation Changelog

Chronological record of every change made during the 2026-12-06 remediation. Every entry lists the defect, the file/function changed, and the test that proves the fix.

---

## Phase 1 — Backtesting engine (`engine/alpha/backtest.py`, rewritten)

### 1.1 Entry-day stop/target evaluation — FIXED
- **Defect:** a new position entered at bar t+1's open was never evaluated against bar t+1's own high/low; entry-day stop-outs were impossible.
- **Change:** `_simulate` now evaluates the entry bar's range immediately after the entry fill (both-barrier policy applies).
- **Tests:** `test_entry_day_stop_is_evaluated`, `test_entry_day_target_is_evaluated`, `test_entry_day_neither_barrier_hit`, `test_entry_day_both_barriers_conservative_stop_first`.

### 1.2 Short-position target calculation — FIXED
- **Defect:** `target = entry * (1 + target_pct)` was applied to BOTH directions; a short could never reach its "target" (it sat above entry).
- **Change:** direction-correct targets: long `entry*(1+pct)`, short `entry*(1-pct)`; stops already mirrored, verified.
- **Tests:** `test_long_short_target_symmetry` (12 combos), `test_short_stop_is_above_entry`.

### 1.3 Rule-exit same-close look-ahead — FIXED
- **Defect:** rule exits computed from a bar's close filled at that same close.
- **Change:** rule exits are queued (`exit_pending`) and filled at the NEXT open by default (`NEXT_OPEN`). Explicit policies added: `MARKET_ON_CLOSE` (rejected for close-computed signals; allowed only with `signal_timing=PRE_CLOSE`), `LIMIT` (fills at limit, TTL expiry → market), `STOP_MARKET`, `STOP_LIMIT`.
- **Tests:** `test_rule_exit_fills_at_next_open_never_same_close`, `test_market_on_close_rejected_for_close_computed_signals`, `test_market_on_close_allowed_for_pre_close_signals`, `test_limit_exit_policy_fills_at_limit`, `test_limit_exit_expires_to_market_after_ttl`.

### 1.4 Final equity / accounting — FIXED
- **Defect:** end-of-test force-close happened after the last equity point; `final_equity` ≠ `metrics.final_equity`; entry charges were double-counted in cash.
- **Change:** liquidation before the final curve point; single authoritative cash ledger (entry charges deducted once at entry, allocated per close by original quantity); invariant `final == curve[-1] == start + Σ net_pnl`.
- **Tests:** `test_final_equity_equals_metrics_and_ledger`, `test_end_of_test_liquidation_recorded_before_final_point`.

### 1.5 Train/test/walk-forward capital — FIXED
- **Defect:** every segment restarted from the configured capital and could be misread as a continuous result.
- **Change:** `evaluation_mode` config: `INDEPENDENT` (standalone segments, never concatenated — default, preserves existing behaviour) and `CONTINUOUS` (single pass, cash/positions carry across boundaries, segment metrics are views of one curve). Every fold reports its `capital_base`.
- **Tests:** `test_independent_mode_never_concaturates`, `test_continuous_mode_carries_capital_across_boundaries` (train×test compounds exactly to the continuous return).

### 1.6 Monthly performance attribution — FIXED
- **Defect:** a month's return was closed with the FIRST equity point of the NEXT month, leaking the next month's first session into the prior month.
- **Change:** month-end equity vs prior month-end equity; missing months simply absent; year transitions handled by ISO sort.
- **Tests:** `test_monthly_return_uses_month_end_not_next_month_first_day`, `test_monthly_handles_year_transition_and_missing_months`, `test_months_without_positions_still_report_flat_equity`.

### 1.7 Liquidity, partial fills, entry rejection — ADDED
- **Change:** optional `liquidity` config (`adv_shares` or bar-volume participation); partial entries recorded, partial exits carried to the next open; impossible entries rejected and counted.
- **Tests:** `test_entry_rejected_when_capital_cannot_buy_one_share`, `test_partial_entry_under_liquidity_cap`, `test_partial_exit_carries_remainder_to_next_open`.

### 1.8 Execution fidelity + metadata — ADDED
- **Change:** `fidelity` (`DAILY_OHLC` default, `INTRADAY_BAR` supported, `TICK`/`ORDER_BOOK` explicitly rejected as not implemented); every result carries an `execution` block (resolution, policy, slippage model, commission model, limit assumptions, data source/license).
- **Tests:** `test_unimplemented_fidelity_modes_are_rejected`, `test_supported_fidelity_modes_run`, `test_run_reports_execution_metadata`.

### 1.9 Multi-symbol portfolio backtester — NEW (`engine/alpha/backtest_portfolio.py`)
- Shared cash (never negative), position/weight/sector caps, per-symbol strategies, point-in-time membership windows with DELISTED force-close, liquidity caps, portfolio-level stop, periodic rebalance, turnover reporting, full execution metadata. CLI command `backtest.portfolio`.
- **Tests:** `engine/tests/test_backtest_portfolio.py` (10 tests).

### 1.10 Golden transaction-cost tests — NEW (`engine/tests/test_cost_golden.py`)
- Hand-computed statutory charges for EQ intraday buy/sell, EQ delivery, FUT before/after the 2026-04-01 band, linear scaling, effective-dated difference. 9 tests.

## Phase 2 — Quant research and ML correctness

### 2.1 Zero-variance factor warnings — FIXED (`engine/alpha/factors.py`)
- **Defect:** constant factor columns reached numpy's covariance kernel → RuntimeWarnings; strict suite failed 4/7.
- **Change:** `_rank_ic` returns None for constant factor/target; `redundancy` reports constant columns separately and never correlates them.
- **Tests:** strict `test_factors.py` 7/7; `test_redundancy_reports_constant_columns_without_warnings`.

### 2.2 Forward-label leakage — FIXED (`engine/alpha/quant.py`, `factors.py`)
- **Defect:** walk-forward trained on rows whose `horizon`-day outcome window reached into the test block; factor `split_oos` had the same boundary leak.
- **Change:** purged walk-forward (`train_end = test_start - horizon - embargo`), purge sizes reported in output; `split_oos(..., horizon, purge, embargo)` drops boundary-crossing IS rows.
- **Tests:** `test_walk_forward_purges_overlapping_training_rows`, `test_split_oos_purges_boundary_rows`, `test_split_oos_embargo_extends_the_gap`, `test_purge_prevents_future_info_influence`.

### 2.3 Factor research upgrade — ADDED (`engine/alpha/factors.py`)
- Per-date cross-sectional Rank IC (mean, std, ICIR, positive-IC frequency, skipped constant cross-sections), quantile portfolios with long-short spread, cost-aware spread, factor turnover (rank autocorrelation), IC decay by horizon; diagnostics embedded in experiment records.
- **Tests:** `test_cross_sectional_ic_*`, `test_quantile_returns_*`, `test_cost_aware_spread_*`, `test_factor_turnover_bounds`, `test_ic_decay_runs_on_build_panel_output`, `test_run_experiment_strict_mode_clean`.

### 2.4 Dataset fingerprint — FIXED (`engine/alpha/factors.py`)
- **Defect:** fingerprint hashed only symbol/date-range/row-count — content changes were invisible.
- **Change:** sha256 over canonical bar content + provider/adjustment/cleaning/feature/schema metadata.
- **Tests:** `test_fingerprint_changes_when_a_price_changes`, `test_fingerprint_is_reproducible_and_meta_sensitive`.

### 2.5 Model evaluation + lifecycle — ADDED (`engine/alpha/quant.py`, `engine/alpha/model_registry.py`)
- Metrics now include F1, ROC-AUC, PR-AUC, 2×2 confusion matrix, ECE calibration; lifecycle registry with evidence-gated transitions (evaluation report → VALIDATED; approval → PAPER_SHADOW; paper evidence → PAPER_ACTIVE; reason → RETIRED), deployment history, JSON persistence.
- **Tests:** `test_metrics_include_discrimination_and_calibration`, 9 lifecycle tests in `test_quant_leakage.py`.

## Phase 3 — Market-data engineering

### 3.1 Purpose enforcement — FIXED (`src/lib/market-data/config.ts`, `src/app/api/market-data/consume/route.ts`)
- **Defect:** `purpose === "RESEARCH_EVIDENCE" ? bars : bars` returned identical rows for every purpose.
- **Change:** per-source permission resolution (`SOURCE_PURPOSES`, `barSourceAllowed`, `enforceBarPurposes`), extended purpose vocabulary, contractual metadata (`PERMISSION_CATEGORY_META`), row-level filtering with explicit `permissionEnforcement` reporting, fail-closed for unknown sources.
- **Tests:** market-data suite 82/82.

### 3.2 Mixed-source backtests — FIXED (`src/app/api/backtest/route.ts`)
- Mixed history rejected (`MIXED_SOURCE_UNSUPPORTED`, 422) unless one source selected; lineage (`data_source`/`data_license`) flows into the engine result.

### 3.3 Canonical instrument master — ADDED (`prisma/schema.prisma`, `src/lib/instruments.ts`)
- ISIN, exchange token, tick size, product type, underlying, expiry, strike, option type, trading status + `InstrumentAlias` identity windows; point-in-time resolver; lot/tick validators. Additive migration applied with backup and integrity checks.

## Phase 4 — Order management and financial ledger

### 4.1 Atomic fills — FIXED (`src/lib/paper-orders.ts::fillOrderNow`)
- **Defect:** order was marked FILLED before position/journal/audit updates — a crash could leave a FILLED order without a position.
- **Change:** one `db.$transaction` covering state validation + idempotency, cumulative fill update, account-scoped position, realized-P&L trade row, audit and `OutboxEvent`; external side effects (Telegram, snapshot, budget) run post-commit. Tests: `scripts/test_paper_ledger.mjs` (22/22).

### 4.2 Account-scoped positions — FIXED (`prisma/schema.prisma`, `src/lib/paper-orders.ts`, `src/lib/paper.ts`)
- **Defect:** `PaperPosition.instrumentId @unique` — two accounts could not hold the same instrument.
- **Change:** `accountKey` + `@@unique([accountKey, instrumentId])`; every lookup/update/delete scoped; risk-monitor exits pinned by position id.

### 4.3 Order state machine — ADDED (`src/lib/paper-orders.ts`)
- `ORDER_STATES`/`ORDER_TRANSITIONS`/`assertTransition`; every transition recorded with timestamp, reason and actor.

### 4.4 Partial-reduce bug — FIXED (`applyFillToPosition`)
- **Defect:** a same-direction reduction (e.g. long 14 → 10) hit the "increase" branch and returned UNCHANGED — no P&L realized, position not shrunk.
- **Change:** explicit partial-reduce branch realizing P&L on the closed quantity.

### 4.5 Reconciliation — ADDED (`reconcilePaperLedger`, `GET /api/paper/reconcile`)
- Position↔fill consistency, filled-qty coherence, trade validity, uncertain-order detection; report-only (never mutates financial history).

## Phase 5 — Risk management

### 5.1 Numerical safety — FIXED (`engine/alpha/risk.py::evaluate_trade`)
- Fail-closed `NUMERIC_VALIDITY` gate (NaN/±inf/zero/negative/non-integer qty/invalid lot/negative equity or capital) + `RISK_INPUT_FRESHNESS` for stale references. Tests: `test_risk_hardening.py` 22/22.

### 5.2 Liquidity fail-closed — FIXED (`risk.py`)
- Live-eligible modes reject missing/stale ADV (`LIQUIDITY_DATA_REQUIRED`); research/paper applies a documented conservative policy.

### 5.3 Portfolio risk — ADDED (`risk.portfolio_risk`, `risk.volatility_target_weight`, CLI `risk.portfolio`)
- Historical + parametric VaR, Expected Shortfall, exposure decomposition, volatility targeting; statistical assumptions stated in output.

## Phase 6 — Docker and production startup

- `Dockerfile` rewritten: bun frozen lockfile, `prisma generate` fatal on failure, guarded backup-first migration at startup (never `--accept-data-loss`), production server, non-root user, Python venv, healthcheck. `next.config.ts` `typescript.ignoreBuildErrors=false`. `.dockerignore` retains required production scripts. Compose requires `AUTH_SESSION_SECRET` fail-fast and moves the FastAPI sidecar behind the `engine-http` profile. Production boot refuses ephemeral generated auth secrets (`src/instrumentation-node.ts`).
- **Docker image build NOT TESTED — no Docker daemon in this environment.**

---

## 2026-12-06 (second loop) — Continuous autonomous fix cycle (6 cycles)

### Cycle 1 — Portfolio accounting (D2, D1)
- Reproduced the reviewer's flat-market defect shape: mid-hold equity 80,083.68 for both long and short on an unmoved price (fictitious 19.92% max drawdown).
- Root cause: `Cash + Σ qty×(last−entry)×dir` on top of a cash ledger that already moved the entry notional.
- Fix: authoritative identity `Equity = Cash + Σ_long qty×last − Σ_short qty×last` used for the curve, sizing equity and rebalance targets; rebalance trims now produce market fills with full trade records.
- 17 mandatory synthetic tests added (all 15 required scenarios + symmetry + ledger sweep). Live paper ledger verified already-correct.

### Cycle 2 — Transaction costs (D3, D4)
- Researched official sources (NSE investor stamp-duty page, Zerodha charges page, STT guidance) on 2026-12-06.
- Confirmed the reviewer's finding: derivatives stamp duty was charged SELL-side with a 0.1% options rate; the official schedule is BUY-side (futures 0.002%, options 0.003%).
- Rebuilt effective-dated bands (2020-07-01 / 2024-10-01 / 2026-04-01) with sourced `line_items[]` (charge, side, base, rate, source URL, verified_at), corrected STT ladder (incl. exercised options on intrinsic value), futures brokerage min(₹20, 0.03%), IPFT ₹10/crore, additive rounded totals, EXERCISE product.
- 22 independently computed golden tests. Legacy test encoding the defect corrected with its reasoning documented.

### Cycle 3 — Market-data permission enforcement (D5, D8)
- Central entitlement service (`src/lib/market-data/entitlements.ts`): fail-closed purpose resolution, DB-authoritative source permissions with expiry, per-row bar filtering with audit, export gate, hot-path sync check.
- Applied at: quotes route (purpose param + per-quote withholding), backtest route (purpose gate → 403 + permission metadata), `getBars` (purpose-aware filtering), `getLastLabeledPrice` (fail-closed candidate selection).
- 17 bypass tests through every interface. RESEARCH_EOD gained a documented paper-simulation-only ORDER_PRICING carve-out.

### Cycle 4 — Risk engine hardening (D6)
- Reproduced all four reported failures plus a crash: NaN equity ALLOWED, infinite equity OverflowError, side=ROBOT accepted as short, short target above entry ALLOWED.
- Fixed: non-finite equity/capital/P&L rejected; side closed vocabulary; geometry Long `Stop<Entry<Target` / Short `Target<Entry<Stop`; tick-size coherence; +14 regression tests.
- Emergency cancel-all added and wired into the kill switch (+2 ledger tests).

### Cycle 5 — Quant integration (D10)
- `factors.experiment` and `factor.diagnostics` wired into the engine CLI and probed end-to-end (purged split, content fingerprint, 10 factor diagnostics with honestly-skipped constant cross-sections).

### Cycle 6 — Independent verification and packaging
- Independent QA probes (outside the fix-test surface): mixed-direction ledger identity exact, hand-derived stamp duty matches, band boundaries inclusive, bypass variants denied.
- This register, the QA report, and PROJECT_ALPHA_VERIFIED_UPGRADE.zip produced.
