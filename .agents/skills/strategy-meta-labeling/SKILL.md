# strategy-meta-labeling

## Description
Evaluate rule-based strategy signals with volatility-aware triple-barrier labels and a meta-model that filters/ranks signals.

## Trigger conditions
- Rule-based signals need a success-probability model.
- Signal filtering or ranking is requested.

## Technical workflow
1. Collect historical signals (ts, side).
2. Build labels with `meta_labeling.build_meta_dataset` (volatility-aware upper/lower barriers, fixed horizon, costs).
3. Train meta-model via `train_meta_model` (logreg/RF) with purged walk-forward.
4. Use output only to filter or rank signals.

## Repository references
- `alpha_strategy_intelligence/meta_labeling.py`
- `engine/alpha/learning/`

## Input / output schema
- Input: signals + OHLCV bars.
- Output: labelled dataset + model metrics.

## Data integrity rules
- Volatility computed from past bars only.
- Labels timestamped; costs subtracted.

## Financial calculations
Barrier widths = vol_mult × point-in-time per-bar volatility × price; success_r × risk target.

## Licensing restrictions
Project code only.

## Testing procedures
- `alpha_strategy_intelligence/tests` meta-labeling tests.

## Expected deliverables
Meta-label dataset + meta-model evaluation.

## Evaluation prompts
1. "Label these historical signals with triple barriers."
2. "Estimate P(success) for new signals."
3. "Filter signals with meta-model probability below 0.55."
