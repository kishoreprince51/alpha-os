# Windows Local Setup — Vector RAG

Default operation needs **no external service, no Docker and no paid API**. The local SQLite vector backend and the `local-hash-v1` embedding model run inside the Alpha OS Node/Bun process.

## 1. Requirements

- Windows 10/11 (x64), Node.js 20+ / Bun, Python 3.11+ (for the trading engine), Git.
- ~500 MB disk headroom for `node_modules` and the SQLite DB (vector storage adds ~60 KB per chunk with 384-dim JSON vectors).

## 2. Install and configure

```powershell
# from the Alpha OS folder
bun install --frozen-lockfile
bunx prisma generate
Copy-Item .env.example .env   # edit DATABASE_URL / AUTH_SESSION_SECRET / OWNER_SETUP_TOKEN
bun run db:migrate            # safe additive migration + backup
bun run seed
bun run dev                   # http://127.0.0.1:3000
```

`.env` defaults relevant to retrieval:

```env
# Zero-service defaults (leave unset to use them)
# ALPHA_EMBEDDING_PROVIDER=local
# ALPHA_EMBEDDING_MODEL=local-hash-v1
# ALPHA_EMBEDDING_DIM=384
# ALPHA_VECTOR_PROVIDER=sqlite
# ALPHA_VECTOR_DB_COLLECTION=alpha_knowledge
# ALPHA_CHUNK_SIZE=900
# ALPHA_CHUNK_OVERLAP=120
# ALPHA_RERANK_ENABLED=true
# ALPHA_MAX_UPLOAD_BYTES=52428800
```

Open **AI Office → Knowledge Center**. The **Vector Health** tab should show `ONLINE`, backend `SQLITE`, embedding `LOCAL / local-hash-v1`.

## 3. Optional: Ollama local embeddings (better semantic quality, still ₹0)

1. Install Ollama for Windows from https://ollama.com/download and start it.
2. Pull an embedding model, e.g. `ollama pull qwen3-embedding:0.6b` (1024 dims) or `ollama pull nomic-embed-text` (768 dims — set `ALPHA_EMBEDDING_DIM=768`).
3. Set in `.env`:

```env
ALPHA_EMBEDDING_PROVIDER=ollama
ALPHA_EMBEDDING_URL=http://127.0.0.1:11434
ALPHA_EMBEDDING_MODEL=qwen3-embedding:0.6b
ALPHA_EMBEDDING_DIM=1024
```

4. Restart Alpha OS. Existing documents keep their old model metadata; run **Vector Health → Re-index stale models** (or `POST /api/knowledge/documents {"action":"reindex_all","onlyStaleModel":true}`). The vector collection dimension is validated: switching models with a different dimension requires a fresh collection or resetting the vector collection (documents are re-embedded from their stored content).

If Ollama is selected but not running or the model is missing, the UI shows `OFFLINE` or `MODEL_UNAVAILABLE`; ingestion fails explicitly and never invents vectors.

## 4. Optional: Qdrant vector backend

Install Qdrant locally (Docker or Windows binary) only if the corpus is large:

```env
ALPHA_VECTOR_PROVIDER=qdrant
ALPHA_VECTOR_DB_URL=http://127.0.0.1:6333
# ALPHA_VECTOR_DB_KEY=
ALPHA_VECTOR_DB_COLLECTION=alpha_knowledge
```

The Qdrant collection is created on first ingest with the embedding dimension. If Qdrant is unreachable, health reports `OFFLINE`; ingestion fails with `VECTOR_BACKEND_UNAVAILABLE`; the system never silently falls back to SQLite while Qdrant is configured.

## 5. Low-memory Windows tips

- Use the defaults (SQLite + local embeddings) — no background services.
- Keep uploads under 50 MB (default limit); extraction and embedding run in batches (`ALPHA_EMBEDDING_BATCH=16`, lower to 8 on very low-memory hosts).
- Re-index large collections in smaller slices with `POST /api/knowledge/documents {"action":"reindex_all","collection":"...","limit":50}`.
- Backup before migrations: `bun run db:migrate` already creates a VACUUM INTO snapshot in `db/backups/`; knowledge backups are separate (see [BACKUP_AND_RECOVERY.md](BACKUP_AND_RECOVERY.md)).

## 6. Desktop build note

The Tauri desktop shell's `frontendDist` setting is a separate, pre-existing item and was not changed by this work. Use the browser at `http://127.0.0.1:3000` for local Windows operation.

## 7. Verification on Windows

```powershell
bunx tsc --noEmit
bun run build
bun run test:knowledge
bun run test:rag
bun run scripts/db_migrate.ts
```

Note: `test:rag` uses `rm -f` in the package script; on PowerShell use Git Bash, WSL, or run the underlying commands manually with `Remove-Item`. The runtime application itself has no POSIX-only dependency in the new modules (uses `node:path`, `node:fs`, `node:zlib`).
