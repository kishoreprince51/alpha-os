# Alpha OS — Backup and Restore

**Date:** 2026-12-25  
**Phase:** 5

## 1. What Must Be Backed Up

| Data | Location | Backup Method | Criticality |
|---|---|---|---|
| Primary database (all tables) | `db/custom.db` + WAL/SHM | `scripts/db_snapshot.ts` (VACUUM INTO) | **Critical** — financial records, agent state, knowledge base |
| Migration/restore snapshots | `db/backups/*.db` | Manual copy to off-device storage | High — recovery points |
| Environment configuration | `.env` (NOT committed) | Manual (secure) | High — secrets, tokens |
| Application reports/exports | `reports/` (if any) | Manual | Medium |

**Do NOT back up:**
- `.next/` (build output, rebuildable)
- `node_modules/` (dependencies, reinstallable)
- `__pycache__/` (Python bytecode, regenerable)
- `db/test-*.db` (test databases)
- `server.log` (runtime log, non-critical)

## 2. Backup Methods

### 2.1 Manual Snapshot (On-Demand)

```bash
bun scripts/db_snapshot.ts db/custom.db db/backups/custom-$(date +%Y%m%d-%H%M%S).db
```

**Verification**: Script checks destination is readable SQLite with >= 5 tables and size >= 4096 bytes.

### 2.2 Migration Auto-Backup

`scripts/db_migrate.ts` automatically creates a backup in `db/backups/custom-YYYY-MM-DD-HH-MM-SS.db` before applying any changes. This backup is verified (readable SQLite, all tables present, size >= 4096 bytes).

### 2.3 Scheduled Backup (Not Yet Implemented)

**Status**: PARTIAL — scheduled backup job is not yet wired into `scripts/office/scheduler.ts`. The manual and migration-backup paths are fully functional.

**Recommended implementation** (for future work):
- Add a cron job in the scheduler that runs `scripts/db_snapshot.ts` daily at 2:00 AM IST
- Store backups in a configurable directory (`BACKUP_DIR` env var, default `db/backups/`)
- Retention: keep last 7 daily + 4 weekly + 3 monthly backups
- Alert on failure via Telegram or health check

## 3. Restore Procedure

### 3.1 Dry-Run (Always First)

```bash
bun scripts/db_restore.ts <backup-file> db/custom.db
```

Output shows:
- Backup validation (tables, size, integrity)
- Destination status (exists, size, tables, integrity)
- What would happen (dry-run, no changes)

### 3.2 Execute Restore

```bash
bun scripts/db_restore.ts <backup-file> db/custom.db --confirm --allow-overwrite
```

### 3.3 What Happens During Restore

1. **Backup validation**: file exists, size >= 4096, readable SQLite, `PRAGMA integrity_check = ok`, >= 5 tables
2. **Guarded-table counts**: records row counts for PaperOrder, PaperPosition, PaperTrade, PortfolioSnapshot, RiskConfig, AuditLog, KnowledgeChunk, Instrument, PriceBar, NewsItem, etc.
3. **Destination inspection**: size, tables, integrity
4. **Overwrite protection**: refuses if destination has data without `--allow-overwrite`
5. **Pre-restore snapshot**: creates `db/backups/pre-restore-YYYY-MM-DD-HH-MM-SS.db` (if destination has data)
6. **Atomic copy**: temp file + rename prevents partial writes
7. **Post-restore verification**: integrity_check, foreign_key_check, guarded-table counts
8. **Financial record verification**: compares restored counts against backup counts

### 3.4 Post-Restore Checklist

- [ ] `bun run db:check` passes (dbConnect=ok, dbJournal=wal, dbIntegrity=ok)
- [ ] `/api/health` returns `status: UP` or `DEGRADED`
- [ ] Critical financial records verified (guarded-table counts match backup)
- [ ] Application starts and serves requests
- [ ] Scheduler is running (check health endpoint)

## 4. Backup Verification

### 4.1 Integrity Check

