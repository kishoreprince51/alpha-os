# Post-Trade Review

**Slug:** `post-trade-review`
**Category:** LEARNING
**Risk-related:** no
**Version:** 1 (initial catalog)
**Validation status:** VALIDATED (catalog seed)
**Last review:** 2026-12-06

## Purpose
Turn every closed trade into evidence without confusing outcome with process.

## When to apply
After every fully reconciled close.

## Required inputs
- trade record
- plan
- execution events
- outcome
- labels

## Procedure
1. Answer the 15 review questions from recorded evidence only.
2. Separate financial outcome from process quality.
3. Record facts and hypotheses separately and propose lessons only with evidence.
4. Never rewrite the original snapshot; corrections are append-only.

## Risk conditions
- Missing evidence is reported as missing, never invented.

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
