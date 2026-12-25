# Alpha OS — Database and Migrations

**Date:** 2026-12-25  
**Phase:** 5  
**Database:** SQLite (via Prisma ORM)

## 1. Current Database Architecture

| Property | Value |
|---|---|
| **Engine** | SQLite 3.35+ (via `@prisma/client` 6.11.1) |
| **Mode** | WAL (Write-Ahead Logging) with `busy_timeout=15000ms` |
| **File** | `db/custom.db` (relative to project root) |
| **ORM** | Prisma 6.11.1 with schema-driven migrations |
| **Concurrency** | SQLite serializes writers; readers access concurrently via WAL |
| **FTS5** | Two FTS5 virtual tables: `knowledge_fts`, `trade_experience_fts` |

## 2. Prisma Schema Overview

**File:** `prisma/schema.prisma`

Key models (extracted from actual schema):

| Model | Key Fields |
|---|---|
| `Instrument` | id, symbol, exchange |
| `PriceBar` | id, instrumentId, timestamp, open, high, low, close, volume |
| `NewsItem` | id, title, content, source |
| `Recommendation` | id, author, content, confidence |
| `CommitteeSession` | id, title, status, votesRequired |
| `OfficeChat` | id, content, authorId |
| `NoticeboardPost` | id, title, content |
| `KnowledgeChunk` | id, content, refType, refId, chunkNo, visibility, dayKey |
| `AgentProfile` | id, role, name, title, department, status, capabilities, permissions, createdAt, updatedAt |
| `Department` | id, seq, label, sign, managerRole, blurb, room |
| `AuditLog` | id, entity, entityId, detailsJson, ts |
| `PaperOrder` | id, symbol, side, quantity, price, status, createdAt |
| `PaperPosition` | id, symbol, side, quantity, avgPrice, unrealizedPnl |
| `PaperTrade` | id, symbol, side, quantity, price, executedAt |
| `RiskConfig` | id, maxDailyLoss, maxPositionSize, emergencyStop |
| `PortfolioSnapshot` | id, timestamp, totalValue, allocation |
| `Setting` | id, key, value |
| `WorkflowRun` | id, status, startedAt, completedAt |

**Guarded tables** (row counts must never decrease across migration — enforced by `scripts/db_migrate.ts`):

```
Instrument, PriceBar, NewsItem, Recommendation, CommitteeSession,
OfficeChat, NoticeboardPost, KnowledgeChunk, AgentProfile, Department,
ManagerMessage, TelegramInbound, MarketQuote, MarketDataSource,
OwnerFinancialProfile, FinanceRecord, AuditLog, Setting, WorkflowRun,
PaperOrder, PaperPosition, PaperTrade, RiskConfig, PortfolioSnapshot
```

## 3. Migration System

### 3.1 Migration Script (`scripts/db_migrate.ts`)

**Status**: VERIFIED — installed and functional.

| Feature | Status |
|---|---|
| Backup before migration | Yes — VACUUM INTO with integrity verification |
| Non-destructive by default | Yes — aborts if destructive changes detected |
| FTS5 table preservation | Yes — never dropped or rebuilt |
| SQLite BUSY retry (5 attempts) | Yes — exponential backoff 150ms → 4s |
| Data-count verification after migration | Yes — guards against row loss |
| Destructive mode (`--allow-destructive`) | Yes — only with explicit flag |
| Auto FTS initialization | Yes — `CREATE VIRTUAL TABLE IF NOT EXISTS` |

### 3.2 Migration Commands (from `package.json`)

| Command | Purpose |
|---|---|
| `bun run db:migrate` | Safe migration (default: non-destructive) |
| `bun run db:migrate --allow-destructive` | Apply destructive changes (data loss!) |
| `bun run db:push` | Alias for `db:migrate` |
| `bun run db:push:force` | Destructive alias |
| `bun run db:generate` | Generate Prisma client from schema |
| `bun run db:check` | Health check via `scripts/db_healthcheck.ts` |

### 3.3 Migration Safety Features (from `scripts/db_migrate.ts`)

1. **Backup**: VACUUM INTO creates consistent snapshot before changes
2. **Verification**: Backup must have integrity_check = ok and all tables
3. **Statement classification**: 
   - FTS tables → SKIPPED (preserved, never touched)
   - Redefine blocks with INSERT..SELECT + RENAME → safe (data preserved)
   - DROP TABLE without data copy → DESTRUCTIVE (aborted unless `--allow-destructive`)
   - Other statements → applied with BUSY retry
4. **Post-migration verification**: integrity_check, foreign_key_check, guarded-table counts

### 3.4 Manual Migration (When Prisma CLI Fails)

When `prisma migrate diff` or `prisma db push` cannot handle the schema:

