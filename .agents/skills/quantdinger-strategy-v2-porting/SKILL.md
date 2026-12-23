# quantdinger-strategy-v2-porting

## Description
Port an adapted strategy to QuantDinger Strategy API V2 format and verify compatibility.

## Trigger conditions
- An imported strategy is normalized and ready to compile.
- Strategy API V2 compatibility must be verified.

## Technical workflow
1. Map strategy parameters, entry/exit rules, indicators to API V2 contract.
2. Ensure no hardcoded Indian exchange assumptions; adapter stays separate.
3. Compile; run independent backtest with Indian cost model.
4. Verify equivalent signal output against source.

## Repository references
- QuantDinger repo (https://github.com/OpenByteInc/QuantDinger) — NOT CLONED
- `engine/alpha/strategy_registry.py`
- `STRATEGY_COMPATIBILITY_MATRIX.md`

## Input / output schema
- Input: normalized strategy JSON.
- Output: API V2 strategy definition + compiled status + backtest evidence.

## Data integrity rules
- No look-ahead; use point-in-time bars.
- Preserve original source snapshot separately.

## Financial calculations
Brokerage, exchange charges, STT, GST, SEBI, stamp duty, slippage, spread.

## Licensing restrictions
Apache-2.0 notice if QuantDinger code used; check per-strategy license.

## Testing procedures
- Registry COMPILED → BACKTESTED requires backtest evidence.

## Expected deliverables
Compiled strategy + compatibility verdict.

## Evaluation prompts
1. "Compile this adapted strategy for Strategy API V2."
2. "Check this strategy for NSE exchange assumptions."
3. "Confirm the compiled strategy reproduces source signals."
