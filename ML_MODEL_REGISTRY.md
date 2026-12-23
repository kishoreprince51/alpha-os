# ML_MODEL_REGISTRY.md

Audit date: 2026-12-18.

## Registry fields (implemented in `alpha_strategy_intelligence/registry.py`)

Model ID, model family, training dataset fingerprint, feature schema, target definition, training period, validation period, hyperparameters, model file/version, random seed, metrics, training commit, data provenance, approval status.

## Governance

- New model starts as EXPERIMENTAL.
- Champion/challenger gate reuses `engine/alpha/learning/registry.py` (`evaluate_challenger`): out-of-sample evidence, margin over champion, calibration tolerance, fold stability, min sample, tail risk, human approval.
- Drift detection reuses `alpha.learning.registry.drift` (PSI + metric drift → STABLE/WATCH/DRIFT).
- Rollback targets the most recent prior champion; never invents one.

## Existing models in the learning kernel

OUTCOME, REGIME, SETUP_QUALITY, STOP_LOSS, EXIT, SIZING (see `engine/alpha/learning/models.py`).

## Status

Registry schema + gate bridge: IMPLEMENTED, TESTED. No model promoted this cycle.