Every backup (snapshot or migration) is verified with:
- `PRAGMA integrity_check` → must return `ok`
- Table count >= 5 application tables
- File size >= 4096 bytes
- Readable via PrismaClient connection

### 4.2 Restore Test (Performed)

**Test date**: 2026-12-25  
**Backup**: `db/custom.db` → `/tmp/test-backup.db` (9104 KB, 162 tables)  
**Restore**: `/tmp/test-backup.db` → `/tmp/test-restore.db`  
**Result**: OK — integrity_check=ok, foreign_key_check=clean, all 162 tables restored, guarded-table counts match backup  
**Financial records**: AuditLog=307, KnowledgeChunk=44, Instrument=43, PriceBar=27800, NewsItem=60, RiskConfig=1, OwnerFinancialProfile=1, Setting=4 — all preserved

### 4.3 Invalid Backup Rejection Test

**Test**: Supplied a 15-byte non-SQLite file as backup  
**Result**: FATAL — "backup file too small (15 bytes)" — correctly rejected before touching destination

### 4.4 Overwrite Protection Test

**Test**: Attempted restore to existing destination without `--allow-overwrite`  
**Result**: REFUSED — "destination has existing data (>4096 bytes)" — correctly refused

## 5. Off-Device Backup

**Status**: NOT IMPLEMENTED — no automated off-device backup exists.

**Manual procedure** (recommended):
1. Create snapshot: `bun scripts/db_snapshot.ts db/custom.db db/backups/custom-$(date +%Y%m%d).db`
2. Copy `db/backups/` to external storage (USB, cloud drive, etc.)
3. Verify copied file is readable SQLite

**Recommended future work**: Automated cloud backup via rclone or similar, with encryption at rest.

## 6. Retention Policy

| Backup Type | Retention | Location |
|---|---|---|
| Migration auto-backup | Keep all (manual cleanup) | `db/backups/custom-*.db` |
| Pre-restore snapshot | Keep all (manual cleanup) | `db/backups/pre-restore-*.db` |
| Manual snapshot | Operator-managed | `db/backups/` |
| Test databases | Delete after test | `db/test-*.db` |

**Cleanup command** (manual, with confirmation):
```bash
# List backup sizes
ls -lh db/backups/

# Remove old backups (keep last 5)
ls -t db/backups/*.db | tail -n +6 | xargs rm -f
```

**Safety rule**: Never delete the most recent valid backup. Always verify a new backup exists before removing old ones.

## 7. Disaster Recovery Scenarios

### 7.1 Database File Corrupted

1. Stop the application
2. Restore from latest backup: `bun scripts/db_restore.ts db/backups/<latest>.db db/custom.db --confirm --allow-overwrite`
3. Verify: `bun run db:check`
4. Start application

### 7.2 Database File Deleted

1. Restore from off-device backup (if available) or from `db/backups/`
2. If no backup exists: run `bun run db:migrate` to create fresh schema (data is lost)
3. Re-seed if needed: `bun run db:seed`

### 7.3 Hosting Provider Failure

1. Restore database from off-device backup to new host
2. Deploy application code from git
3. Configure environment variables
4. Run `bun run db:migrate` (should be no-op if schema matches)
5. Start application

## 8. Backup Integrity Test Evidence

| Test | Date | Result | Evidence |
|---|---|---|---|
| Snapshot creation | 2026-12-25 | PASS | 162 tables, 9104 KB, readable SQLite |
| Restore (dry-run) | 2026-12-25 | PASS | Backup validated, destination inspected, no changes |
| Restore (execute) | 2026-12-25 | PASS | 162 tables restored, integrity=ok, FK clean |
| Restore (overwrite) | 2026-12-25 | PASS | Pre-restore snapshot created, counts match |
| Invalid backup rejection | 2026-12-25 | PASS | 15-byte file rejected before touching destination |
| Overwrite protection | 2026-12-25 | PASS | Refused without `--allow-overwrite` |
