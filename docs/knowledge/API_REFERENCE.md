# Knowledge / Vector RAG — API Reference

All endpoints require an authenticated owner session (`ownerGuard()` returns 401 when unauthenticated; verified via HTTP: `/api/knowledge/health` → 401 without cookie, 200 with session).

## Existing endpoints (extended)

| Method | Path | Description |
|---|---|---|
| GET | `/api/knowledge/status` | Legacy status: document/chunk/job/permission/collection counts, embedding status, vector status, keyword stats, index-status breakdown, departments |
| GET | `/api/knowledge/collections` | Per-collection documents/chunks/vectors |
| GET | `/api/knowledge/documents?collection=&limit=` | List documents with ACL, index status, embedding metadata, provenance |
| GET | `/api/knowledge/documents?id=<docId>` | Document detail + chunks (chunkNo, pageNo, section, content, hash, tokenCount, embedding model/dim, metadataJson) |
| POST | `/api/knowledge/documents` | Actions: `delete` {id}; `reindex` {id}; `reindex_all` {onlyStaleModel?, collection?, limit?}; `retry_job` {jobId}; default = ingest text document |
| POST | `/api/knowledge/search` | Body: `{q, mode: "hybrid"\|"keyword"\|"semantic", topK, collections?, agentRole?, department?, minScore?, similarityThreshold?, rerank?, filters?, versionAware?}`. Owner call (no agentRole) uses OWNER principal; agentRole uses AGENT permissions. Returns `{results, count, meta, warnings}` |
| POST | `/api/knowledge/search` action=evaluate | Retrieval metrics |
| POST | `/api/knowledge/ingest` | Ingest single text document or batch `{documents: [...]}`. Accepts and forwards `department`, `accessScope`, `ownerKey`, `sourceFile`, `mimeType` |
| GET | `/api/knowledge/jobs?limit=&failed=1` | Ingestion jobs |
| GET | `/api/knowledge/retrieval-activity?limit=` | Retrieval audit log (citationsJson, filtersJson, warningsJson, latencyMs, topK) |
| GET | `/api/knowledge/storage` | Storage usage (documents, chunks, vectors, bytes, DB file size, keyword index) |
| GET/POST | `/api/knowledge/permissions` | List / grant / revoke agent collection permission |
| POST/GET | `/api/knowledge/upload` | **Updated**: multipart `file`, `collection`, `department`, `accessScope` (optional `title`). Runs validate → preserve original → extract → chunk → embed → vector index → keyword index → available. Returns documentId, jobId, status (STORED/DUPLICATE), chunks, vectors, keywords, extraction {format, pages, title}; extraction/ingestion failures return HTTP 422 with code (`CORRUPT_DOCX`, `PDF_NO_TEXT_LAYER`, `VECTOR_INDEX_FAILED`, …). GET lists upload jobs or one by `uploadId` |

## New endpoints

| Method | Path | Description |
|---|---|---|
| GET | `/api/knowledge/health` | Overall health: `state` (ONLINE/DEGRADED), `backend` (sqlite/qdrant), vector status, embedding status, keyword stats, ingestion counts, index status breakdown, storage; runs interrupted-job recovery |
| GET | `/api/knowledge/backup` | List backup files in `data/backups/knowledge/` |
| POST | `/api/knowledge/backup` | `{action: "backup"}` creates a JSON backup; `{action: "restore", filePath}` restores it (path must be an existing local backup file) |
| GET | `/api/knowledge/agent` | List agent retrieval profiles (role, knowledgeRole, department, useCase, policyNote) |
| POST | `/api/knowledge/agent` | `{agentRole, query, topK?, mode?, collections?, filters?}` → `{ok, agentRole, department, results, citations, contextText, flaggedInjection, injectionPatterns, warnings, meta}`. Permissions resolved server-side; client cannot request OWNER scope |

## Function API (`src/lib/knowledge`)

- `ingestDocument(input)`, `ingestBatch(inputs)`, `ingestFileBuffer({filename, buffer, collection, ...})`
- `searchKnowledge(opts)`, `searchKnowledgeDetailed(opts)`
- `retrieveForAgent({agentRole, query, ...})`, `listAgentKnowledgeProfiles()`
- `embedTextsStrict(texts)`, `embeddingStatus()`, `embeddingConfig()`, `embeddingFingerprint()`, `embedLocalOne(text, dim)`, `cosine(a, b)`
- `vectorStatus()`, `ensureVectorCollection()`, `upsertVectors()`, `searchVectorsDetailed()`, `deleteVectors()`, `deleteVectorsByDocument()`, `exportVectorStore()`, `importVectorStore()`, `bumpIndexVersion()`
- `keywordSearch()`, `indexChunkKeyword()`, `deleteDocumentKeyword()`, `keywordIndexStats()`, `rebuildKeywordIndex()`
- `extractDocument({filename, buffer, mimeType?})`, `safeUploadFilename()`, `maxUploadBytes()`
- `buildRetrievedContext(results, opts)`, `scanForPromptInjection(text)`, `sanitizeRetrievedText(text)`
- `reindexDocument(id)`, `reindexAllDocuments(opts)`, `retryIngestionJob(jobId)`, `deleteDocument(id)`, `recoverInterruptedJobs(opts)`
- `backupKnowledge()`, `restoreKnowledge()`, `listKnowledgeBackups()`
- `kisStatus()`, `kisHealth()`, `kisCollections()`, `kisDocuments()`, `getKnowledgeDocument(id)`, `kisStorageUsage()`

## Error codes

`UNKNOWN_COLLECTION`, `INVALID_ACCESS_SCOPE`, `EMPTY_CONTENT`, `NO_CHUNKS`, `EMBEDDING_DISABLED`, `EMBEDDING_FAILED`, `EMBEDDING_DIMENSION_MISMATCH`, `MODEL_UNAVAILABLE`, `VECTOR_INDEX_FAILED`, `VECTOR_BACKEND_UNAVAILABLE`, `VECTOR_DIMENSION_MISMATCH`, `VECTOR_PROVIDER_MISMATCH`, `KEYWORD_INDEX_FAILED`, `UNKNOWN_AGENT`, `INTERRUPTED_BY_RESTART`, `UNSUPPORTED_FORMAT`, `FILE_TOO_LARGE`, `EMPTY_FILE`, `CORRUPT_PDF`, `PDF_NO_TEXT_LAYER`, `CORRUPT_DOCX`, `CORRUPT_XLSX`, `ZIP_*`.
