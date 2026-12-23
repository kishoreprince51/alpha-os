# Options Risk Management

**Slug:** `options-risk-management`
**Category:** RISK
**Risk-related:** yes
**Version:** 1 (initial catalog)
**Validation status:** VALIDATED (catalog seed)
**Last review:** 2026-12-06

## Purpose
Keep option structures defined-risk and honestly labelled when data is insufficient.

## When to apply
Any F&O proposal.

## Required inputs
- legs
- spot
- IV
- expiry
- lot size

## Procedure
1. Validate every leg and compute payoff and breakevens.
2. Flag undefined-risk structures explicitly.
3. Withhold IV rank below the sample floor instead of inventing it.

## Risk conditions
- Undefined risk requires owner review.
- No chain data means research-only.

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
