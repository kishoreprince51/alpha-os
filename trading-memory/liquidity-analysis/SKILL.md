# Liquidity Analysis

**Slug:** `liquidity-analysis`
**Category:** EXECUTION
**Risk-related:** no
**Version:** 1 (initial catalog)
**Validation status:** VALIDATED (catalog seed)
**Last review:** 2026-12-06

## Purpose
Fail closed when ADV, spread or depth cannot support the intended size.

## When to apply
Before entry and when reviewing execution quality.

## Required inputs
- ADV value/volume
- spread bps
- recent volume
- trading status

## Procedure
1. Compute participation from real volume; missing volume means ADV is unverifiable and the entry is refused.
2. Record planned versus realised spread cost.
3. Downgrade setups that need more liquidity than exists.

## Risk conditions
- Suspended instruments are not traded.
- Stale ADV supports no claim.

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
