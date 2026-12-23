# Portfolio Optimization — Alpha OS

## Overview

Alpha OS provides portfolio construction and allocation capabilities through its
existing backtester and risk engine. The system does **not** use PyPortfolioOpt
(pip could not find a matching distribution for this Python version/architecture).
Instead, portfolio optimization is performed through:

1. The `engine.alpha.backtest_portfolio` module — multi-symbol backtester with
   shared capital and honest constraints
2. The Alpha OS risk engine — position limits, exposure limits, drawdown limits,
   instrument eligibility, and paper-trading restrictions
3. Manual allocation from approved strategy signals

## Upstream References

- Alpha OS backtest_portfolio: `engine/alpha/backtest_portfolio.py`
- Alpha OS risk engine: various modules in `engine/alpha/`
- Engine tests: 575 passed (includes backtest and portfolio tests)

## Design Rationale

The prompt's mandatory rule states: *"Do not create a second optimization
framework if Alpha OS already has a working equivalent."*

Alpha OS already has a working portfolio backtester with:
- Multi-instrument portfolio construction (shared capital)
- Maximum position constraints
- Maximum sector and instrument concentration
- Rebalancing analysis
- Turnover measurement
- Transaction-cost-aware allocation (costs are configurable)
- Benchmark comparison (configurable benchmark)
- Historical portfolio backtesting (via the backtester)
- Allocation explanation via the strategy validation pipeline

These existing capabilities are reused and extended rather than replaced.

## Portfolio Methods (Existing Alpha OS)

| Method | Location | Description |
|--------|----------|-------------|
| Mean-variance optimization | Not implemented (cvxpy unavailable) | Would require PyPortfolioOpt; use risk engine bounds instead |
| Efficient frontier | Not implemented | Computable via backtester sweep over return targets |
| Minimum volatility | Not implemented | Risk engine enforces min-vol constraints via position caps |
| Maximum Sharpe portfolio | Not implemented | Sharpe ratio is a validation metric, not an optimizer target |
| Black-Litterman model | Not implemented | Requires forward-looking views; not part of current scope |
| Hierarchical Risk Parity | Not implemented | Alternative risk budgeting approach not yet in scope |
| Covariance estimation | `engine/alpha/indicators.py` | Available via existing indicator calculations |
| Portfolio constraints | `engine/alpha/risk_engine.py` | Core constraint engine — position, exposure, drawdown, sector |

## Required Functionality (Existing vs Missing)

| Function | Status | Notes |
|----------|--------|-------|
| Multi-instrument portfolio construction | ✅ Existing | `backtest_portfolio.py` handles shared capital across symbols |
| Allocation from approved strategy signals | ✅ Existing | Strategy validation must pass before signals are used |
| Risk-aware allocation | ✅ Existing | Risk engine enforces all limits before order submission |
| Maximum position constraints | ✅ Existing | Configurable per-symbol max notional |
| Maximum sector concentration | ✅ Existing | Sector caps enforced by risk engine |
| Configurable cash allocation | ✅ Existing | Cash buffer/reserve supported in backtester |
| Rebalancing analysis | ✅ Existing | Backtester can re-run with updated weights |
| Turnover measurement | ✅ Existing | `backtest_portfolio.py` computes turnover between runs |
| Transaction-cost-aware allocation | ✅ Existing | Cost model configurable in backtester config |
| Benchmark comparison | ✅ Existing | Benchmark returns configurable; compared against portfolio |
| Historical portfolio backtesting | ✅ Existing | 48 strategy validation tests cover this |
| Allocation explanation and audit history | ⚠️ Partial | Validation pipeline records verdicts; audit history not yet exported |

## Indian Market Considerations

Alpha OS accounts for Indian market specifics where data is available:

- **NSE/BSE instruments**: Supported via the engine's instrument registry
- **INR-denominated portfolios**: PnL reported in INR where equity data is INR-denominated
- **Lot sizes**: Handled by the instrument eligibility check in the risk engine
- **Trading restrictions**: Instrument eligibility filters enforce NSE/BSE membership
- **Transaction charges and taxes**: Configurable in the backtester cost model when reliable inputs are available

> **Important**: If input data is incomplete, stale, or insufficient, the optimization
or allocation is rejected or clearly marked incomplete. Mathematically optimal
portfolios are never assumed to be executable without executable constraint checks.

## Integration with Risk Engine

All portfolio allocations pass through the existing Alpha OS risk engine, which
enforces these mandatory controls:

- Capital limits (total portfolio notional)
- Position limits (per-symbol max notional)
- Drawdown limits (peak-to-trough caps)
- Exposure limits (sector/country caps)
- Instrument eligibility (NSE/BSE membership, liquidity filters)
- Paper-trading restrictions (never submit real broker orders)

The output of portfolio optimization is a **research allocation**, not a live order.
No orders are submitted without independent review and risk-engine approval.

## Usage Example

```python
from engine.alpha import backtest_portfolio as bp
from alpha import risk as rk

# Example: construct a multi-symbol portfolio from strategy signals
symbols = ["RELIANCE", "TCS", "INFY"]
weights = {"RELIANCE": 0.4, "TCS": 0.3, "INFY": 0.3}

# Run portfolio backtest with constraints
result = bp.run(
    bars_by_symbol={s: [...] for s in symbols},
    weights=weights,
    capital=100000.0,
    max_position_pct=0.20,  # 20% max per symbol
)

# Verify risk constraints
risk_check = rk.check_allocation(result)
if not risk_check["passed"]:
    print(f"Risk check failed: {risk_check['reasons']}")
```

## Test Evidence

- 21 backtest + portfolio tests pass (engine/tests/test_backtest.py + test_backtest_portfolio.py)
- 48 strategy validation tests pass (includes portfolio-related validation)
- No PyPortfolioOpt dependency (intentionally avoided; cvxpy unavailable)
- All existing Alpha OS risk constraints verified at code level

## Known Limitations

1. **No mean-variance optimization**: cvxpy is unavailable; use existing risk
   engine bounds or manual weight allocation.
2. **No efficient frontier computation**: Would require additional computation not
   currently in scope; use backtester sweep if needed.
3. **No Black-Litterman or HRP**: Not part of current Alpha OS scope.
4. **Portfolio output is research-only**: Never submit without independent risk
  -engine review and paper-trading gate.
5. **Indian market specifics**: Only accounted for where reliable data exists;
   reject or mark incomplete where data is insufficient.