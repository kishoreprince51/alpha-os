# STRATEGY_PERFORMANCE_REPORT.md

Audit date: 2026-12-18.

## Status

No external strategy has been imported, so there is no third-party strategy performance to report. Fabricating performance is forbidden.

## Existing in-repo performance evidence

- Strategy tournament (`scripts/strategy_tournament.py`): 1 accepted, 4 rejected. Accepted: RSI strategy ~3.59% return, 75 trades (run earlier in the project; see `reports/15_STRATEGY_TOURNAMENT_QA.md`).
- Backtest verdict classifier: never returns "EDGE"; multi-axis classification (`reports/BACKTEST_VERDICT_REMEDIATION.md`).
- ML pipeline: champion approved, challenger rejected, rollback verified (`artifacts/`, `reports/14_ML_TRADE_LEARNING_QA.md`).

## Performance evaluation fields required for any imported strategy

Net profit after costs, max drawdown, Sharpe, Sortino, profit factor, expectancy, turnover, trade count, stability across periods, out-of-sample performance, cost sensitivity, regime robustness, correlation to existing strategies, capacity/liquidity.

## Honest conclusion

External strategy performance: NOT MEASURED (no strategies imported). Infrastructure to measure it: READY (registry + validation + models + meta-labeling + regime).
