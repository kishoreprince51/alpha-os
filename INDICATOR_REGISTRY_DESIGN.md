# INDICATOR_REGISTRY_DESIGN.md

Audit date: 2026-12-18.

## Sources

- QuantDinger library: `vendor/quantdinger/library/indicators` — 444 Python chart indicators (verified).
- Alpha OS native catalog: `alpha_indicator_intelligence/catalog.py` — 8 validated built-ins (SMA, EMA, RSI, ATR, BBANDS, MACD, STOCH, OBV).

## QuantDinger indicator discovery

`quantdinger_adapter.parse_indicator` / `inventory` extracts for each of the 444 files:
- name (`my_indicator_name`), params (`# @param` lines), source bytes;
- chart-only flag (true when the source has no `order_target`/`place_order`/`submit_order` call — verified 444/444).

## Alpha OS indicator record fields

indicator_id, name, source, license, category, description, params (type/default/range/values), outputs, warmup, timeframes, dependencies, validation_status, compute callable (native) or source path (imported).

## Separation rule

Indicators are NOT executable strategies. Chart-only indicators never place orders. A trading hypothesis from an indicator must be converted into a separate strategy and validated independently.

## Validation

`alpha_indicator_intelligence/validate.py` runs an 8-case battery: flat, increasing, decreasing, missing values, short history, zero volume, extreme values, warm-up-short. Checks include length/index alignment and schema columns. Built-ins: 8/8 PASS each.

## Staging (not yet done)

QuantDinger indicators are parsed and indexed, not yet executed in the QD indicator runtime or imported into the native catalog. Import must be staged, dependency-checked, validated, and approved before promotion.

## Tests

`alpha_indicator_intelligence/tests` — 7/7 passed. Adapter chart-only count covered in `engine/tests/test_quantdinger_adapter.py`.
