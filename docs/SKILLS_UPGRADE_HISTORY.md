# SKILLS UPGRADE HISTORY — Project Alpha OS

Append-only history of skill-system capability changes. Entries cite the commit or evidence that proves them — nothing is listed here that was not actually done.

## 2026-11-29 — Workforce audit & Skills Manager upgrade (commit `feat/skills-manager`, this session)

- **Registry created:** `src/lib/skills/registry.ts` — 57 employees × role-required skills, mechanical evidence resolution; 118 IMPLEMENTED / 34 PARTIAL / 17 PROMPT_ONLY / 18 MISSING / 8 BLOCKED at build time.
- **Permissions boundary created:** `src/lib/skills/permissions.ts` — 11 allowed / 13 permanently denied capabilities, enforced in code, unit-tested both directions.
- **Manager upgraded:** `src/lib/skills/manager.ts` — audit runs, IST-bucket dedupe, weekly discovery delegation, gap intake with duplicate detection, dashboard, in-process scheduler with failure escalation.
- **Persistence added:** `WorkforceAuditRun` model (additive migration; all 28 guarded table counts preserved; FTS untouched — verified by the migration runner).
- **API extended:** `/api/skills` GET `workforce` block; POST `run_workforce_audit`, `propose_employee_upgrade`.
- **UI extended:** Skills Intelligence Centre workforce-audit card (runs, gaps, proposals, schedule, permission boundary).
- **Scheduler wired:** `startWorkforceScheduler()` at boot (daily 07:30 IST health, weekly Monday discovery, monthly audit, quarterly review).
- **Tests added:** `scripts/test_skills_manager.mjs` — 24/24 passed; suite added to `VERIFIED_SUITES`.
- **Registry statuses moved to IMPLEMENTED by this work:** Workforce audit + registry, GitHub search, repo classification, security screening, licence checking, upgrade proposals (evidence: `scripts/test_skills_manager.mjs`).
- **Deliverables generated:** `data/skills/skills_registry.json`, `docs/EMPLOYEE_SKILLS_AUDIT.md`, `docs/EMPLOYEE_COMPETENCY_MATRIX.csv`, `docs/EMPLOYEE_SKILL_GAPS.md`, `docs/MISSING_SKILLS_REPORT.md`.

## Earlier skill-system history (from repository git log — already shipped before this session)

- Alpha 3.0: Skills Lab department created (5 employees), 12-stage lifecycle, GitHub discovery client, Skills Intelligence Centre UI, taxonomy with department-required skills.
- Skills system QA (earlier sessions): evaluation framework 25/20/15/15/15/10, owner-approval gate, rollback path.
- Market-data department upgrade: provider registry, capability model, paid-vendor owner-approval gate (tests t62–t68).

## Pending (proposals, not deployments)

- PyPortfolioOpt (MIT) evaluation → PORTFOLIO_MANAGER gap — queued as top priority.
- TA-Lib python / ta evaluation → TECH_RESEARCH indicator breadth.
- yfinance corporate-actions endpoints → HISTORICAL_DATA_AGENT gap.
- quantstats evaluation → VALIDATION_MANAGER reporting.
- Kronos weights deployment → BLOCKED until weights/GPU available; fallback remains labelled.

Each pending item becomes deployable only through the lifecycle's owner-approval gate; none is claimed integrated.
