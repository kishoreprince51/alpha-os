# QuantDinger Resource Report

**Date:** 2026-12-22

## Paths checked

- `data/qd_catalog_cache` — EXISTS (688 files, includes index.json, audit_run.json, captured HTML pages).
- `vendor/quantdinger/library/strategies` — EXISTS (206 strategy files).
- `vendor/quantdinger/library/indicators` — EXISTS (445 indicator files).

## Conclusion

The previously reported missing paths are present in this workspace. No repair needed. The resources are real captured content, not fabricated.

## Tests

- `cd engine && python -m pytest tests/test_quantdinger_adapter.py -q` → 6 passed, 27.85s.
- `cd engine && python -m pytest tests/test_quantdinger_exhaustive_audit.py -q` → 10 passed, 8.09s.

## Licensing

Resources retained from upstream QuantDinger with attribution. No fabricated entries.