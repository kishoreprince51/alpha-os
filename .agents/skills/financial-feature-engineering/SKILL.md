# financial-feature-engineering

## Description
Build point-in-time financial features (technical, market, options, fundamental) with no look-ahead.

## Trigger conditions
- New features are needed for research or models.
- A feature store must be extended.

## Technical workflow
1. Add feature to explicit allowlist in `features.py`.
2. Compute from trailing windows only.
3. Attach context features only when known at the timestamp.
4. Add a no-lookahead test (change future bar -> past rows unchanged).

## Repository references
- `alpha_strategy_intelligence/features.py`
- `ML_FEATURE_CATALOG.md`
- `engine/alpha/indicators.py`

## Input / output schema
- Input: OHLCV bars + optional point-in-time context.
- Output: feature DataFrame + feature list.

## Data integrity rules
- No forward-fill across timestamps.
- Point-in-time fundamentals only.

## Financial calculations
SMA, EMA, RSI, MACD, ADX, ATR, Bollinger, Stochastic, VWAP, OBV, momentum, ROC, volatility, returns.

## Licensing restrictions
Project code; MIT/Apache libraries only.

## Testing procedures
- Existing no-lookahead test must pass.

## Expected deliverables
Updated feature catalog + passing tests.

## Evaluation prompts
1. "Add a 5-day volume profile feature."
2. "Prove these features do not use future data."
3. "Add an IV rank feature from point-in-time data."
