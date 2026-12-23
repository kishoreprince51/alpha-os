# SKILLS MANAGER ARCHITECTURE — Project Alpha OS

**Date:** 2026-11-29 · **Owner:** Dr. Nandini (SKILLS_DEV_MANAGER), department `SKILLS_LAB` — "Skills Intelligence and Agent Development"

## Design decision: extend, never duplicate (rule §17.3)

The repository already contained a complete Skills Lab: 5 employees (`SKILLS_DEV_MANAGER`, `GITHUB_DISCOVERY_AGENT`, `SKILLS_EVALUATION_AGENT`, `SKILL_TRAINER_AGENT`, `SKILLS_VERSION_AGENT`), a 12-stage lifecycle (`src/lib/skills/lifecycle.ts`), a rate-limit-aware GitHub client (`src/lib/skills/github.ts`) and a Skills Intelligence Centre UI (`src/components/alpha/alpha3.tsx`). Creating a second "Skills Development & Enablement Manager" would have violated the no-duplicate-employees rule. The existing **Dr. Nandini (SKILLS_DEV_MANAGER)** was therefore *upgraded* to carry the new mandate, and the department keeps its charter.

## Components (exact paths)

| Layer | Path | Responsibility |
|---|---|---|
| Evidence registry | `src/lib/skills/registry.ts` | 57-role × skill mapping; mechanical status resolution (IMPLEMENTED needs implementation + test file + verified suite); competency score; priority |
| Permissions | `src/lib/skills/permissions.ts` | allow/deny capability sets; `assertAllowed` fails closed; trading/secrets/risk/auth/self-grant structurally denied |
| Manager | `src/lib/skills/manager.ts` | audit runs, dedupe keys (IST day/week/month/quarter), weekly discovery delegation, employee upgrade proposals (gap dedupe), dashboard, in-process scheduler with failure notification |
| Persistence | `prisma/schema.prisma` → `WorkforceAuditRun` | one row per audit (unique `dedupeKey` makes double-runs impossible); snapshot JSON for history |
| Existing lifecycle | `src/lib/skills/lifecycle.ts` | discover → evaluate → map → train → test → benchmark → manager review → CEO recommend → **owner approval** → deploy → monitor → rollback (untouched — reused) |
| API | `src/app/api/skills/route.ts` | GET adds `workforce` dashboard block; POST adds `run_workforce_audit` + `propose_employee_upgrade`; owner-guarded (`ownerGuard`) |
| Scheduler hook | `src/instrumentation-node.ts` | `startWorkforceScheduler()` after DB boot |
| UI | `src/components/alpha/alpha3.tsx` (`SkillsCentre`) | Workforce audit card: latest run, gaps, proposals, next schedule, permission boundary |
| Generator | `scripts/build_skills_registry.mjs` | writes `data/skills/skills_registry.json` + the audit docs |
| SkillsDirectory quota controller | `src/lib/skills/sd/quota.ts` | system-wide 80/day shared ledger (`SdQuotaDay`, one row per UTC date); atomic reservations; 20 reserved unused; per-endpoint/employee/purpose ledgers; 429 → pause until midnight UTC, never retried |
| SkillsDirectory client | `src/lib/skills/sd/client.ts` | authenticated `/api/v1` + public `/api/registry` interfaces; DB-backed response cache (`SdCache` — hits cost zero quota); paid endpoints (`/api/v1/skills/search`, `/api/v1/scan`, `/api/mcp`) structurally unreachable |
| SkillsDirectory discovery | `src/lib/skills/sd/discovery.ts` | gap-driven search plan; ≤11 requests/cycle; security gate A/B/C/D/F/missing; GitHub cross-check; zero installations |
| SkillsDirectory reports | `src/lib/skills/sd/reports.ts` | 5 DB-driven markdown reports (gap matrix, recommendations, security review, quota usage, monthly) |
| SD tests | `scripts/test_skillsdirectory.ts` | 21 checks vs a local mock server (no real quota): auth, key secrecy, ceiling, concurrency, UTC reset, headers, 429, cache, Pro-block, fallback, honest failures, no-auto-install, approval+rollback |
| Tests | `scripts/test_skills_manager.mjs` | 24 checks incl. anti-fabrication + trading-safety invariants |

## Data flow

```
roster (57 agents) ─┐
taxonomy/depts ─────┼─→ registry.buildRegistry() ─→ WorkforceAuditRun snapshot
disk evidence check ┘            │                     │
                                 ├─→ gaps ─→ SkillGap rows (deduped) ─→ proposals ─→ OwnerApproval
manager.ts scheduler ─ daily health / weekly discovery (lifecycle.runDiscovery) / monthly audit / quarterly review
/api/skills ─ owner-only UI (Skills Centre) + actions
Telegram ─ critical-gap + failure notifications (SKILLS kind)
```

## Scheduling (§7)

| Frequency | Kind | Dedupe key | Behaviour |
|---|---|---|---|
| Daily 07:30 IST (`SKILLS_HEALTH_HOUR_IST`) | `DAILY_HEALTH` | `SKILLS_HEALTH:<ist-date>` | registry rebuild; broken-evidence detection; critical-gap Telegram alert |
| Weekly (Monday) | `WEEKLY_DISCOVERY` | `SKILLS_DISCOVERY:<ist-week>` | lifecycle `runDiscovery("SCHEDULED")` + SkillsDirectory cycle (`SD_SCHEDULED`, ≤11 requests, shared 80/day ceiling; failures recorded, never fatal) |
| Monthly | `MONTHLY_AUDIT` | `SKILLS_AUDIT:<ist-month>` | full audit snapshot |
| Monthly (first 3 days) | `MONTHLY_REPORTS` | `SKILLS_MONTHLY_REPORTS:<ist-month>` | regenerate the 5 DB-driven skill reports into `docs/` |
| Quarterly | `QUARTERLY_REVIEW` | `SKILLS_REVIEW:<ist-quarter>` | capability review snapshot |
| On demand | `ON_DEMAND` | `SKILLS_ON_DEMAND:<10-min-bucket>` | API/UI/CEO request |

Retry = failed runs do not satisfy the dedupe key, so the next tick retries; after 2 consecutive scheduler failures the manager escalates via Telegram + `AuditLog`.

## Why not a separate branch/PR pipeline yet

`createUpgradeProposal` → `submitProposalForApproval` → `decideUpgradeProposal` already gate deployment through `OwnerApproval`. Actual git branch/PR creation requires a GitHub token with write scope, which this environment does not have — recorded honestly as BLOCKED in the registry (skill `UPGRADE_PROPOSALS` is PARTIAL with that note). The enforcement boundary (no self-merge, owner decides) is already code, not convention.
