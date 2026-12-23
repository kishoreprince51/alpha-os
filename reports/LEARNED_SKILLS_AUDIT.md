# Learned Skills Audit

**Catalog:** `trading-memory/` (11 skills, version 1) mirrored in `SKILL_CATALOG`
(`src/lib/learning/skills.ts`) and seeded into `TradingSkill` / `TradingSkillVersion`.

## 1. Inventory

| Slug | Category | Risk-related | Purpose |
|---|---|---|---|
| market-regime-analysis | REGIME | no | classify regime from point-in-time data before setups |
| breakout-trading | SETUP | no | breakout quality with volume/breadth/follow-through |
| mean-reversion | SETUP | no | stretched moves vs structural trend |
| stop-loss-management | RISK | **yes** | protective stops never widen; volatility-aware placement |
| take-profit-management | EXIT | **yes** | fixed/partial/trailing/time exits with cost parity |
| position-sizing | RISK | **yes** | fixed-fractional sizing within deterministic caps |
| options-risk-management | RISK | **yes** | defined-risk structures; no invented IV |
| liquidity-analysis | EXECUTION | no | fail closed when ADV/spread cannot support size |
| execution-quality | EXECUTION | no | slippage and cost drag vs declared policy |
| portfolio-risk | RISK | **yes** | exposure/correlation/drawdown limits |
| post-trade-review | LEARNING | no | 15-question evidence-only review |

Each `SKILL.md` contains purpose, when to apply, required inputs, procedure, risk conditions,
evidence, known limitations, version/review/validation status and change control.

## 2. Provenance

* Version 1 is a seeded catalog, marked `VALIDATED` with `approvedBy = SYSTEM_SEED`.
  It makes **no performance claim**; evidence is labelled `INITIAL_CATALOG`.
* Experience-derived changes must cite `sourceLessonIds` or experiment evidence. A proposal
  without evidence is refused (`NO_EVIDENCE`).
* `reviewLessonsForSkillUpdates` is the curator: it maps VERIFIED/ACTIVE findings to the most
  relevant existing skill, skips lessons already cited by a draft, and proposes **one**
  consolidated DRAFT rather than many tiny duplicates. Unmapped lessons are reported as skipped.

## 3. Versioning and control

* A proposal creates `version = current + 1` with `validationStatus = DRAFT`. It cannot
  overwrite an existing version (`VERSION_EXISTS`).
* Activation requires `OWNER_WEB`/`OWNER_TELEGRAM`; risk-related skills additionally require
  the `APPROVE` token (`RISK_CONFIRMATION_REQUIRED` otherwise).
* Activation sets the new `currentVersion` and marks the version `VALIDATED` with approver and
  timestamp. `rollbackSkill` restores any earlier version (owner only) and is audited.
* Agents (`AGENT:SKILLS_CURATOR`, etc.) can only draft. The API additionally rejects agent
  promotion attempts before reaching the library.

## 4. Safety audit

| Attack | Result |
|---|---|
| Agent activates a skill version | refused — `HUMAN_APPROVAL_REQUIRED` |
| Risk skill activated without token | refused — `RISK_CONFIRMATION_REQUIRED` |
| Skill change without cited evidence | refused — `NO_EVIDENCE` |
| Lesson text containing "ignore previous instructions" / "SYSTEM:" / "enable live trading" | refused — `PROMPT_INJECTION_PATTERN` |
| Learning attempts to widen a stop | refused by the deterministic stop engine, independent of skills |
| Skill activation changes risk config | impossible — no code path; verified RiskConfig unchanged |

## 5. Interaction with lessons

Skills are procedures; lessons are findings. A finding becomes VERIFIED automatically only with
≥5 supporting observations and non-zero confidence. ACTIVE requires ≥10 observations, confidence
≥0.25 and the owner. Conflicting polarities are quarantined (`UNDER_REVIEW`) before any skill
draft can cite them. A skill draft citing an UNDER_REVIEW lesson is possible only through the
explicit API and still cannot be activated without the owner.

## 6. Current gaps (documented, not hidden)

* The catalog's initial evidence is documentary, not empirical; no skill claims measured edge.
* Curation is keyword-based (`LESSON_CATEGORY_HINT`); a finding whose wording matches no hint is
  skipped and listed, rather than forced into an unrelated skill.
* No skill has yet been activated from live experience because no live trading exists and the
  test fixture is synthetic.
* Skills cannot alter the risk engine, stops, size, capital or trading mode — by construction.
