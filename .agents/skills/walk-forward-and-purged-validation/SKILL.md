# walk-forward-and-purged-validation

## Description
Validate time-series strategies with chronological, purged, embargoed walk-forward and untouched holdout.

## Trigger conditions
- A strategy or model needs out-of-sample validation.
- A backtest needs leakage checks.

## Technical workflow
1. Sort by time; never shuffle.
2. Use expanding or rolling walk-forward with purge/embargo (`validation.purged_walk_forward`).
3. Keep a final untouched holdout.
4. Include costs and multiple regimes.
5. Report fold metrics and dispersion.

## Repository references
- `alpha_strategy_intelligence/validation.py`
- `engine/alpha/learning/models.py` (purged folds)
- `engine/tests/test_quant_leakage.py`
- `alpha_strategy_intelligence/tests/test_intelligence.py`

## Input / output schema
- Input: timestamped dataset + model/strategy.
- Output: fold metrics + out-of-sample verdict.

## Data integrity rules
- No random split for trading signals.
- Purge overlapping label horizons; no tuning on final holdout.

## Financial calculations
Costs included; expectancy/R-multiple metrics.

## Licensing restrictions
Project code.

## Testing procedures
- Purged walk-forward test asserts train before test with embargo.

## Expected deliverables
Walk-forward validation report.

## Evaluation prompts
1. "Create purged walk-forward folds for this dataset."
2. "Is this validation leakage-free?"
3. "Run an expanding-window out-of-sample test."
