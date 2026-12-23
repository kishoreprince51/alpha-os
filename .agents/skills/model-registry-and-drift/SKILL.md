# model-registry-and-drift

## Description
Register models with full metadata, manage champion/challenger and detect drift.

## Trigger conditions
- A trained model needs registration.
- Promotion or drift review is requested.

## Technical workflow
1. Build entry with `registry.model_entry` (dataset fingerprint, feature schema, target, periods, hyperparameters, seed, metrics, provenance).
2. Assess challenger with `registry.assess_challenger` (out-of-sample, margin, calibration, stability, tail risk, human approval).
3. Detect drift with `registry.drift` (PSI + metric).
4. Never auto-promote; require human approval + shadow/paper evaluation.

## Repository references
- `alpha_strategy_intelligence/registry.py`
- `engine/alpha/learning/registry.py`
- `ML_MODEL_REGISTRY.md`, `STRATEGY_DRIFT_REPORT.md`

## Input / output schema
- Input: model metrics + reference/recent distributions.
- Output: registry entry + gate verdict + drift status.

## Data integrity rules
- Record dataset, features, labels, parameters, commit, seed.
- Retraining explicit and reproducible.

## Financial calculations
Metric comparison; expected shortfall.

## Licensing restrictions
Project code.

## Testing procedures
- Registry tests; champion/challenger gate cannot auto-promote.

## Expected deliverables
Model registry record + drift report.

## Evaluation prompts
1. "Register this model and check if it can be promoted."
2. "Detect drift between training and recent features."
3. "Roll back to the previous champion."
