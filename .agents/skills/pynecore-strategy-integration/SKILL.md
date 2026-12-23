# pynecore-strategy-integration

## Description
Evaluate PyneCore strategies in an isolated runtime and test equivalence with Alpha OS.

## Trigger conditions
- PyneCore strategies/indicators are requested.
- Pine-to-Python portability is assessed.

## Technical workflow
1. Set up isolated PyneCore environment (no production impact).
2. Feed Alpha OS normalized OHLCV data.
3. Produce trades/signals; compare against Alpha OS/Strategy API V2 port.
4. Require equivalent backtests in both environments before approval.

## Repository references
- https://github.com/theonetrade/pynecore-strategies — NOT CLONED
- https://github.com/theonetrade/pynecore-skills — NOT CLONED

## Input / output schema
- Input: normalized OHLCV + Pine strategy.
- Output: signals/trades + equivalence report.

## Data integrity rules
- Do not assume compiled Pine-to-Python equals NSE-ready strategy.
- Check each original Pine script rights.

## Financial calculations
Cost model, slippage, sizing; broker emulator is research only.

## Licensing restrictions
Parent MIT does not override per-script rights.

## Testing procedures
- Equivalent backtest in both environments; registry status gate.

## Expected deliverables
Isolated runtime report + equivalence report.

## Evaluation prompts
1. "Run this PyneCore strategy on Alpha OS OHLCV."
2. "Compare PyneCore vs QuantDinger V2 backtest results."
3. "Check whether this Pine script can be redistributed."
