# Market Regime Analysis

**Slug:** `market-regime-analysis`
**Category:** REGIME
**Risk-related:** no
**Version:** 1 (initial catalog)
**Validation status:** VALIDATED (catalog seed)
**Last review:** 2026-12-06

## Purpose
Classify the prevailing regime from point-in-time data before any setup is considered.

## When to apply
Every trade decision, before strategy-specific rules.

## Required inputs
- index daily bars
- ATR% / volatility proxy
- breadth when computable
- VIX when available

## Procedure
1. Load index bars up to the decision timestamp only.
2. Run the deterministic regime classifier and record regime, confidence and source.
3. If the regime is transition or unknown, reduce setup quality — never assume a trend.
4. Never reclassify a past decision using future bars.

## Risk conditions
- Stale index data means NO_TRADE.
- Unknown regime forbids regime-specific claims.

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
