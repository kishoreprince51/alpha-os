# TRADE LEARNING FINAL QA

**Date:** 2026-12-06

## ML pipeline
- `engine/alpha/learning/train_artifact.py` + `scripts/ml_train.py` — real
  training executed: dataset fingerprint, purged chronological split, artifact
  saved, registry record, champion approved, challenger rejected, rollback
  verified (see `ML_TRAINING_REMEDIATION.md`).
- `reports/LEARNING_MODEL_REGISTRY.md`, `reports/TRADE_LEARNING_ARCHITECTURE.md`,
  `reports/LEARNING_PIPELINE_QA.md` document the design.

## Results
| Check | Result |
|---|---|
| Dataset fingerprint (SHA-256) | PASS (d5e0f174…) |
| Purged split (no leakage) | PASS (purge 5, embargo 2) |
| Artifact written + reloaded | PASS |
| Champion promotion (gated) | PASS (alpha-gbm-5d, OOS acc 0.5353) |
| Challenger comparison | PASS (rejected, delta -0.0332) |
| Rollback | PASS |
| Drift monitor | NOT TESTED (no model in PAPER_ACTIVE) |
| Real-data training | BLOCKED (no bars in shipped DB; mock dataset available) |

## Honest limitations
- Metrics are on SYNTHETIC data and are below the majority-class baseline
  (0.5353 vs 0.5625). Reported, not hidden.
- No demonstrated trading alpha.
- Drift monitoring untested because no model reached PAPER_ACTIVE.
- Feature store recomputed per run (no cached offline store).

## Evidence
- `artifacts/models/registry.json`, `artifacts/models/last_training.json`.
- `reports/evidence/` (supporting logs).
