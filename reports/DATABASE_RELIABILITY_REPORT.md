# Database Reliability Report

**Date:** 2026-12-22

## Tests

- Fresh migration: `DATABASE_URL=file:../db/test-verify.db bun run scripts/db_migrate.ts` → 368 statements applied, integrity ok, foreign_key_check clean, 97.8s.
- Re-run (idempotency): 12 statements applied, 6 FTS preserved, 28 guarded table counts preserved, integrity ok, 5.4s.
- Health check: `bun run db:check` on custom.db → connect ok, journal wal, busy_timeout 15000ms, fts ready, integrity ok, 43 instruments, 90 knowledge chunks, in sync.
- Existing DBs preserved: custom.db (43 instruments, owner present), remediation.db (test owner, paper orders).

## Schema

- Prisma + SQLite. Foreign keys, transactions, WAL journaling.
- FTS5 (knowledge_fts) in sync with KnowledgeChunk.

## Backup

- db_migrate creates backup before migration; empty-DB backup no longer fatal (backupTables >= sourceTables check).

## Concurrency

- Not separately load-tested this session. busy_timeout 15000ms configured.