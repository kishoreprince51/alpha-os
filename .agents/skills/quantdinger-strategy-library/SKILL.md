# quantdinger-strategy-library

## Description
Work with the QuantDinger public strategy catalog through official access and the Alpha OS registry adapter.

## Trigger conditions
- QuantDinger catalog inventory or strategy mapping is requested.
- A BTC/USDT strategy needs adaptation assessment.

## Technical workflow
1. Use official catalog/API only. Do not scrape.
2. Record 205-strategy inventory metadata per strategy.
3. Classify market (crypto perp) and note it is not NSE-ready.
4. Export to Alpha OS registry in DISCOVERED.
5. Plan adaptation (session calendar, costs, lot size, symbols).

## Repository references
- `https://www.quantdinger.com/strategies/index.html`
- `STRATEGY_CATALOG.md`, `STRATEGY_COMPATIBILITY_MATRIX.md`
- `engine/alpha/strategy_registry.py`

## Input / output schema
- Input: catalog export/API response.
- Output: registry entries, compatibility matrix rows.

## Data integrity rules
- Never assume BTC/USDT strategy is compatible with Indian equities/F&O.
- Keep attribution and source URL.

## Financial calculations
None until backtest; then include Indian costs (STT, GST, stamp, slippage).

## Licensing restrictions
Verify each strategy's permission before import.

## Testing procedures
- Registry tests; duplicate detection.

## Expected deliverables
Catalog inventory + compatibility report.

## Evaluation prompts
1. "Inventory the QuantDinger catalog categories."
2. "Can this BTC/USDT breakout strategy run on NSE?"
3. "Register these strategies with source URLs."
