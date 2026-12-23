# strategy-catalog-ingestion

## Description
Ingest a strategy catalog into the Alpha OS Strategy Registry with full provenance. Use only official access; never scrape unauthorized sources.

## Trigger conditions
- A strategy catalog URL/export is provided.
- New strategy source is approved for inventory.
- Registry import or deduplication is requested.

## Technical workflow
1. Fetch only via official API/export or documented interface.
2. For each strategy record: name, id, source URL, original market/timeframe, indicators, entry/exit, sizing/risk, validation evidence, license.
3. Add to registry in `DISCOVERED` via `StrategyRegistry.add`.
4. Run `find_duplicates`; flag exact/near duplicates.
5. Do not transition without evidence.

## Repository references
- `engine/alpha/strategy_registry.py`
- `data/strategies/catalog_inventory.json`
- `STRATEGY_CATALOG.md`

## Input / output schema
- Input: catalog export or official JSON/CSV.
- Output: registry entries + inventory JSON + duplicate report.

## Data integrity rules
- Preserve original source, author, commit/version, license.
- No fabricated entries or performance.

## Financial calculations
None in ingestion; backtests happen after import.

## Licensing restrictions
Do not copy code without a verified license. Record attribution requirements.

## Testing procedures
- `cd engine && python -m pytest tests/test_strategy_registry.py -q`

## Expected deliverables
Updated `STRATEGY_CATALOG.md`, inventory, registry seed.

## Evaluation prompts
1. "Inventory these 5 strategies into the registry with provenance."
2. "Find duplicates in the imported catalog."
3. "Ingest the catalog export from the official API."
