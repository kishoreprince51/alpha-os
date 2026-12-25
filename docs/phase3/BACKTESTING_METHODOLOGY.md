# Backtesting Methodology — Alpha OS Phase 3

**Component:** `src/components/alpha/backtest-lab.tsx`
**API:** `/api/backtest`
**Engine:** `backtest.run`, `backtest.portfolio`
**Last updated:** December 25, 2026

---

## 1. Strategy Templates

| Strategy | Key | Logic | Parameters |
|---|---|---|---|
| SMA Crossover | SMA_CROSS | Buy when fast SMA crosses above slow SMA, sell on cross below | fast_period, slow_period |
| RSI Reversion | RSI_REVERSION | Buy when RSI < oversold threshold, sell when RSI > overbought | period, oversold, overbought |
| 20-Day Breakout | BREAKOUT_20 | Buy when close > 20-day high, sell when close < 20-day low | lookback_period |
| Supertrend | SUPERTREND | Buy when Supertrend turns bullish, sell when bearish | period, multiplier |

---

## 2. Historical Data

### 2.1 Data Sources

| Source | Label | Description |
|---|---|---|
| MOCK | SIMULATED | Deterministic mock daily bars |
| UNOFFICIAL | UNOFFICIAL | Yahoo Finance (unofficial) |
| HISTORICAL | HISTORICAL | Stored EOD history |

### 2.2 Data Requirements

- Minimum 80 daily bars for a valid backtest
- Bars are OHLCV (open, high, low, close, volume)
- Timestamps in UTC, displayed in IST
- Malformed bars are dropped and counted in `bars_dropped_malformed`

### 2.3 Data Provenance

Every backtest run records:
- `dataSource` — Source label (MOCK/UNOFFICIAL/HISTORICAL)
- `bars_used` — Number of bars used
- `bars_dropped_malformed` — Number of bars dropped
- `from_ts` / `to_ts` — Date range

---

## 3. Backtesting Engine

### 3.1 Execution Model

- **Timeframe:** Daily bars only
- **Entry:** At close of signal bar (next bar open not modeled)
- **Exit:** At close of signal bar
- **Position:** Single position (no pyramiding)
- **Capital:** Configurable starting capital (default ₹1,00,000)

### 3.2 Position Sizing

- Fixed capital allocation per trade
- No fractional shares (whole units)
- Position size = floor(capital / close_price)

### 3.3 Transaction Costs

Date-aware statutory charges (Indian market):

| Charge | Rate | Description |
|---|---|---|
| Brokerage | ₹20 per order or 0.03% (whichever lower) | Brokerage fee |
| STT | 0.1% on sell (delivery) | Securities Transaction Tax |
| Exchange charges | 0.00345% | NSE/BSE transaction charges |
| GST | 18% on (brokerage + exchange) | Goods and Services Tax |
| Stamp duty | 0.015% on buy | Stamp duty |
| SEBI charges | 0.0001% | SEBI turnover fee |

### 3.4 Slippage

- **Model:** Spread-based (bid-ask spread)
- **Buy:** Executed at ask (higher price)
- **Sell:** Executed at bid (lower price)
- **Total:** Sum of slippage across all trades

### 3.5 Trading Sessions

- Market hours: 09:15–15:30 IST
- No intraday modeling (daily bars only)
- Market holidays: Not explicitly handled (bars simply absent)

---

## 4. Bias Prevention

### 4.1 Look-Ahead Bias

- **Prevention:** Signals generated at bar close, executed at same bar close
- **No future data:** Indicators use only bars up to and including current bar
- **Weekly/monthly resampling:** Uses completed bars only

### 4.2 Survivorship Bias

- **Limitation:** Universe is current instrument master (no delisted stocks)
- **Mitigation:** Documented as limitation; historical universe not available

### 4.3 Data Leakage

- **Prevention:** Train/test split is chronological (not random)
- **Walk-forward:** Out-of-sample folds are sequential, not overlapping
- **No parameter tuning on test set:** Parameters are fixed before backtest

### 4.4 Execution Assumptions

- **No partial fills:** Full position entered/exited
- **No market impact:** Orders don't affect prices
- **No slippage beyond spread:** No additional slippage model
- **No corporate actions:** Dividends/splits not adjusted

---

## 5. Performance Metrics

### 5.1 Return Metrics

| Metric | Formula | Description |
|---|---|---|
| Total return | (final - initial) / initial × 100 | Overall return |
| Net P&L | Sum of all trade P&L - charges | Net profit/loss |
| CAGR | (final/initial)^(1/years) - 1 | Compound annual growth rate |
| Buy & hold | (last_close / first_close) - 1 | Benchmark comparison |

### 5.2 Risk Metrics

