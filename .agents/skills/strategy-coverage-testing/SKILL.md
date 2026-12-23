# strategy-coverage-testing

## Description
Verify catalog audit completeness with automated tests: counts, unique IDs, reconciliation, required fields and honest agent coverage.

## Trigger conditions
- A strategy/indicator coverage audit or inventory is produced.
- A pipeline claims that every catalog item is classified.

## Technical workflow
1. Assert the number of individual records equals the discovered catalog count (dynamic; 205/444 at this audit).
2. Assert unique catalog IDs and no missing IDs against the cached listing pages.
3. Assert every record has one allowed presence status and one final decision.
4. Assert reconciliation: sum of primary statuses == total discovered.
5. Assert required inventory fields are non-empty for every row.
6. Assert source files exist, SHA-256 matches the manifest, and syntax checks pass.
7. Assert agent coverage is truthful: no "yes" without a real tool/API evidence path.
8. Assert comparison, coverage and master inventory agree per ID.

## Repository references
- `engine/tests/test_quantdinger_exhaustive_audit.py`
- `QUANTDINGER_FINAL_COVERAGE_REPORT.md`

## Data integrity rules
- Tests must fail if any item is dropped, duplicated or unclassified.
- Do not soften assertions to make a failing audit pass.

## Testing procedures
- `cd engine && python -m pytest tests/test_quantdinger_exhaustive_audit.py -q`
