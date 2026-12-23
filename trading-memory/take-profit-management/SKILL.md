# Take-Profit and Exit Management

**Slug:** `take-profit-management`
**Category:** EXIT
**Risk-related:** yes
**Version:** 1 (initial catalog)
**Validation status:** VALIDATED (catalog seed)
**Last review:** 2026-12-06

## Purpose
Choose exits from evidence: fixed targets, partials, trailing stops, time exits.

## When to apply
When a target plan is created or an exit rule is proposed.

## Required inputs
- target plan
- MFE/MAE history
- regime
- holding window

## Procedure
1. State the exit rule before entry.
2. Compare exit styles only under identical cost assumptions.
3. Record discretionary exits as process events rather than automatically as mistakes.

## Risk conditions
- Mandatory exits (stop, risk, kill switch) outrank every profit-taking rule.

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
