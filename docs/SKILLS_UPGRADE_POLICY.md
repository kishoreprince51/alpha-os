# SKILLS UPGRADE POLICY — Project Alpha OS

**Effective:** 2026-11-29 · **Enforced by:** `src/lib/skills/permissions.ts`, `src/lib/skills/lifecycle.ts`, `src/app/api/skills/route.ts`

## The rule

An employee "has" a skill only when working code exists **and** a verified test suite proves it. Nothing else counts — not prompt mentions, not dashboard labels, not README claims.

## Upgrade lifecycle (unchanged 12 stages, now workforce-aware)

1. **Discover** — weekly GitHub cycles + taxonomy keyword matching (`lifecycle.runDiscovery`).
2. **Evaluate** — relevance/quality/docs/testing/security/maintenance (25/20/15/15/15/10).
3. **Map** — capability → departments/agents via `taxonomy.ts`.
4. **Train** — preparation + benchmark (`prepareTraining`/`runTraining`).
5. **Test** — automated suite must pass.
6. **Benchmark** — new vs old.
7. **Manager review** — Dr. Nandini reviews evidence.
8. **CEO recommendation** — plain-language owner brief.
9. **OWNER APPROVAL** — `OwnerApproval` record; nothing deploys without it.
10. **Deploy** — controlled, versioned.
11. **Monitor** — post-deployment checks.
12. **Rollback** — `rollbackUpgrade` on regression.

New in this upgrade: workforce-driven gap intake. `proposeEmployeeUpgrade` records a `SkillGap` (deduplicated per employee+capability) and only opens a draft `UpgradeProposal` when an evaluated `SkillRecord` already exists — the manager can never fabricate a deployment-ready skill.

## Duplication, versioning, rollback

- Audit runs dedupe on unique `WorkforceAuditRun.dedupeKey` (IST day/week/month/quarter buckets); failed runs retry naturally because only `COMPLETED` satisfies a bucket.
- Skill gaps dedupe per (agentRole, capability) while OPEN/TRAINING.
- Every `SkillRecord` carries `version` + `rollbackVersion`; rollback is an explicit lifecycle stage, and the audit log records who decided what.

## Forbidden, permanently

- Installing or executing code straight from an untrusted repository.
- Any deployment without an owner decision.
- The Skills Manager merging its own proposals, touching broker secrets, placing orders, enabling live trading or modifying risk limits — denied in code (`permissions.ts`), not just in prompts.
- Claiming IMPLEMENTED without a verified suite (the registry downgrades such claims automatically).

## Evidence rules for the registry

`IMPLEMENTED` requires: implementation file exists + test file exists + owning suite in `VERIFIED_SUITES` (suites actually executed and passed on this machine). Otherwise: `PARTIAL` (code only), `UNVERIFIED` (test present, suite not run), `MISSING` (evidence absent), `PROMPT_ONLY`, or `BLOCKED` (external dependency named explicitly).
