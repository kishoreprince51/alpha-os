# strategy-diversification

## Description
Measure strategy correlation and near-duplicates to diversify the strategy book.

## Trigger conditions
- New strategies are added to the registry.
- Portfolio of strategies needs correlation analysis.

## Technical workflow
1. Run `StrategyRegistry.find_duplicates(threshold)` for exact/near duplicates.
2. Compute signal/return correlation between strategies.
3. Prefer strategy family and regime diversification.
4. Flag highly correlated pairs.

## Repository references
- `engine/alpha/strategy_registry.py`
- `engine/alpha/portfolio.py`

## Input / output schema
- Input: registry entries + strategy return series.
- Output: duplicate report + correlation matrix.

## Data integrity rules
- Compare on aligned dates only.
- Do not conclude from tiny samples.

## Financial calculations
Pearson/Spearman correlation, Jaccard rule similarity.

## Licensing restrictions
Project code.

## Testing procedures
- Duplicate detection tests (exact + near).

## Expected deliverables
Diversification report.

## Evaluation prompts
1. "Find near-duplicate strategies in the registry."
2. "Which strategies are highly correlated?"
3. "Suggest a diversified subset by family."
