# ML_TRAINING_PIPELINE.md

Audit date: 2026-12-18.

## Pipeline stages

1. **Data** — point-in-time OHLCV bars; context features only when known at timestamp.
2. **Features** — `alpha_strategy_intelligence.features.dataset_from_bars`.
3. **Labels** — forward outcome (classification/regression), or triple-barrier meta-labels from signals (`meta_labeling.build_meta_dataset`, costs subtracted).
4. **Split** — chronological purged walk-forward with embargo (`validation.purged_walk_forward`), final holdout untouched.
5. **Models** — baselines first: logistic regression, ridge, random forest, extra trees, xgboost. Optional: lightgbm, catboost (reported missing if absent).
6. **Evaluation** — AUC, accuracy, Brier, fold dispersion; rule baseline floor.
7. **Registry** — `registry.model_entry` records dataset fingerprint, feature schema, target, periods, hyperparameters, seed, metrics, provenance, approval status = EXPERIMENTAL.
8. **Governance** — champion/challenger via existing `alpha.learning.registry`; human approval required; no auto-promotion.

## Commands

```
cd engine && python -m pytest tests/test_strategy_registry.py -q
python -m pytest alpha_strategy_intelligence/tests -q   # from repo root
```

## Reproducibility

Fixed seed (default 42), deterministic chronological folds, dataset fingerprint. Heavy models are optional; deep learning/RL is not required for normal operation.

## Restricted

- No random train/test split for time series.
- No tuning against final holdout.
- Meta-model may filter/rank only; cannot change risk limits or order authority.
- No RL/live policy in production.

## Status

Implemented and tested on synthetic data. Real-dataset training: not run this cycle (no new market dataset supplied).