| Metric | Formula | Description |
|---|---|---|
| Max drawdown | Max peak-to-trough decline | Worst case loss |
| Sharpe ratio | (mean return - rf) / std return × √252 | Risk-adjusted return |
| Sortino ratio | (mean return - rf) / downside std × √252 | Downside risk-adjusted return |
| Recovery factor | Net profit / max drawdown | Recovery capability |
| Exposure % | % of time in market | Market exposure |

### 5.3 Trade Metrics

| Metric | Formula | Description |
|---|---|---|
| Number of trades | Count of completed trades | Trade frequency |
| Win rate | Winning trades / total trades × 100 | Accuracy |
| Profit factor | Gross profit / gross loss | Profitability ratio |
| Average win | Mean profit of winning trades | Win size |
| Average loss | Mean loss of losing trades | Loss size |
| Risk/reward | Avg win / avg loss | Risk/reward ratio |
| Expectancy | (win_rate × avg_win) - (loss_rate × avg_loss) | Expected value per trade |
| Average holding period | Mean bars held per trade | Holding duration |
| Turnover | Total trade value / capital | Portfolio turnover |

### 5.4 Walk-Forward Folds

- **Method:** Chronological split into N folds (default 3)
- **Train:** First 70% of data
- **Test:** Last 30% of data
- **Folds:** Test set split into N sequential folds
- **Metrics per fold:** Trades, net return, win rate, max drawdown

---

## 6. Validation & Verdict System

### 6.1 Classification

| Verdict | Criteria |
|---|---|
| RESEARCH_CANDIDATE | OOS return > 0, win rate > 40%, profit factor > 1.2, max DD < 20% |
| REJECTED | OOS return < 0 or win rate < 30% or profit factor < 1.0 |
| INCONCLUSIVE | Does not meet either criteria |

### 6.2 Verdict Reasons

Each verdict includes explanatory reasons:
- "OOS net return positive (+X%)"
- "Win rate below threshold (X% < 40%)"
- "Profit factor insufficient (X < 1.2)"
- "Max drawdown excessive (X% > 20%)"
- "Underperformed buy & hold (X% vs Y%)"

### 6.3 Limitations of Verdict

- Based on historical data only
- No guarantee of future performance
- Small sample sizes may produce unreliable verdicts
- Market regime changes not accounted for

---

## 7. Strategy Promotion Lifecycle

```
RESEARCH → BACKTEST → VALIDATION → OOS TEST → PAPER TRADING → RISK APPROVAL → AUTHORIZATION
```

| Stage | Entry Criteria | Exit Criteria | Evidence |
|---|---|---|---|
| RESEARCH | Hypothesis documented | Backtest requested | Research note |
| BACKTEST | Backtest run completed | Verdict assigned | Backtest run record |
| VALIDATION | Verdict = RESEARCH_CANDIDATE | Independent review | Validation report |
| OOS TEST | Walk-forward folds pass | Statistical significance | Fold metrics |
| PAPER TRADING | Paper qualification approved | 30-day paper track record | Paper trade log |
| RISK APPROVAL | Risk gateway review | Owner sign-off | Risk assessment |
| AUTHORIZATION | Owner approval | Live trading enabled (manual) | Authorization record |

**No automatic promotion.** Each stage requires explicit human approval.

---

## 8. API Contracts

### 8.1 GET /api/backtest

**Response:**
```json
{
  "strategies": ["SMA_CROSS", "RSI_REVERSION", "BREAKOUT_20", "SUPERTREND"],
  "runs": [...],
  "disclaimer": "..."
}
```

### 8.2 POST /api/backtest

**Request:**
```json
{
  "symbol": "RELIANCE",
  "strategy": "SMA_CROSS",
  "days": 500,
  "capital": 100000,
  "trainSplitPct": 70,
  "folds": 3
}
```

**Response:**
```json
{
  "run": { "id": "...", "symbol": "RELIANCE", "strategy": "SMA_CROSS", "dataSource": "MOCK", "bars_used": 485, ... },
  "result": {
    "train": { "net_return_pct": 12.5, "n_trades": 15, ... },
    "test": { "net_return_pct": 8.2, "n_trades": 6, "win_rate_pct": 66.7, "sharpe": 1.2, "sortino": 1.5, "max_drawdown_pct": 5.3, ... },
    "buy_hold_test_pct": 10.1,
    "charges_total": 1250.00,
    "slippage_total": 380.00,
    "folds": [...],
    "note": "..."
  },
  "classification": {
    "primary": "RESEARCH_CANDIDATE",
    "summary": "...",
    "reasons": [...]
  }
}
```

---

## 9. Known Limitations

1. Daily bars only (no intraday backtesting)
2. No corporate action adjustment (dividends, splits)
3. No market impact modeling
4. No partial fills
5. Survivorship bias (current universe only)
6. No multi-asset portfolio backtesting
7. Static transaction cost model (not broker-specific)
8. No Monte Carlo simulation (planned)
9. No parameter sensitivity analysis UI (planned)
10. No benchmark comparison beyond buy & hold