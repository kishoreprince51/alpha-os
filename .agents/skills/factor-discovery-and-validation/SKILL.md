# factor-discovery-and-validation

## Description
Discover and validate factors with chronological validation and multiple-testing controls.

## Trigger conditions
- New alpha factors are proposed.
- Factor decay or correlation analysis is requested.

## Technical workflow
1. Compute candidate factor on point-in-time data.
2. Evaluate predictive power with purged walk-forward.
3. Check multiple-testing controls (false discovery, Deflated Sharpe where available).
4. Measure factor correlation and decay.
5. Report as research evidence only.

## Repository references
- `engine/alpha/factors.py`
- `engine/alpha/quant.py`
- `engine/tests/test_quant_leakage.py`
- `alpha_strategy_intelligence/features.py`

## Input / output schema
- Input: OHLCV + factor definition.
- Output: factor validation report.

## Data integrity rules
- No leakage; purge overlapping horizons.
- QLib work isolated; no live orders.

## Financial calculations
IC, rank IC, factor decay, correlation, regime splits.

## Licensing restrictions
QLib MIT if used; not cloned yet.

## Testing procedures
- Leakage tests; walk-forward runs.

## Expected deliverables
Factor research report.

## Evaluation prompts
1. "Validate this momentum factor out-of-sample."
2. "Check factor decay over 1/5/20 days."
3. "Find correlated factors in the candidate set."
