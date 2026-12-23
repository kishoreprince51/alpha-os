# ML_RESEARCH_DESIGN.md

Audit date: 2026-12-18.

## Separation of processes

**A. Knowledge ingestion** — read approved repositories, extract strategy/indicator metadata, parameters and rules into searchable records (`quantdinger_adapter`, `strategy_registry`, `alpha_indicator_intelligence`, Sync Center). Reading source code is NOT learning performance.

**B. Performance learning** — point-in-time features, historical signals, cost-adjusted labels, chronological out-of-sample models (`alpha_strategy_intelligence` + `engine/alpha/learning`).

## Implemented modules

- `alpha_strategy_intelligence/features.py` — point-in-time technical/market/options/fundamental features.
- `validation.py` — chronological purged walk-forward with embargo.
- `models.py` — baselines: Logistic Regression, Random Forest, Extra Trees, XGBoost; LightGBM/CatBoost optional (reported missing if absent); rule baseline floor.
- `meta_labeling.py` — volatility-aware triple-barrier labels; filter/rank-only meta-model.
- `regime.py` — vol-state/KMeans/GMM regimes; HMM optional; minimum-sample discipline.
- `registry.py` — model registry entry + champion/challenger bridge (human approval required).
- `engine/alpha/learning/` — existing learning kernel (dataset leakage protection, purged folds, experiments, drift, rollback).

## Rules enforced

- Point-in-time only; future bars never change past feature rows.
- No random splits for time series.
- Costs included in labels.
- ML may rank/filter signals; it can never change risk limits or authorize orders.
- No automatic model promotion.

## Not done

- No model trained on real Indian market data in this cycle.
- QLib not cloned/integrated; heavy DL/RL not enabled.
- Wiring QuantDinger strategy metadata into feature/label pipelines is a next step.
