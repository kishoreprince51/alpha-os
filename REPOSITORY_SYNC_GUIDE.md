# REPOSITORY_SYNC_GUIDE.md

Owner guide for the **Repository & Skills Sync** page.

## Add a repository
- Open **SKILLS & AI → Repository & Skills Sync**.
- Paste a GitHub URL (`https://github.com/owner/repo`) or `owner/repo`.
- The 11 preconfigured sources are loaded by default: QuantDinger, Market Lab, PyneCore Strategies, PyneCore Skills, QLib, TradingAgents, OpenBB, OpenBar, Paperclip, Everything Claude Code, Graphify.

## Discover
- Click **Discover** on a card. The backend fetches metadata, default branch, latest commit SHA, tree, license and security screen.
- The card shows branch, latest/synced commit, license status, security status, discovered counts and category counts.

## Select categories and policy
- Click category chips to select only the resource types to sync.
- Turn **Sync policy** ON. Sync stays disabled until license is ALLOWED and policy is ON.
- Categories: Trading strategies, Technical indicators, ML algorithms, Quant factors, AI coding skills, Trading research skills, MCP servers, MCP tools/schemas, Documentation, Code examples, Agent workflows, Backtesting utilities, Data connectors, Visualization components.

## Preview
- **Preview** shows the files that would be synced for the selected categories. It writes nothing.

## Sync
- **Sync** fetches selected files (bounded) and writes an immutable snapshot under `data/sync/resources/<owner__repo>/<commit>/` with provenance. Success is shown only after the store is saved.

## Update check and rollback
- **View Changes** compares the latest commit with the synced commit and lists added/removed files and license changes. It does not apply changes.
- After an approved re-sync, **Rollback** restores the previous snapshot.

## Disconnect
- **Disconnect** marks the source disconnected; the imported snapshot is retained for rollback.

## Filters
- Filter by source text and status (NOT_INSPECTED, DISCOVERED, READY, SYNCED, ERROR, DISCONNECTED). API also supports category, license, compatibility and update-available filters.

## Tests
- `bun scripts/test_repo_sync.ts` — 33 passed.
