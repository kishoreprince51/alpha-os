# Strategy & Backtesting Laboratory Design (Module C)

## 1. What existed before

- `engine/alpha/backtest.py`: deterministic daily-bar backtest with next-bar execution, chronological train/test split, out-of-sample folds, `paper.charges(side, qty, price, product, segment, trade_date)` date-aware statutory charges (brokerage, STT, exchange transaction, GST, stamp duty), spread-based slippage, equity curve, monthly returns, and notes. Strategies registered in `STRATEGIES`: `SMA_CROSS`, `RSI_REVERSION`, `BREAKOUT_20`, `SUPERTREND`.
- `src/app/api/backtest/route.ts`: `GET` strategies + last 25 runs; `POST` entitlement gate (`assertSourcePermitted`), single-source guard (mixed provider history rejected unless one source selected), `backtest.run` via engine, `classifyBacktest` multi-axis verdict, `BacktestRun` persistence, audit `BACKTEST_RUN`.
- `src/lib/backtest/verdict.ts`: `classifyBacktest` verdict (primary classification + reasons + summary).
- `src/components/validation/strategy-validation-dashboard.tsx` inside Pipeline Center — strategy validation dashboard; `StrategyRegistry`/`StrategyRecord` tables and `/api/strategies`.
- Frontend `BacktestingLab` was a placeholder page claiming "NOT STARTED", despite the working API and engine.

## 2. What changed

### Engine metrics (`engine/alpha/backtest.py`)
`_metrics` now additionally computes:
- `net_profit_rs` — net P&L in rupees (after charges and slippage);
- `cagr_pct` — compound annual growth from the test window equity and its bar span;
- `recovery_factor` — net profit divided by max drawdown (absolute, when non-zero);
- `exposure_pct` — percentage of bars with an open position;
- `metrics_note` — note when a metric cannot be computed (e.g. insufficient sample / zero drawdown).

`_segment_view` and train/test/fold summaries now include `sortino`, `expectancy_rs`, `avg_win`, `avg_loss` (plus the train summary gets the extra metrics above). Existing metrics (CAGR, net profit, win rate, profit factor, Sharpe, max drawdown, etc.) are preserved. Insufficient-sample handling was already present (needs ≥80 daily bars in the route; engine exposes `bars_used` and `bars_dropped_malformed`).

### Frontend (`src/components/alpha/backtest-lab.tsx`)
Replaces the placeholder. Wired to `/api/backtest`:
- run control: symbol, strategy select (from API), days, capital; POST with `trainSplitPct: 70`, `folds: 3`;
- verdict badge + summary + reasons from `classification`;
- metric grid: OOS net return, buy & hold, OOS trades, win rate, profit factor, max drawdown, Sharpe, Sortino, CAGR, recovery factor, exposure, net profit, expectancy/trade, avg win/loss, charges total, slippage total, bars used, train net;
- out-of-sample folds table;
- strategy comparison table: best stored OOS run per strategy;
- backtest history table (latest runs from GET);
- promotion pipeline notice (stages; link to Pipeline Center → Strategy Validation);
- SIMULATED HISTORY badge and disclaimer.

No new API was required; the existing endpoint remains the single source of truth.

## 3. Cost and execution assumptions (existing engine, documented)

- Signals are computed on closed daily bars and executed at the next bar (no look-ahead); slippage is modelled as a spread cost; charges are looked up by trade date through `paper.charges` so historical date slabs apply where implemented. Where the charge schedule cannot represent a historical period exactly, this remains an approximation documented in the existing engine; the upgrade did not change the charge tables.
- Only daily bars, equity segment, long/short as defined by existing strategies; F&O historical backtests, multi-leg option history, lot-size/expiry handling in backtests are **NOT IMPLEMENTED** (the F&O lab evaluates at-expiry payoff/scenarios, not historical P&L).
- Walk-forward folds are chronological and out-of-sample; train/test separation is enforced by the engine. Monte Carlo simulation, parameter sensitivity sweeps and explicit overfitting scoring are **NOT IMPLEMENTED** in the backtest endpoint. Survivorship-bias analysis: instrument master is static; delisted-symbol history is not modelled (documented limitation). Look-ahead prevention tests remain in `engine/tests/test_backtest.py`.

## 4. Metrics definitions (as implemented)

| Metric | Definition |
|---|---|
| Net profit (₹) | Final equity − initial capital over the segment, after charges and slippage |
| CAGR % | `(final_equity / initial_capital)^(365 / days) − 1` × 100 from segment duration |
| Win rate % | Winning round-trips / closed round-trips × 100 |
| Profit factor | Gross profits / gross losses (absolute) |
| Sharpe | Mean trade/bar return excess over risk-free scaled by standard deviation (existing engine convention) |
| Sortino | Same with downside deviation only |
| Max drawdown % | Largest peak-to-trough equity decline as % of peak |
| Avg win / Avg loss (₹) | Mean P&L of winning / losing trades |
| Expectancy (₹) | Mean P&L per trade |
| Recovery factor | Net profit / absolute max drawdown |
| Exposure % | Bars with an open position / bars in segment × 100 |
| Risk-adjusted returns | Represented by Sharpe, Sortino, recovery factor and the multi-axis verdict |

Metrics are computed on the out-of-sample test segment (plus train summary for comparison); fold rows expose the same core metrics per fold.

## 5. Verdict and promotion pipeline

- `classifyBacktest` produces a primary verdict (e.g. RESEARCH_CANDIDATE / REJECTED / other) from absolute OOS return, benchmark (buy & hold) return, trade count, train/test consistency, drawdown, Sharpe, profit factor and win rate. Beating a negative benchmark is not treated as profitability.
- **Promotion stages required by the brief:**
  `RESEARCH → BACKTEST → VALIDATION → OUT-OF-SAMPLE TEST → PAPER TRADING → RISK APPROVAL → AUTHORIZATION`
- Existing Alpha OS controls kept in force: `strategy_validation` engine + dashboard for validation/OOS, paper trading through the deterministic risk gateway and capital constitution, Approval Centre for approvals; live trading remains locked in code. A successful backtest never promotes a strategy automatically, and no new automatic promotion path was added. The Backtest Lab UI states this and points to the existing validation dashboard. The upgrade did not modify the risk gateway, capital limits, or approval workflow.

## 6. Known limitations / future work

- Strategy library CRUD, parameter configuration UI and strategy comparison beyond "best stored run per strategy" are not built (existing API/registry remain the source of truth).
- Monte Carlo, parameter sensitivity grids, CPCV, explicit overfitting statistics, survivorship-bias corrections and F&O backtests remain future work.
- The Backtest Lab relies on symbols that have ≥80 daily bars in the local store; MOCK dataset satisfies this for seeded symbols.
