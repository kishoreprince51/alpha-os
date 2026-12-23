# market-regime-detection

## Description
Classify market regimes and compare strategy-family performance per regime with minimum sample discipline.

## Trigger conditions
- Regime classification is requested.
- Strategy performance by regime needs measurement.

## Technical workflow
1. Detect regimes: `regime.detect(bars, method=vol_state|kmeans|gmm|hmm)`.
2. Require `min_rows` before conclusions.
3. Map trades to regimes with `strategy_regime_performance` (min_sample gate).
4. Publish only cells with enough samples.

## Repository references
- `alpha_strategy_intelligence/regime.py`
- `engine/alpha/regime.py`
- `MARKET_REGIME_REPORT.md`

## Input / output schema
- Input: OHLCV bars + trades.
- Output: regime series + performance table with published flags.

## Data integrity rules
- No conclusion below min sample.
- Point-in-time labels.

## Financial calculations
Regime features: 20-bar return, rolling volatility.

## Licensing restrictions
Project code; optional hmmlearn dependency.

## Testing procedures
- `alpha_strategy_intelligence/tests` regime tests.

## Expected deliverables
Regime report + performance table.

## Evaluation prompts
1. "Classify regimes for NIFTY daily bars."
2. "How does trend following perform in high volatility?"
3. "Show regime share over the last two years."
