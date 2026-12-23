# Breakout Trading

**Slug:** `breakout-trading`
**Category:** SETUP
**Risk-related:** no
**Version:** 1 (initial catalog)
**Validation status:** VALIDATED (catalog seed)
**Last review:** 2026-12-06

## Purpose
Evaluate breakout candidates with volume, breadth and follow-through evidence.

## When to apply
Price closes beyond a defined range and a confirmation attempt exists.

## Required inputs
- range high/low
- volume ratio
- ATR
- breadth
- spread and ADV

## Procedure
1. Confirm the breakout level and the confirmation bar.
2. Require volume expansion and record the observed ratio.
3. Check breadth participation; low breadth lowers quality but is not an automatic entry.
4. Define invalidation (back inside range) before sizing.

## Risk conditions
- Low-liquidity breakouts are refused.
- No confirmation means observe only.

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
