# NEW CAPABILITY IMPLEMENTATION PLAN — Addendum §A–§H

**Date:** 2026-11-29 · **Rule in force:** every accepted feature ships with implementation + integration test + evidence; nothing is "documented only".

## Phase 1 — IMPLEMENTED this pass (evidence-cited)

### B. Portfolio Construction Engine — `engine/alpha/portfolio.py` + `engine/tests/test_portfolio.py`
Weight-centric interface (adopted from FinRL-X, MIT): every allocator returns `{symbol: weight}` summing to 1.0, long-only, no leverage.
- `equal_weight`, `min_variance`, `mean_variance` (sample covariance, optional shrinkage), `risk_parity` (iterative inverse-variance equalisation), `inverse_vol` (volatility-adjusted).
- `correlation_analysis(returns)` — pairwise correlation + concentration flags.
- `rebalance_simulation(weights_by_date, prices)` — turnover, cost drag (uses `paper.charges` schedule), drift tracking.
- `apply_risk_constraints(weights, config)` — enforces `maxSingleStockPct`/`maxSectorPct`-style caps by scaling renormalised weights; **all outputs satisfy the deterministic risk-engine constraints** (tested directly against `risk` config limits).
- Tests: 8 (weights sum, long-only, no-leverage, constraint enforcement, determinism, rebalance cost accounting, correlation output shape, risk-config compatibility).

### E. Strategy Robustness Lab — `engine/alpha/robustness.py` + `engine/tests/test_robustness.py`
- `monte_carlo_reshuffle(trade_returns, sims, seed)` — random orderings → drawdown distribution (p5/p50/p95, ruin probability).
- `bootstrap(trade_returns, sims, seed)` — resampled mean/median/std CIs.
- `parameter_sensitivity(evaluate_fn, grid)` — per-parameter dispersion (min/median/max of objective; stability flag when spread > threshold).
- Look-ahead guard test: asserts the backtest consumes only `bars[:i+1]` for signals and fills at `t+1` (causality invariant, regression-protected).
- Tests: 6.

### A. Quant Research Factory (core) — `engine/alpha/factors.py` + `engine/tests/test_factors.py`
- Factor library: `mom_6m`, `rev_1m`, `vol_20d`, `vol_ratio_20_60`, `volume_z20`, `rsi_reversal`, `atr_pct`, `ema_gap`, `gap_freq_20d`, `close_loc` (10 deterministic factors from OHLCV).
- `factor_ic(frames, horizon)` — rank IC of each factor vs forward returns, in-sample/out-of-sample split.
- `redundancy(values)` — |ρ|>0.8 clustering → redundant factor flagging (RD-Agent(Q)'s "fewer factors" principle).
- `run_experiment(frames, horizon, seed, version)` — full record: dataset fingerprint, factor list, ICs (IS/OOS), redundancy clusters, seed, config hash, code version → **reproducible**; `research_report(experiment)` renders markdown for the noticeboard/reports.
- Tests: 7 (determinism, IC sign sanity, OOS separation, redundancy detection, record completeness, report rendering).

## Phase 2 — next increments (planned, ordered)

1. **D. Experiment registry (DB-backed):** persist factor-lab records into the existing `ModelRun` table (fields already exist) via `engine/cli.py` → champion–challenger comparison API on `/api/strategies`.
2. **C. Execution simulator:** add configurable fill models + latency to `backtest._simulate` (same bar loop, no look-ahead); order-book simulation stays ⛔ until an authorised depth feed exists (never scraped).
3. **G. Gateway roles:** role-scoped tool allowlists in `/api/mcp/market-data` (owner session already required; add per-department tool scopes).
4. **A-full:** RD-Agent-style LLM hypothesis loop behind an owner-approved budget gate (uses existing `llm.ts` breaker + `BudgetConfig`).
5. **E-full:** hyperparameter optimisation loop (in-house, seeds pinned; vectorbt only if sweep volume justifies the Commons-Clause review).

## Phase 3 — external-dependency gates (blocked, licence/credential-bound)

| Item | Gate |
|---|---|
| Corporate actions via yfinance | evaluation + owner approval (Apache-2.0 cleared) |
| Jugaad Data / Tej Bazaar expansion (§H) | licence + ToS verification (jugaad licence unverified; TejHQ stays research-EOD class) |
| Kronos real model | weights + runtime (unchanged) |
| Filing/earnings/RBI/SEBI ingestion (§F) | data-source discovery cycle + licence check; page-citation schema drafted from FinRobot patterns |

## Integration rules compliance

- 19 departments / 57-employee roster untouched; capabilities assigned to existing roles.
- TypeScript orchestration (workflows, MCP, UI) unchanged; new computation is deterministic Python, separated from LLMs as before.
- SQLite retained; no new runtime dependencies; live trading remains disabled and every allocator output still terminates at the deterministic risk gate.
