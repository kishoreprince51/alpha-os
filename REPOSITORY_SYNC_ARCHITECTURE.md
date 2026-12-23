# REPOSITORY_SYNC_ARCHITECTURE.md

Audit date: 2026-12-18. Alpha Knowledge & Integration Hub.

## Components

| Layer | File | Responsibility |
|---|---|---|
| Sync engine | `src/lib/sync/repo_sync.ts` | Parse URL/owner-name, categorize tree, license gate, security screen, discovery, immutable snapshots, rollback, disconnect, filters |
| Durable store | `data/sync/store.json` + `data/sync/resources/<owner__repo>/<commit>/` | Sync records, runs, imported snapshots (survive restarts) |
| API | `src/app/api/sync/route.ts` | ownerGuard-protected GET/POST; real GitHub inspection/sync; actual error propagation |
| UI | `src/components/alpha/repo-sync.tsx` + nav item "Repository & Skills Sync" | Add repo, discover, preview, policy, sync, change check, rollback, disconnect, filters |
| Indicator intelligence | `alpha_indicator_intelligence/` | Indicator catalog + numerical/alignment validation |
| MCP registry | `engine/alpha/mcp_registry.py` | Dynamic tool discovery, scope/permission enforcement, invocation log |

## Reuse

- Existing GitHub API base/token convention (`GITHUB_API_BASE`, `GITHUB_TOKEN`).
- Existing owner auth (`ownerGuard`), API helpers (`ok/fail/handleError`), audit logger.
- Existing UI design system and `api` helper.
- Existing skill system (`src/lib/skills/*`, `SkillSourceRepo`/`SkillRecord`) is NOT duplicated; the sync hub is the repository-level ingestion layer.

## Sync workflow (API)

1. Validate URL / owner-name (`parseRepoInput`).
2. Fetch repo metadata, default branch, latest commit SHA, tree (GitHub API).
3. Categorize resources (14 categories) and screen license/security.
4. Policy requires owner-selected categories + `allowSync`.
5. Sync fetches selected files (bounded: ≤120 files, ≤256KB each), stores immutable snapshot + provenance, saves store before reporting success.
6. Update check compares current commit vs synced commit (added/removed, license change); not applied until owner syncs.
7. Rollback restores the previous snapshot record.

## Guarantees

- No shell scripts/hooks executed during sync.
- License must be ALLOWED before sync; unknown/unlicensed blocked.
- Original snapshot immutable; adapted Alpha OS code stays separate.
- Every action is logged and audit-trailed.

## Honest status

Engine, store, API, UI, indicator validation and MCP registry are implemented and unit-tested. Live discovery against github.com was not exercised in this environment (no network verification run); the engine uses the documented GitHub API and returns the actual error on failure.
