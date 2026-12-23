# Execution Quality

**Slug:** `execution-quality`
**Category:** EXECUTION
**Risk-related:** no
**Version:** 1 (initial catalog)
**Validation status:** VALIDATED (catalog seed)
**Last review:** 2026-12-06

## Purpose
Measure slippage and cost drag against the plan and a declared policy.

## When to apply
After every fill and in post-trade review.

## Required inputs
- reference price
- fill price
- qty
- charges
- policy threshold

## Procedure
1. Compute slippage in bps and currency.
2. Compare with the strategy's declared tolerance.
3. Flag excessive slippage instead of silently accepting it.

## Risk conditions
- Costs above policy trigger a strategy-suitability review.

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
