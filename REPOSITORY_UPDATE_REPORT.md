# REPOSITORY_UPDATE_REPORT.md

Audit date: 2026-12-18.

## Update detection

`update_check` in `src/app/api/sync/route.ts`:
1. Fetch current repo metadata, branch, latest commit, tree.
2. Compare latest commit vs last synced commit.
3. List added and removed paths within selected categories.
4. Compare license before/after.
5. Return a change report only — nothing applied.

Apply happens only when the owner clicks Sync after review; then a new immutable snapshot is created and the previous snapshot is preserved for rollback.

## Rules

- Never automatically overwrite working production strategies.
- Preserve rollback capability.
- License change to non-ALLOWED blocks sync.
- `commitSync` enforces license ALLOWED and writes the snapshot before the store update.

## Current state

No repository has been synced, so there is no update report for real sources. Update-check logic is implemented and covered by the rollback/history tests in `scripts/test_repo_sync.ts` (33 passed).

## Status

Change comparison + rollback: IMPLEMENTED, TESTED. Real upstream update detection: PENDING first live sync.
