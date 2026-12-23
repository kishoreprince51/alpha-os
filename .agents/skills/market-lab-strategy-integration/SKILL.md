# market-lab-strategy-integration

## Description
Evaluate and integrate Market Lab swing strategies (MIT).

## Trigger conditions
- Market Lab strategies are requested for Alpha OS.
- Swing strategy comparison or SMC features are needed.

## Technical workflow
1. Clone/extract only with MIT notice preserved.
2. For each strategy record entries, exits, stop, target, sizing, timeframe, indicators, universe, backtest method.
3. Map to Alpha OS registry with source URL + commit.
4. Run independent backtest on NSE data.

## Repository references
- https://github.com/heysanjeevv/market-lab — NOT CLONED
- `engine/alpha/strategy_registry.py`

## Input / output schema
- Input: Market Lab strategy source.
- Output: registry entries + backtest reports.

## Data integrity rules
- NSE data usage terms must be respected; do not assume redistribution rights.
- Point-in-time data only.

## Financial calculations
Costs, slippage, position sizing, stop/target R multiples.

## Licensing restrictions
MIT: include copyright + permission notice. Check data collector terms.

## Testing procedures
- Independent backtest; walk-forward; duplicate check.

## Expected deliverables
Strategy evaluations + license attribution.

## Evaluation prompts
1. "Evaluate Market Lab swing strategy X."
2. "Record its entry/exit and stop rules."
3. "Backtest it on NSE equities with costs."
