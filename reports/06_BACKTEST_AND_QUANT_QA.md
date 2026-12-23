# 06 — BACKTEST AND QUANTITATIVE ENGINE QA (PHASE D)

**Scope:** the in-house Python backtester (`engine/alpha/backtest.py`), its four built-in strategies, execution/cost modelling, validation splitting, and the persisted `BacktestRun` records. **No third-party backtest engine is installed or called.**

## 1. Runtime evidence

Live API runs on a freshly seeded MOCK dataset (RELIANCE, 499 daily bars after one malformed bar dropped, 70/30 chronological split, 3 folds, ₹1,00,000 capital, 0.5% risk/trade, 6 bps spread):

| Strategy | Train trades | Train net % | Test trades | Test net % | Test DD % | Test Sharpe | Win % | Verdict |
|---|---|---|---|---|---|---|---|---|
| SMA_CROSS | 1 | +8.161 | 2 | −1.007 | 1.01 | −1.772 | 0 | OWNER_REVIEW |
| RSI_REVERSION | 3 | +0.089 | **14** | **−5.872** | 6.36 | −3.151 | 7.14 | **EDGE** |
| BREAKOUT_20 | 9 | +0.335 | 3 | −1.517 | 1.59 | −2.234 | 0 | OWNER_REVIEW |
| SUPERTREND | 1 | −23.888 | 1 | +14.326 | 2.94 | 2.97 | 100 | OWNER_REVIEW |

Buy-and-hold on the same test window: **−32.03%** (MOCK data). Each run persisted train/test/fold/monthly JSON, charges, slippage and a disclaimer. Three folds per run were produced for RSI_REVERSION (e.g. −3.275%, −1.231%, −0.017%).

## 2. What works

- Chronological train/test separation, fold windows with independent capital, purge/embargo logic exists in the walk-forward laboratory (`engine/alpha/quant.py`) and is covered by `tests/test_quant_leakage.py`.
- Next-bar execution, stop/target handling, spread slippage, date-aware statutory charges and final liquidation are implemented in the backtester and asserted by `test_backtest_execution.py`, `test_backtest.py`, `test_backtest_portfolio.py`.
- Source-consistency gate: mixed providers are rejected (`MIXED_SOURCE_UNSUPPORTED`) rather than silently blended; entitlement purpose is checked before any bar is read.
- A MOCK run is explicitly labelled `dataSource: MOCK` in DB, API and UI.

## 3. Defects and limitations

| ID | Severity | Finding |
|---|---|---|
| BT-01 | **High** | `verdict = "EDGE"` is emitted whenever the strategy beats buy-and-hold by >1 percentage point, even with a **negative absolute OOS return**. RSI_REVERSION lost 5.87% and still displays “EDGE”. This is a financially misleading label and must say “beat B&H, absolute loss” or require positive absolute return. |
| BT-02 | Medium | Built-in SMA/BREAKOUT/SUPERTREND produce very few trades (1–9) on 500 bars; one trade in test makes Sharpe/win-rate statistically meaningless. Minimum-trade evidence exists but the UI/verdict do not suppress the metric. |
| BT-03 | Medium | Only MOCK data was testable; no real EOD history, no corporate actions, no survivorship-bias-controlled historical universe. Therefore no profitability conclusion is possible. |
| BT-04 | Medium | Fidelity is daily OHLC only. Intraday/tick/order-book backtesting is not implemented; no claim of tick accuracy is supported. |
| BT-05 | Low | The API reports “EDGE” without displaying the absolute return beside it in the stored `verdict` column (the note carries the split, but the label does not). |

## 4. Test evidence

- Full engine suite: **453 passed** in 462.85 s (`python -m pytest tests/ -q`, exit 0).
- Targeted quantitative/risk/F&O subset: **150 passed** in 5.55 s (`test_cost_golden`, `test_trade_decision_fno`, `test_trade_decision_flow`, `test_risk_hardening`).
- `test_quant_leakage.py` covers purged/embargoed walk-forward and strict-mode warnings.

## 5. Classification

| Capability | Status |
|---|---|
| Daily-bar backtest execution | PASS (MOCK) |
| Strategy interface (4 strategies) | PASS |
| Train/test split, walk-forward folds | PASS |
| Costs/slippage in P&L | PASS (golden tests) |
| OOS edge labelling | **FAIL** (BT-01) |
| Multiple symbols / portfolio rebalance | PARTIAL (portfolio module tested; API backtests are single-symbol) |
| Corporate actions / survivorship / liquidity impact | NOT_IMPLEMENTED |
| Intraday / tick / L2 simulation | NOT_IMPLEMENTED |
| Real-data profitability | BLOCKED (no entitled data) |
