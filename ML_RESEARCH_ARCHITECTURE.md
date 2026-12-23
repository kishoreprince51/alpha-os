# ML_RESEARCH_ARCHITECTURE.md

Audit date: 2026-12-18.

## Module

`alpha_strategy_intelligence/` (repo root). Research layer only. Never places orders, never changes risk limits, never promotes a model.

## Components

| File | Responsibility |
|---|---|
| `features.py` | Point-in-time research feature store (technical, market, options, fundamental slots) |
| `validation.py` | Chronological purged walk-forward (expanding/rolling + embargo), holdout |
| `models.py` | Baseline + optional supervised benchmark (LogReg, RF, ExtraTrees, XGBoost; LightGBM/CatBoost optional) |
| `meta_labeling.py` | Volatility-aware triple-barrier meta-labels + meta-model (filter/rank only) |
| `regime.py` | Regime detection (vol_state, KMeans, GMM; HMM optional) and strategy-regime performance |
| `registry.py` | Model-registry entry schema + champion/challenger bridge |

## Existing integration

- `engine/alpha/learning/` (dataset, models, registry, experiments) is the mature learning kernel. The new package extends it with market-bar feature engineering, supervised model benchmark, meta-labeling, and regime detection.
- Champion/challenger promotion rules reuse `alpha.learning.registry`.

## Rules enforced

- Point-in-time features only; future bars never change past feature rows.
- Chronological splits only; purge/embargo supported.
- Insufficient data returns INSUFFICIENT_DATA, never a fabricated number.
- Models cannot alter risk limits, position size, or authorize orders.
- No automatic promotion; human approval required.

## Dependencies present

numpy, pandas, scipy, scikit-learn, xgboost. Missing (optional): lightgbm, catboost, hmmlearn, statsmodels. Optional models report OPTIONAL_DEPENDENCY_MISSING.

## Tests

`alpha_strategy_intelligence/tests/test_intelligence.py` — 10 passed.
