# Stop-Loss Management

**Slug:** `stop-loss-management`
**Category:** RISK
**Risk-related:** yes
**Version:** 1 (initial catalog)
**Validation status:** VALIDATED (catalog seed)
**Last review:** 2026-12-06

## Purpose
Keep protective stops on the losing side, never widened, and sized to volatility.

## When to apply
At entry and on every stop modification.

## Required inputs
- entry
- initial stop
- ATR
- tick size
- current stop

## Procedure
1. The initial stop sits beyond structural invalidation and outside noise.
2. Stops may tighten, never widen (engine rule R2).
3. Record every modification with actor and reason.
4. ML or research suggestions cannot override or widen a protective stop.

## Risk conditions
- A widening request is refused by the engine.
- A missing stop means no position.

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
