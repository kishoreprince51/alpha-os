# strategy-evolution

## Description
Create and validate strategy variants without overwriting the original or overfitting.

## Trigger conditions
- A strategy variant (parameter, entry, exit, indicator change) is proposed.
- Strategy optimization or evolution is requested.

## Technical workflow
1. Reuse existing optimization first (QuantDinger Factor Lab/Evolution if available; native single-variable experiments).
2. Create variant with `StrategyRegistry.adapt(parent_id, changes, hypothesis)`.
3. Run experiment + walk-forward + robustness.
4. Compare on fitness (net profit, drawdown, Sharpe, Sortino, profit factor, expectancy, turnover, cost sensitivity, regime robustness, correlation).
5. A better in-sample score never approves.

## Repository references
- `engine/alpha/strategy_registry.py`
- `engine/alpha/learning/experiments.py`
- `engine/alpha/robustness.py`
- `STRATEGY_EVOLUTION_GUIDE.md`

## Input / output schema
- Input: parent strategy + single change + hypothesis.
- Output: new variant ID + validation report.

## Data integrity rules
- Original source immutable; every experiment reproducible.
- Multiple-testing controls.

## Financial calculations
Net after costs; walk-forward; bootstrap CI.

## Licensing restrictions
Preserve attribution on variants.

## Testing procedures
- Registry adaptation test; experiments verdict rules.

## Expected deliverables
Variant record + experiment report.

## Evaluation prompts
1. "Try a wider ATR stop as a new variant."
2. "Compare this variant to its parent out-of-sample."
3. "Run a cost-sensitivity check on the variant."