```bash
# 1. Create backup
bun scripts/db_snapshot.ts db/custom.db db/backups/pre-${date}.db

# 2. Generate raw SQL diff
bunx prisma migrate diff --from-url "file:db/custom.db" --to-schema-datamodel prisma/schema.prisma --script > diff.sql

# 3. Inspect diff.sql for safety
#    - Verify FTS tables are not dropped
#    - Verify guarded tables have INSERT..SELECT data copies
#    - Verify no unexpected DROP TABLE statements

# 4. Apply safely
bun run scripts/db_migrate.ts
# (or with --allow-destructive if you've validated the diff)

# 5. Restore from backup if anything goes wrong
bun scripts/db_restore.ts db/backups/pre-*.db db/custom.db --confirm --allow-overwrite
```

## 4. Backup and Restore

### 4.1 Snapshot (`scripts/db_snapshot.ts`)

```bash
# Create consistent VACUUM INTO snapshot
bun scripts/db_snapshot.ts db/custom.db db/backups/custom-2026-12-25-15-30-00.db

# Result: standalone, consistent SQLite file with all tables + WAL merged
```

### 4.2 Restore (`scripts/db_restore.ts`)

```bash
# Dry-run (recommended first step)
bun scripts/db_restore.ts db/backups/custom-2026-12-25-15-30-00.db db/custom.db

# Execute after confirming
bun scripts/db_restore.ts db/backups/custom-2026-12-25-15-30-00.db db/custom.db --confirm --allow-overwrite
```

### 4.3 Restore Safety Features (from `scripts/db_restore.ts`)

1. **Backup validation**: file exists, size > 4096 bytes, readable SQLite, `PRAGMA integrity_check = ok`
2. **Pre-restore snapshot**: if destination has data, creates snapshot in `db/backups/pre-restore-*.db`
3. **Atomic copy**: temp file + rename prevents partial write corruption
4. **Post-restore integrity checks**: integrity_check + foreign_key_check + guarded-table counts
5. **Financial record verification**: counts for PaperOrder, PaperPosition, PaperTrade, etc.

## 5. Database Health Checks

### 5.1 `scripts/db_healthcheck.ts`

```bash
bun run db:check
```

Output (example):

```
dbConnect=ok
dbJournal=wal
dbBusyTimeoutMs=15000
dbFts=ready
instruments=43
knowledgeChunks=44
knowledgeInSync=true
databaseUrl=file:../db/custom.db
```

### 5.2 Health Check Output Fields

| Key | Meaning |
|---|---|
| `dbConnect=ok` / `dbConnect=failed` | Connection without error |
| `dbJournal=wal` / `journal=delete` | WAL mode active |
| `dbBusyTimeoutMs=15000` | Lock wait timeout |
| `dbFts=ready` / `missing` | knowledge_fts present and in sync |
| `instruments=N` | Row count from Instrument table |
| `knowledgeChunks=N` | Row count from KnowledgeChunk |
| `knowledgeInSync=true/false` | FTS rows match KnowledgeChunk count |
| `databaseUrl=...` | Current DSN |

### 5.3 `PRAGMA` Checks (internal)

- `PRAGMA integrity_check` → must return `ok`
- `PRAGMA journal_mode` → must return `wal`
- `PRAGMA busy_timeout` → must be >= 15000
- `PRAGMA foreign_key_check` → must return 0 violations
- `PRAGMA quick_check` → must return `ok`

## 6. Data-Loss Risk Assessment

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| `prisma db push` destroys FTS tables | High (by design) | Total loss of knowledge search | **Use `scripts/db_migrate.ts` instead** — it skips FTS tables |
| `VACUUM INTO` fails (disk full) | Medium | Incomplete backup | Ensure 2× DB size free space before running |
| Destructive migration with `--allow-destructive` | Medium | All data loss | Never use unless absolutely required; always backup first |
| Concurrent writers causing `SQLITE_BUSY` | Medium | Failed writes, retries | `busy_timeout=15000ms`; exponential backoff in migration script |
| Orphaned WAL/SHM files | Low | Database file corruption | `VACUUM INTO` merges WAL; `PRAGMA wal_checkpoint(TRUNCATE)` |

## 7. Migration History

| Commit | Description |
|---|---|
| Initial schema | Core models (Instrument, PriceBar, NewsItem, etc.) |
| Boss integration | Added Boss*, TelegramInbound, RiskConfig, PortfolioSnapshot |
| Phase 2 (685c98e) | Expanded overview API, added controls/reconcile/pnl routes |
| Phase 4 (d65874f) | AgentRegistry, AgentPermission, Department models added |
| Current | Phase 5 infrastructure docs |
