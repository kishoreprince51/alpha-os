# SKILL_REGISTRY.md

Audit date: 2026-12-18.

## Existing unified skill registry (reused, not duplicated)

- Discovery/evaluation/assignment: `src/lib/skills/lifecycle.ts`, `manager.ts`, `registry.ts`, `permissions.ts`, `taxonomy.ts`.
- DB models: `SkillSourceRepo`, `SkillRecord`, `SkillEvaluation`, `SkillAssignment`, `TrainingProgram`, `UpgradeProposal`, `SkillGap`, `DiscoveryRun`.
- API: `src/app/api/skills/route.ts`.
- Project skills: `.agents/skills/*/SKILL.md` (18 specialist skills), `trading-memory/*/SKILL.md`.

## Skill records from repository sync

Repository sync categorizes `SKILL.md` files under `AI_CODING_SKILLS` and stores immutable snapshots with provenance: source repository, source branch, commit SHA, original path, resource ID, resource type, license, original author, import date, last update, local modifications flag, compatibility, validation status.

## Required skill fields

Name, description, original repository, original path, commit SHA, license, activation conditions, tools required, dependencies, compatibility, installation status, validation status.

Fields present in SKILL.md / SkillRecord; repository-sync records add commit/path/license/author provenance.

## Safety rules

- No shell scripts, hooks or arbitrary code executed during skill sync.
- Imported skills gain no new permissions because they were synchronized.
- Skill instructions must be audited for malicious instructions, credential disclosure, unauthorized network access and unsafe tool actions.

## Status

Existing skill manager: preserved. Repository-level skill sync provenance: implemented in the sync engine. Skill enable/disable/test/rollback actions reuse the existing skill lifecycle; full UI wiring for imported skills to the existing assignment flow is a next step.
