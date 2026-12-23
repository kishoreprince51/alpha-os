# Position Sizing

**Slug:** `position-sizing`
**Category:** RISK
**Risk-related:** yes
**Version:** 1 (initial catalog)
**Validation status:** VALIDATED (catalog seed)
**Last review:** 2026-12-06

## Purpose
Size from fixed-fractional risk with cost, liquidity and exposure caps.

## When to apply
Before every entry.

## Required inputs
- equity
- risk fraction
- entry
- stop
- ADV
- lot size
- exposure

## Procedure
1. Risk per trade equals equity times the configured fraction; quantity rounds down.
2. Deduct expected costs and cap by participation and concentration.
3. Research on sizing informs the fraction; the deterministic engine enforces it.

## Risk conditions
- Sized to zero means no trade.
- Never increase size to recover a loss.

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
