# MARKET_REGIME_REPORT.md

Audit date: 2026-12-18.

## Methods implemented (`alpha_strategy_intelligence/regime.py`)

- `vol_state` (always available): labels BULL_TREND, BEAR_TREND, RANGE_BOUND, HIGH_VOLATILITY from 20-bar return and volatility.
- `kmeans`: K-Means on [ret_20, vol_20].
- `gmm`: Gaussian Mixture on same.
- `hmm`: optional; reports OPTIONAL_DEPENDENCY_MISSING when hmmlearn is absent.

Existing deterministic regime classifier also lives in `engine/alpha/regime.py` (BULL_TRENDING, BEAR_TRENDING, RANGE, HIGH_VOLATILITY, CRISIS etc.).

## Minimum sample discipline

- `detect` returns INSUFFICIENT_DATA below `min_rows` (default 60).
- `strategy_regime_performance` marks a cell `published=false` below `min_sample` (default 20).

## Tests

All regime methods tested on synthetic OHLCV (10/10 suite). HMM path allowed to report missing dependency. No real-market conclusion published this cycle.

## Status

Detection: IMPLEMENTED, TESTED. Real-market regime study of external strategies: not run (no strategies/data imported).
