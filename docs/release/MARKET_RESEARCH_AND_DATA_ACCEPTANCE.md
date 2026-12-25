# Alpha OS — Market Research and Data Acceptance

**Date:** 2026-12-25  
**Commit:** e003c21

## 1. Data Providers

| Provider | Mode | Status | Notes |
|---|---|---|---|
| MOCK | SIMULATED | UP | Synthetic data for paper trading |
| YAHOO | UNOFFICIAL | UP | Free tier, unofficial API |
| KITE | LIVE | DISABLED | Requires broker credentials |
| ANGEL | LIVE | DISABLED | Requires broker credentials |
| UPSTOX | LIVE | DISABLED | Requires broker credentials |

## 2. Data Classification

All market data uses truthful labels: LIVE_AUTHORIZED, DELAYED, HISTORICAL, SIMULATED, UNKNOWN. Synthetic data labeled SIMULATED. Missing data returns INSUFFICIENT_DATA (not zero).

## 3. Scanner

- Universe selection, filters, technical indicators, composite scoring
- Engine commands: scan, scan.presets, scan.rules
- Backend tests: included in 616 engine tests

## 4. F&O Intelligence

- Option chain processing, PCR, OI analysis, Greeks, IV, expiry handling
- Multi-leg payoff, breakeven, max profit/loss
- Engine commands: fno.chain_metrics, fno.greeks, fno.payoff, fno.strategy, fno.iv_stats, etc.
- Synthetic option chains labeled SIMULATED

## 5. Backtesting

- Strategy configuration, historical test execution, transaction costs
- Position sizing, drawdown, win rate, profit factor, trade list, equity curve
- Reproducibility verified (same input → same output)
- Engine commands: backtest.run, backtest.portfolio, quant.walk_forward
- 616 engine tests include backtest validation

## 6. Market Intelligence

- Regime classification, market context, VIX handling
- Source and timestamp metadata retained
- Stale data detection via freshness checks

## 7. Data Provenance

- Every market data record includes source name, timestamp, timezone, classification
- No hidden fallback to unlicensed sources
- External source failure is visible (not silently substituted)

## 8. Test Evidence

- Engine tests: 616 passed (includes scanner, F&O, backtest, indicators)
- Market data tests: test_market_data.mjs, test_market_data_e2e.mjs available
- Data labels verified in source code and documentation