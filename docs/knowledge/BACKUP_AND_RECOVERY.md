# Backup & Recovery — Knowledge / Vector RAG

## What is backed up

`backupKnowledge()` writes one JSON file (`data/backups/knowledge/knowledge-backup-<timestamp>.json`) containing:

- `documents` — all `KnowledgeDocument` rows (content, ACL, embedding metadata, provenance)
- `chunks` — all `KnowledgeChunkK` rows (content, hashes, embeddingJson, page/section, model/dim)
- `vectorStore` — `VectorCollection` metadata and `VectorRecord` rows (SQLite backend only)

The SQLite database itself is also protected by `scripts/db_migrate.ts` (VACUUM INTO snapshot per migration) and existing `bun run db:snapshot` / `db:restore` scripts.

## API / UI

- UI: **Knowledge Center → Vector Health → Backup & Restore**.
- API: `GET /api/knowledge/backup` lists backups; `POST /api/knowledge/backup {"action":"backup"}` creates one; `POST {"action":"restore","filePath":"..."}` restores one.
- Code: `backupKnowledge()`, `restoreKnowledge({filePath | payload})`, `listKnowledgeBackups()`.

## Restore procedure

1. Stop the server (recommended) or ensure no ingestion is running.
2. `POST /api/knowledge/backup {"action":"restore","filePath":"<absolute path from GET /api/knowledge/backup>"}`.
3. Restore upserts documents and chunks by id (idempotent), restores vector records into the SQLite backend (`VECTOR_RESTORE_TARGET_IS_NOT_SQLITE` if a non-SQLite provider is configured), and rebuilds the FTS5 keyword index (`rebuildKeywordIndex()`).
4. Verify with `GET /api/knowledge/health` (`ONLINE`, keyword `inSync: true`) and a search.

## Recovery scenarios

| Scenario | Behaviour |
|---|---|
| Interrupted ingestion (process crash) | Job stays RUNNING; `recoverInterruptedJobs()` (called by health/status) marks it `FAILED / INTERRUPTED_BY_RESTART`; documents stuck in INDEXING are repaired (`INDEXED` if chunks exist else `INDEX_ERROR`). Retry with `retry_job` (stored-document re-index) or re-upload. |
| Embedding model unavailable | Ingestion job `FAILED`, no doc/chunk/vector written; retry after fixing provider. |
| Vector backend unavailable (Qdrant) | Health `OFFLINE`, ingestion `FAILED` with `VECTOR_BACKEND_UNAVAILABLE`, semantic search returns warning instead of results. Restore backend and re-index affected uploads. |
| Partial indexing | `KnowledgeDocument.indexStatus = PARTIAL` (keyword-only when embeddings explicitly disabled) or `INDEX_ERROR`; re-index via API/UI. |
| Model/version change | Run `reindex_all` with `onlyStaleModel: true`; collection `indexVersion` increments; keyword index rebuilt. |
| Deleted document | Document, chunks, vector records and FTS rows removed in one operation (`deleteDocumentCompletely`). |

## Test evidence

`scripts/test_vector_rag.mjs` sections:
- "Failure recovery: interrupted jobs & vector backend unavailable"
- "Backup and restore" (create backup → delete document → restore → search + vector count + FTS sync verified)
- "Delete and re-index consistency"
- "Restart persistence" (fresh child process)
