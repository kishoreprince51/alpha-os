# strategy-source-license-audit

## Description
Audit the license and redistribution rights of a strategy source before any import.

## Trigger conditions
- A new repository or strategy file is proposed.
- A strategy is about to move from DISCOVERED to LICENSE_VERIFIED.

## Technical workflow
1. Find the root LICENSE and any per-file/per-script license headers.
2. Identify SPDX license; record copyright and attribution.
3. Check whether a parent license covers individual scripts.
4. Classify: COMPATIBLE / NEEDS_PERMISSION / DO_NOT_COPY.
5. Record in STRATEGY_LICENSE_AUDIT.md and THIRD_PARTY_LICENSES.md.

## Repository references
- `STRATEGY_LICENSE_AUDIT.md`
- `STRATEGY_SOURCE_REGISTER.md`
- `engine/alpha/strategy_registry.py`

## Input / output schema
- Input: repo URL + paths.
- Output: license verdict + attribution requirement + evidence.

## Data integrity rules
- Never assume a license; quote the actual file.
- Parent MIT does not override original Pine publication rights.

## Financial calculations
None.

## Licensing restrictions
Do not copy source when license is absent. Options Strategy Radar has no license file: do not copy.

## Testing procedures
- Registry blocks LICENSE_VERIFIED without a license field.

## Expected deliverables
License audit table row + decision.

## Evaluation prompts
1. "Audit the license of this repository before import."
2. "Is this script safe to redistribute?"
3. "Record attribution requirements for Market Lab."
