# Knowledge / Vector RAG — Database Schema & Migrations

Source: `prisma/schema.prisma`. SQLite database, Prisma provider `sqlite`. Existing tables are preserved; all changes are additive.

## Changed models

### `KnowledgeDocument` (new columns, defaults keep legacy rows valid)
| Column | Type | Purpose |
|---|---|---|
| `department` | String default `"GENERAL"` | Owning department (department-aware retrieval) |
| `accessScope` | String default `"OFFICE"` | `OWNER` \| `DEPARTMENT` \| `OFFICE` |
| `ownerKey` | String default `"OWNER"` | Tenant isolation for owner reads |
| `sourceFile` | String? | Original upload filename |
| `mimeType` | String? | Detected MIME type |
| `pageCount` | Int default 0 | Extracted pages/sheets/sections |
| `indexStatus` | String default `"INDEXED"` | `PENDING` \| `INDEXING` \| `INDEXED` \| `PARTIAL` \| `FAILED` \| `INDEX_ERROR` |
| `embeddingVersion` | String default `""` | Embedding model version |
| `embeddingDim` | Int default 0 | Embedding dimension |
| `keywordIndexed` | Boolean default false | FTS5 keyword index synced |

New indexes: `department`, `accessScope`.

### `KnowledgeChunkK` (new columns)
`pageNo Int?`, `section String?`, `tokenCount Int default 0`, `embeddingModel String default ""`, `embeddingDim Int default 0`; index on `pageNo`. Full provenance is also stored in `metadataJson` (documentId, chunkId, sourceFile/sourceUrl, pageNo, section, category, department, accessScope, ownerKey, timestamp, contentHash, embeddingModel/version/dim, validationStatus, trustLevel, version, indexStatus, title).

### `KnowledgeIngestionJob` (new columns)
`documentId String?`, `uploadId String?`, `sourceFile String?`, `progress Int default 0`, `attempts Int default 1`; index on `documentId`.

### `KnowledgeRetrievalLog` (new columns)
`filtersJson String default "{}"`, `citationsJson String default "[]"`, `topK Int default 0`, `latencyMs Int default 0`, `warningsJson String default "[]"`.

## New models

### `VectorCollection`
`id`, `name` (unique), `provider` (`sqlite` \| `qdrant`), `dimensions`, `distance` (default `cosine`), `embeddingModel`, `embeddingVersion`, `indexVersion` (default 1), `pointCount`, `status` (`ONLINE` \| `DEGRADED` \| `OFFLINE` \| `INDEX_ERROR` \| `UNKNOWN`), `lastHealthAt`, `lastError`, timestamps.

### `VectorRecord`
`id`, `collection`, `namespace` (KIS collection name), `chunkId` (unique), `documentId`, `vectorJson`, `dimensions`, `embeddingModel`, `embeddingVersion`, `metadataJson`, `createdAt`. Indexes: `collection`, `namespace`, `documentId`.

## FTS5 virtual table (not in Prisma; created at bootstrap)
`knowledge_chunks_fts(content, chunk_id UNINDEXED, document_id UNINDEXED, collection UNINDEXED, department UNINDEXED, tokenize='porter unicode61')` — created by `ensureChunkFts()` (`src/lib/knowledge/keyword.ts`). Shadow tables are registered in `scripts/db_migrate.ts` FTS_TABLES so migrations never drop them.

Pre-existing office-memory FTS table: `knowledge_fts` (unchanged).

## Migration workflow

1. Edit `prisma/schema.prisma`.
2. `bunx prisma generate`.
3. `bun run scripts/db_migrate.ts` (safe runner: backs up DB, applies only additive SQL, preserves FTS tables, refuses destructive changes, verifies integrity and row counts).
4. `bun run scripts/db_migrate.ts --db file:../db/test-rag.db` for isolated tests.

Evidence:
- Dev DB migration: `[migrate] RESULT: OK — 66 statement(s) applied, 12 FTS statement(s) preserved, all 34 guarded table counts preserved, integrity ok`.
- Fresh test DB: `435 statement(s) applied`, `integrity ok`.
- `scripts/test_vector_rag.mjs` verifies the resulting schema through real Prisma operations (documents, chunks, vector records, jobs, logs, vector collections).
