# RESOURCE_PROVENANCE_REGISTER.md

Audit date: 2026-12-18.

## What is recorded per synchronized resource

`SyncedResource` in `src/lib/sync/repo_sync.ts` stores:

- resourceId (`repo@commit:path`)
- original path
- category
- source commit SHA
- byte size
- SHA-256 content hash
- imported timestamp
- original author
- license
- adapted flag (false for originals)
- validated flag

The source record stores: repository, URL, default branch, latest commit, last synced commit, license + verdict, security screen, category counts, history, and up to 10 immutable snapshots for rollback.

## Immutability

Original files are written under `data/sync/resources/<owner__repo>/<commitSha>/<original path>`. Adapted Alpha OS implementations are kept in project source, separate from snapshots. Rollback restores the previous snapshot record; upstream is never overwritten.

## Imported resources currently

**None.** No external repository was synced in this environment. The provenance register is empty until a real sync runs.

## Preconfigured sources registered (not imported)

QuantDinger, Market Lab, PyneCore Strategies, PyneCore Skills, QLib, TradingAgents, OpenBB, OpenBar, Paperclip, Everything Claude Code, Graphify.
