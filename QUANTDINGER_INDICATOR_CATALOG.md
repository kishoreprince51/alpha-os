# QUANTDINGER_INDICATOR_CATALOG.md

Audit date: 2026-12-18.

## Source

https://quantdinger.com/indicators/index.html — reported 444 Python indicators. **Not fetched** in this environment. The count is dynamic and not stored as a permanent total.

## Implemented indicator catalog (`alpha_indicator_intelligence/catalog.py`)

Built-in native indicators (each with metadata: id, name, source, license, category, description, params, outputs, warmup, timeframes, dependencies, validation status):

| ID | Name | Category | Params | Outputs | Warmup |
|---|---|---|---|---|---|
| SMA | Simple Moving Average | TREND | window=20 | value | 20 |
| EMA | Exponential Moving Average | TREND | window=20 | value | 20 |
| RSI | Relative Strength Index | MOMENTUM | window=14 | value | 14 |
| ATR | Average True Range | VOLATILITY | window=14 | value | 14 |
| BBANDS | Bollinger Bands | VOLATILITY | window=20, k=2 | upper, mid, lower | 20 |
| MACD | MACD | MOMENTUM | fast=12, slow=26, signal=9 | macd, signal, hist | 26 |
| STOCH | Stochastic Oscillator | MOMENTUM | k=14, d=3 | k, d | 14 |
| OBV | On-Balance Volume | VOLUME | — | value | 1 |

## Registering imported indicators

Use `IndicatorCatalog.register(id, {name, category, params, outputs, warmup, compute, source, license, ...})` only after the license gate passes. Keep original source separate from adapted implementation. Indicator validation is separate from strategy approval.

## Validation

See `INDICATOR_VALIDATION_REPORT.md`. All 8 built-ins pass the 8-case battery.

## Honest status

QuantDinger indicator catalog inventory: NOT FETCHED. Native catalog + validation harness: IMPLEMENTED, TESTED.
