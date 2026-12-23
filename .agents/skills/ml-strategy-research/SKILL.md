# ml-strategy-research

## Description
Run supervised ML research for strategy ranking, direction classification and meta-labeling using `alpha_strategy_intelligence`.

## Trigger conditions
- A strategy or signal needs ML evaluation.
- Baseline model benchmark or probability ranking is requested.

## Technical workflow
1. Build point-in-time features with `features.dataset_from_bars`.
2. Build labels (forward outcome or meta-labels).
3. Validate with `validation.purged_walk_forward` (no random split).
4. Benchmark baselines with `models.benchmark` (logreg first, then RF/ExtraTrees/XGBoost; optional LightGBM/CatBoost).
5. Record model entry via `registry.model_entry`; never auto-promote.

## Repository references
- `alpha_strategy_intelligence/`
- `engine/alpha/learning/`

## Input / output schema
- Input: OHLCV bars + context + label/signal.
- Output: model metrics JSON + registry entry.

## Data integrity rules
- Point-in-time only; no forward-fill; leakage keys forbidden.
- Final holdout untouched.

## Financial calculations
Costs subtracted in labels; model cannot compute money or place orders.

## Licensing restrictions
Only project code + MIT/Apache deps.

## Testing procedures
- `python -m pytest alpha_strategy_intelligence/tests -q`

## Expected deliverables
Model benchmark report + registry entries.

## Evaluation prompts
1. "Train baseline models to rank these signals."
2. "Compare logistic regression and random forest out-of-sample."
3. "Register the model with its dataset fingerprint."
