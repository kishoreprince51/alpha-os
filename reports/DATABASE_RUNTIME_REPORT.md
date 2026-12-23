# Database Runtime Report

**Date:** 2026-12-22

## Status

- **Prisma + SQLite:** connected, WAL journal, busy_timeout 15000ms, integrity ok.
- **Migration (fresh):** 368 statements applied, integrity ok, 97.8s.
- **Migration (rerun):** 12 statements, 6 FTS preserved, 28 guarded table counts preserved, integrity ok, 5.4s.
- **FTS5:** knowledge_fts in sync with KnowledgeChunk (90 chunks).
- **Existing DBs preserved:** custom.db (43 instruments, owner present), remediation.db (test owner, paper orders).
- **Backup:** db_migrate creates backup; empty-DB backup non-fatal (backupTables >= sourceTables check).

## Commands

- `DATABASE_URL=file:../db/custom.db bun run db:check` → connect ok, integrity ok.
- `DATABASE_URL=file:../db/test-verify.db bun run scripts/db_migrate.ts` → 368 stmts, integrity ok.
- Re-run same → 12 stmts, integrity ok.