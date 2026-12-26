# Integration Provenance Register — Vector RAG

This register records exactly what was implemented, which dependencies/versions are used, and what was NOT integrated from third-party repositories.

## Implemented in this repository (first-party)

| Component | File(s) | Provenance |
|---|---|---|
| Provider-independent vector store | `src/lib/knowledge/vectorstore.ts` | Written in this task. SQLite backend uses Prisma `VectorCollection` / `VectorRecord`. Qdrant backend is a direct HTTP implementation of the Qdrant REST API (`/collections/.../points`, `/points/search`, `/points/delete`) — no Qdrant client library or Qdrant source code was imported. |
| Local embeddings | `src/lib/knowledge/embeddings.ts` | First-party deterministic feature-hashing model `local-hash-v1` (no third-party model weights). Ollama/OpenAI-compatible providers use plain HTTP `fetch` against the documented endpoints; no SDK added. |
| Extraction | `src/lib/knowledge/extract.ts` | First-party PDF text-layer parser and ZIP/OOXML reader using Node built-ins (`node:zlib`, `Buffer`). No pdf-parse/mammoth/xlsx package added. |
| Keyword index | `src/lib/knowledge/keyword.ts` | SQLite FTS5 (built into the SQLite engine used by Prisma). |
| Ingestion / chunking / jobs / recovery | `src/lib/knowledge/ingestion.ts` | First-party, extends existing KIS modules. |
| Hybrid retrieval / ACL | `src/lib/knowledge/retrieval.ts`, `permissions.ts`, `collections.ts` | First-party, extends existing KIS modules. |
| Prompt-injection handling | `src/lib/knowledge/context.ts` | First-party pattern scanner + delimited untrusted-data context builder. |
| Agent retrieval service | `src/lib/knowledge/agents.ts` | First-party; wired into `src/lib/office/ceo.ts` and `src/lib/communication/index.ts`. |
| Backup / restore | `src/lib/knowledge/backup.ts` | First-party JSON backup of DB rows + vector records. |
| Frontend | `src/components/knowledge/knowledge-center.tsx` | Extended existing component. |
| API routes | `src/app/api/knowledge/*` | New: `health`, `backup`, `agent`, document detail via `documents?id=`; updated: `upload`, `search`, `documents`. |

## Dependency versions (from `package.json` / lockfile)

| Dependency | Version | Use |
|---|---|---|
| `next` | 16.5.0 | App framework / API routes |
| `react` / `react-dom` | 19.x | Frontend |
| `prisma` / `@prisma/client` | ^6.11.1 | SQLite ORM and schema |
| `zod` | ^4.6.7 | Existing validation utilities |
| SQLite (Prisma engine) | bundled with Prisma 6.11.1 | Persistent DB + FTS5 |
| Node built-ins | `node:zlib`, `node:fs`, `node:path`, `node:crypto` | Extraction, backup, hashing |
| Runtime for tests | Bun 1.3.14, Node 24.3.0, Python 3.11 + Playwright (E2E) | Verification |

No new npm or Python packages were added for this subsystem.

## Studied but NOT integrated

| Source | Status | Note |
|---|---|---|
| Qdrant (https://github.com/qdrant/qdrant) | Not installed, not vendored | Only its public HTTP API contract is used by the optional adapter. No Qdrant binary/source is included. |
| Ollama (https://github.com/ollama/ollama) | Not installed in this environment | Optional provider implemented via HTTP API (`/api/embed`, `/api/embeddings`, `/api/tags`). Model weights are not bundled. |
| pgvector | Not used | No PostgreSQL deployment in Alpha OS; evaluated and rejected. |
| `qwen3-embedding:0.6b` | Not present on this host | Documented as optional local model for Windows setup. Default `local-hash-v1` is used and clearly labelled. |
| Third-party RAG frameworks (LangChain/LlamaIndex/etc.) | Not used | No code copied or integrated. |

## Existing Alpha OS modules reused (not duplicated)

`src/lib/db.ts`, `src/lib/auth.ts` (`ownerGuard`), `src/lib/knowledge/{books,trading,relations,index}.ts`, `src/lib/upload/index.ts`, `src/lib/documentation/index.ts` (`createSource`, `setComplianceStatus`), `src/lib/office/knowledge.ts` (separate office-memory FTS — preserved), `src/lib/communication/index.ts`, `src/lib/office/ceo.ts`, `scripts/db_migrate.ts` (extended FTS table list).
