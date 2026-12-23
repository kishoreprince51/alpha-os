# Mean Reversion

**Slug:** `mean-reversion`
**Category:** SETUP
**Risk-related:** no
**Version:** 1 (initial catalog)
**Validation status:** VALIDATED (catalog seed)
**Last review:** 2026-12-06

## Purpose
Assess stretched moves for reversion without fighting a structural trend.

## When to apply
Extreme RSI or Bollinger %B with a defined reference mean and no strong trend.

## Required inputs
- RSI
- Bollinger %B
- EMA alignment
- ATR%

## Procedure
1. Verify the stretch against a reference mean.
2. Reject when trend strength contradicts reversion.
3. Define the mean target and structural invalidation.

## Risk conditions
- Trending regime downgrades reversion quality.
- Gap risk forbids overnight assumptions.

## Evidence
- This initial version is seeded from the skill catalog in `src/lib/learning/skills.ts`.
- No performance claim is made by the catalog itself. Experience-based evidence is
  attached as versioned `TradingSkillVersion.evidenceJson` and source lesson IDs.

## Known limitations
- A skill is procedural knowledge, not an instruction to trade.
- It cannot modify the deterministic risk engine, a protective stop, position size,
  capital or live-trading configuration.
- Every change is a DRAFT until the owner activates it; rollback is always available.

## Change control
Agent-proposed changes create a new DRAFT version citing lesson or experiment evidence.
Only the owner may activate or roll back a version. Every transition is audited.
