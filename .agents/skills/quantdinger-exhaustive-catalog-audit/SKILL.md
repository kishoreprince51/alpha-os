# quantdinger-exhaustive-catalog-audit

## Description
Run a 100% item-by-item audit of the QuantDinger public strategy and indicator catalogs against Alpha OS.

## Trigger conditions
- An exhaustive QuantDinger inventory, presence comparison or coverage audit is requested.
- The public catalog counts (205 strategies / 444 indicators) must be verified item by item.

## Technical workflow
1. Fetch the public catalog listing pages with respectful throttling (<= 3 workers, delay, retries)
   and cache HTML in `data/qd_catalog_cache/`. Never bypass access blocks.
2. Discover pagination dynamically from page links; record pages visited and unique IDs.
3. Fetch every detail page; parse official name, description, category, market, timeframe,
   inputs, outputs, parameters and GitHub source path/commit.
4. Parse every local file under `vendor/quantdinger/library/{strategies,indicators}` with the AST
   syntax check and static analysis (params, order calls, dependencies, chart-only check).
5. Classify each item with exactly one primary presence status from the allowed list; record
   Alpha OS equivalent, agent discover/invoke, Indian compatibility, test status and decision.
6. Trace the workflow: source -> registry -> compile/validate -> backtest -> signal -> agent -> risk -> paper
   (strategies); source -> registry -> calculation -> validation -> output -> chart/agent (indicators).
7. Reconcile totals and write the deliverables listed in the audit request.
8. Run `scripts/quantdinger_exhaustive_audit.py` and the completeness tests.

## Repository references
- `scripts/qd_catalog_fetch.py`
- `scripts/quantdinger_exhaustive_audit.py`
- `engine/alpha/quantdinger_adapter.py`
- `engine/tests/test_quantdinger_exhaustive_audit.py`

## Data integrity rules
- Never fabricate entries, statuses or test results.
- If a page cannot be fetched, record its exact ID and reason.
- A file existing is not presence; require a traced integration path.

## Testing procedures
- `cd engine && python -m pytest tests/test_quantdinger_exhaustive_audit.py -q`
