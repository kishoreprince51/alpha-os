# nse-strategy-adaptation

## Description
Adapt an imported strategy to NSE/BSE equity and F&O conventions.

## Trigger conditions
- A strategy from another market must run on Indian instruments.
- Indian session, lot size, costs or symbol mapping must be applied.

## Technical workflow
1. Map symbols via instrument master; confirm lot size and expiry.
2. Apply Asia/Kolkata session calendar (09:15–15:30) and market holidays.
3. Apply Indian cost model: brokerage, exchange charges, STT, GST, SEBI, stamp duty.
4. Re-validate entry/exit, stop, target, expiry handling, lot-size validation.
5. Backtest on point-in-time NSE data; run walk-forward.

## Repository references
- `engine/alpha/strategy_registry.py` (target_market, adaptations)
- `src/lib/market-data/*` (normalization, calendar)
- `STRATEGY_COMPATIBILITY_MATRIX.md`

## Input / output schema
- Input: strategy definition + instrument mapping.
- Output: adapted strategy + NSE backtest report.

## Data integrity rules
- Never assume foreign strategy is compatible.
- No look-ahead, no survivorship bias, correct expiry/lot handling.

## Financial calculations
All Indian statutory charges, slippage, bid-ask spread.

## Licensing restrictions
Preserve attribution; separate adapted version.

## Testing procedures
- Registry adaptation stores original snapshot; independent backtest.

## Expected deliverables
Adapted strategy + compatibility matrix update.

## Evaluation prompts
1. "Adapt this crypto strategy to NSE index futures."
2. "Apply Indian transaction costs to this backtest."
3. "Validate lot size and expiry for this option strategy."
