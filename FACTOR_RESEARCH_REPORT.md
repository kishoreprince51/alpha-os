# FACTOR_RESEARCH_REPORT.md

Audit date: 2026-12-18.

## Existing factor/research capability

- `engine/alpha/factors.py` — factor computation; `engine/tests/test_factors.py`.
- `engine/alpha/quant.py` — feature/label construction + walk-forward with leakage purge; `engine/tests/test_quant_leakage.py`.
- ML pipeline: `engine/alpha/learning/train_artifact.py`, `scripts/ml_train.py`.

## New capability

`alpha_strategy_intelligence/features.py` provides a unified point-in-time research feature store (technical + market/options/fundamental columns) and `validation.py` provides purged walk-forward.

## QLib

- Repo not cloned. Factor discovery/alpha research reuse from QLib: NOT INTEGRATED.
- Plan: isolate heavy workloads; connect output to Strategy Intelligence as research only; no live orders from models.

## Restrictions

- Factor discovery must use chronological validation and multiple-testing controls.
- No factor or model can change risk limits or place orders.
- Financial arithmetic remains deterministic; LLMs do not compute factors.

## Status

Native factors + feature store: IMPLEMENTED. QLib integration: NOT STARTED (repo not cloned).
