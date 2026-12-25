# Alpha OS — Disaster Recovery

**Date:** 2026-12-25  
**Phase:** 5

## 1. Recovery Objectives

| Objective | Target |
|---|---|
| **Recovery Time Objective (RTO)** | ≤ 30 minutes (restore DB + restart app) |
| **Recovery Point Objective (RPO)** | ≤ 1 hour of data loss (latest backup may be up to 1 hour old) |
| **Maximum data loss** | Financial records preserved per integrity checks; row counts verified |
| **Maximum downtime** | Depends on backup size; typically 5-10 minutes for DB restore |

## 2. Disaster Scenarios and Recovery Procedures

### 2.1 Scenario A: Database File Corrupted

**Detection**: 
- `/api/health` returns `components.database.status: DOWN` or `DEGRADED`
- `PRAGMA integrity_check` returns non-`ok`
- Application logs error: `integrity_check: not ok`

**Recovery Procedure**:
1. Stop the application
2. Create final diagnostic snapshot (in case restore also fails):
   ```bash
   bun scripts/db_snapshot.ts db/custom.db db/backups/diagnostic-$(date +%Y%m%d-%H%M%S).db
   ```
3. Restore from latest backup:
   ```bash
   bun scripts/db_restore.ts db/backups/latest.db db/custom.db --confirm --allow-overwrite
   ```
4. Verify: `bun run db:check` must return `dbConnect=ok`, `dbIntegrity=ok`
5. Start application: `bun run start`
6. Check: `/api/health` should show `components.database.status: UP`
7. Verify critical financial records (PaperOrder, PaperPosition, PaperTrade counts)

**If restore fails** (backup is also corrupted):
- Try older backup (list with `ls db/backups/`)
- Manual reconstruction from other data sources (not automated)

### 2.2 Scenario B: Database File Deleted

**Detection**:
- Application fails to start
- `DATABASE_URL` points to non-existent file
- Error: `P2003: Cannot connect to database`

**Recovery Procedure**:
1. Check `db/backups/` for latest backup
2. If backup exists, follow Scenario A recovery procedure
3. If no backup exists, options:
   a) **Fresh start**: Run `bun run db:migrate` to create empty schema (data loss for financial records)
   b) **External backup**: Restore from off-device backup (if available)

### 2.3 Scenario C: Entire Host Failure

**Detection**: Hosting provider outage, server unreachable

**Recovery Procedure**:
1. Launch new host (same or different provider)
2. Deploy application code from git: `git pull origin feature/alpha-os-futuristic-frontend`
3. Restore database from off-device backup:
   ```bash
   bun scripts/db_restore.ts /path/to/offdevice-backup.db db/custom.db --confirm --allow-overwrite
   ```
4. Configure environment variables on new host
5. Run migration (should be no-op if schema unchanged): `bun run db:migrate`
6. Start application
7. Verify: `/api/health` reports healthy

### 2.4 Scenario D: Python Engine Failure

**Detection**: `/api/health` shows `components.engine.status: DOWN` or `DEGRADED`

**Recovery Procedure**:
1. Check Python process is running
2. Restart Python engine:
   ```bash
   # CLI mode (no restart needed — per-request)
   # HTTP mode
   cd engine && systemctl restart alpha-os-engine  # or appropriate restart command
   ```
3. Or restart the entire Next.js application (which starts the engine on next request)
4. Verify: `/api/health` reports engine healthy

### 2.5 Scenario E: Scheduler Failure

**Detection**: `/api/health` shows `components.scheduler.status: DOWN` or scheduler logs show errors

**Recovery Procedure**:
1. Restart the Next.js application (which reinitializes the scheduler)
2. Or manually trigger scheduler tick: `curl -s http://127.0.0.1:3000/api/scheduler/tick` (if endpoint exists; otherwise app restart)
3. Verify: `/api/health` shows scheduler UP

## 3. Backup Retention and Rotation

| Backup Type | Retention | Rotation Policy |
|---|---|---|
| Migration auto-backup | Keep all (until manually cleaned) | None — each migration creates one |
| Pre-restore snapshot | Keep all (until cleanup) | None — each restore creates one |
| Manual snapshot | Keep 7 daily + 4 weekly + 3 monthly | Daily → Weekly (every 7th), Weekly → Monthly (every 4th) |
| Off-device backup | Keep 1 full (current) | Overwrite monthly |

### 3.1 Backup Directory Cleanup (Manual)

```bash
# List backups sorted by date, newest first
ls -t db/backups/*.db | head -20

# Remove old backups (keep last 7 daily)
ls -t db/backups/*-*.db | tail -n +8 | xargs rm -f

# Keep at least one backup! Never remove all backups.
# Always verify: ls db/backups/ | wc -l >= 1
```

**Safety rules**:
- Never delete the most recent valid backup
- Always verify a new backup exists before removing old ones
- Keep at least 1 backup at all times

### 3.2 Off-Device Backup Procedure (Manual, Recommended)

```bash
# 1. Create fresh snapshot
bun scripts/db_snapshot.ts db/custom.db db/backups/custom-$(date +%Y%m%d).db

# 2. Copy to off-device storage
cp db/backups/custom-$(date +%Y%m%d).db /path/to/offdevice/alpha-os-$(date +%Y%m%d).db

# 3. Verify off-device backup is readable
#    (can run db_snapshot.ts verify against it, or just check it exists and has size > 0)

# 4. Keep at least 1 off-device backup at all times
```

### 3.3 Backup Verification Schedule

- **After every migration**: Script auto-verifies backup integrity
- **After every restore**: Script auto-verifies integrity + financial records
- **Weekly manual check**: Run `bun run db:check` and verify health endpoint
- **Monthly off-device test**: Restore from off-device backup in disposable location

## 4. Disaster Recovery Documentation Checklist

- [x] Backup method documented (VACUUM INTO via db_snapshot.ts)
- [x] Restore procedure documented (db_restore.ts with --confirm)
- [x] Backup validation documented (integrity_check, table count, size)
- [x] Overwrite protection documented (--allow-overwrite flag)
- [ ] Off-device backup tested (not yet performed)
- [ ] Automated scheduled backup not yet implemented (PARTIAL — manual + migration-backup only)
- [ ] Disaster recovery tested against corrupted DB (restore test completed Dec 25, 2026)
- [ ] RTO/RPO targets defined (RTO ≤ 30 min, RPO ≤ 1 hour)

## 5. Recovery Test Evidence

| Test | Date | Backup Source | Result |
|---|---|---|---|
| Restore from migration backup | 2026-12-25 | db/custom.db → /tmp/test-restore.db | PASS — all 162 tables, integrity=ok, financial records preserved |
| Dry-run (no --confirm) | 2026-12-25 | Same backup | PASS — dry-run shows what would happen, no changes |
| Overwrite protection | 2026-12-25 | Existing destination | PASS — refused without --allow-overwrite |
| Pre-restore snapshot | 2026-12-25 | Existing destination | PASS — snapshot created before overwrite |
| Invalid backup rejection | 2026-12-25 | 15-byte fake file | PASS — correctly rejected before touching destination |

## 6. What Is NOT Covered by DR Plan

- **No automated off-device backup**: Must be performed manually
- **No automated DR testing**: Must be performed manually (restore from backup and verify)
- **No process-level worker restart**: If a worker crashes, the process must be restarted
- **No distributed scheduler**: Cannot safely recover from multiple host failures without manual intervention
- **Data loss beyond backup window**: If the latest backup is corrupted and no older backup exists, data is lost
