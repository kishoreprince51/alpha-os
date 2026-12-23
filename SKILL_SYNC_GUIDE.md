# SKILL_SYNC_GUIDE.md

Audit date: 2026-12-18.

## How skill files are synchronized

1. **Discover** a repository. `SKILL.md` files are categorized as `AI_CODING_SKILLS` (also documented under `DOCUMENTATION` because `.md`).
2. Select `AI_CODING_SKILLS` and other desired categories.
3. Enable sync policy, then **Sync**.
4. Files are stored in an immutable snapshot with provenance (repo, branch, commit, path, license, author).
5. Review before enabling. Skills are not activated automatically.

## Required audit before enabling

Check instructions for:
- malicious or hidden instructions;
- credential/secret disclosure requests;
- unauthorized network access;
- unsafe tool actions (shell execution, destructive commands).

## Permissions

- Synchronized skills get no extra permissions.
- Existing skill permissions (`src/lib/skills/permissions.ts`) remain the authority.
- No hooks or scripts are executed during sync.

## Actions (reuse existing skill system)

Preview, enable, disable, update, test, rollback map onto the existing `SkillRecord` / lifecycle. The repository sync layer provides the immutable source and commit pinning.

## Status

Skill file sync storage/provenance: IMPLEMENTED. Malicious-instruction scanning: policy only (manual review required); automated scan not yet implemented.
