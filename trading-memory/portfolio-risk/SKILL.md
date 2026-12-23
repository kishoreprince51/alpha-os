# Portfolio Risk

**Slug:** `portfolio-risk`
**Category:** RISK
**Risk-related:** yes
**Version:** 1 (initial catalog)
**Validation status:** VALIDATED (catalog seed)
**Last review:** 2026-12-06

## Purpose
Keep exposure, correlation and drawdown inside deterministic limits.

## When to apply
Before every entry and on every risk review.

## Required inputs
- positions
- equity
- sector/correlation groups
- risk config

## Procedure
1. Check gross and net exposure, sector concentration and correlated positions.
2. Check daily and weekly loss budgets and consecutive-loss halts.
3. Do not add risk while a halt is active.

## Risk conditions
- Any limit breach blocks the entry.
- The kill switch blocks all new risk.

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
