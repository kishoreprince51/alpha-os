# Indicator Catalogue — Alpha OS Phase 3

**Engine command:** `indicators` (requires ≥60 bars of OHLCV data)
**Source:** `engine/alpha/indicators.py`
**Last updated:** December 25, 2026

---

## 1. Trend Indicators

| Indicator | Category | Calculation | Required Inputs | Timeframes | Warm-up | Output |
|---|---|---|---|---|---|---|
| EMA (fast/slow) | Trend | Exponential moving average | OHLCV bars, period | 1d, 1w, 1M | period bars | Numeric |
| SMA | Trend | Simple moving average | OHLCV bars, period | 1d, 1w, 1M | period bars | Numeric |
| Trend (EMA 20/50) | Trend | EMA crossover direction | OHLCV bars | 1d, 1w, 1M | 50 bars | String (BULL/BEAR/SIDEWAYS) |
| SuperTrend | Trend | ATR-based trend direction | OHLCV bars, period, multiplier | 1d, 1w, 1M | period bars | {direction, level} |
| ADX (14) | Trend strength | Average Directional Index | OHLCV bars, period | 1d, 1w, 1M | 2×period bars | Numeric |

## 2. Momentum Indicators

| Indicator | Category | Calculation | Required Inputs | Timeframes | Warm-up | Output |
|---|---|---|---|---|---|---|
| RSI (14) | Momentum | Relative Strength Index | OHLCV bars, period | 1d, 1w, 1M | period bars | Numeric (0-100) |
| MACD (12/26/9) | Momentum | Moving Average Convergence Divergence | OHLCV bars, fast, slow, signal | 1d, 1w, 1M | slow+signal bars | {macd, signal, hist} |
| Return % (5d/20d/60d) | Momentum | Percentage price change | OHLCV bars, lookback | 1d, 1w, 1M | lookback bars | Numeric |

## 3. Volatility Indicators

| Indicator | Category | Calculation | Required Inputs | Timeframes | Warm-up | Output |
|---|---|---|---|---|---|---|
| ATR (14) | Volatility | Average True Range | OHLCV bars, period | 1d, 1w, 1M | period bars | Numeric |
| ATR % | Volatility | ATR as % of close | OHLCV bars, period | 1d, 1w, 1M | period bars | Numeric |
| Bollinger Bands (BB) | Volatility | SMA ± std deviations | OHLCV bars, period, std | 1d, 1w, 1M | period bars | {pctb, width_pct, mid, upper, lower} |
| Volatility % | Volatility | Standard deviation of returns | OHLCV bars, lookback | 1d, 1w, 1M | lookback bars | Numeric |

## 4. Volume Indicators

| Indicator | Category | Calculation | Required Inputs | Timeframes | Warm-up | Output |
|---|---|---|---|---|---|---|
| Volume Ratio (20d) | Volume | Current volume / 20-day average | OHLCV bars, lookback | 1d, 1w, 1M | lookback bars | Numeric |
| Volume anomaly | Volume | Volume vs historical distribution | OHLCV bars | 1d, 1w, 1M | 20 bars | Boolean flag |

## 5. Price Action Indicators

| Indicator | Category | Calculation | Required Inputs | Timeframes | Warm-up | Output |
|---|---|---|---|---|---|---|
| Close | Price | Last close price | OHLCV bars | 1d, 1w, 1M | 1 bar | Numeric |
| Highest (N) | Price | Highest high over N bars | OHLCV bars, period | 1d, 1w, 1M | period bars | Numeric |
| Lowest (N) | Price | Lowest low over N bars | OHLCV bars, period | 1d, 1w, 1M | period bars | Numeric |
| Dist from High % | Price | (close - high) / high × 100 | OHLCV bars, period | 1d, 1w, 1M | period bars | Numeric |
| Dist from Low % | Price | (close - low) / low × 100 | OHLCV bars, period | 1d, 1w, 1M | period bars | Numeric |
| Pattern detection | Price Action | Candlestick pattern recognition | OHLCV bars | 1d, 1w, 1M | 5 bars | String |

## 6. Relative Strength

| Indicator | Category | Calculation | Required Inputs | Timeframes | Warm-up | Output |
|---|---|---|---|---|---|---|
| RS vs NIFTY | Relative Strength | Stock return - Index return | Stock OHLCV + Index OHLCV | 1d, 1w, 1M | 20 bars | Numeric |
| RS vs Sector | Relative Strength | Stock return - Sector return | Stock OHLCV + Sector OHLCV | 1d, 1w, 1M | 20 bars | Numeric |

## 7. Scanner-Specific Indicators

| Indicator | Category | Calculation | Required Inputs | Timeframes | Warm-up | Output |
|---|---|---|---|---|---|---|
| Composite Score | Scanner | Weighted combination of 7 sub-scores | OHLCV bars (260) | 1d | 260 bars | Numeric (0-100) |
| Breakout flag | Scanner | Close > 20-day high | OHLCV bars | 1d | 20 bars | Boolean |
| Breakdown flag | Scanner | Close < 20-day low | OHLCV bars | 1d | 20 bars | Boolean |

## 8. Scanner Condition Types

The scanner supports these condition types (defined in `src/components/alpha/scanner.tsx`):

| Type | Description | Operators | Value Types |
|---|---|---|---|
| INDICATOR | Compare indicator value to threshold or another indicator | >, >=, <, <=, ==, !=, CROSS_ABOVE, CROSS_BELOW | Number or indicator |
| PRICE | Compare price field (open/high/low/close) to threshold | Same as above | Number or indicator |
| VOLUME | Compare volume ratio to threshold | Same as above | Number |
| RELATIVE_STRENGTH | Compare RS vs NIFTY to threshold | Same as above | Number |
| TIMEFRAME | Evaluate a condition on a higher timeframe (weekly/monthly) | N/A (wraps a condition) | N/A |

## 9. Operator Definitions

| Operator | Description |
|---|---|
| >, >=, <, <=, ==, != | Standard comparison |
| CROSS_ABOVE | Left indicator crossed above right indicator at last bar |
| CROSS_BELOW | Left indicator crossed below right indicator at last bar |

## 10. Test Coverage

| Component | Test File | Tests |
|---|---|---|
| Indicators engine | engine/tests/test_indicators.py | Verified |
| Scanner rules | engine/tests/test_scanner_rules.py | Verified |
| Scanner runner | engine/tests/test_scanner.py | Verified |
| F&O Greeks | engine/tests/test_fno.py | Verified |
| Backtesting | engine/tests/test_backtest.py | Verified |
| Market intelligence | engine/tests/test_market_intel.py | Verified |
| Regime | engine/tests/test_regime.py | Verified |

**Total engine tests:** 616 passed (December 25, 2026)

---

## 11. QuantDinger Indicator Attribution

Indicators are adapted from the QuantDinger open-source project. Upstream licence and attribution requirements are respected. See `docs/compliance/` for licence details.

**Note:** Not all QuantDinger indicators are integrated. Only compatible indicators that work with the Alpha OS daily-bar data pipeline are included. Each indicator has been inventoried, implemented, and tested. No claim of full QuantDinger parity is made.