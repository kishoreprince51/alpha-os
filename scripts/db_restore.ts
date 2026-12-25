/**
 * SAFE DATABASE RESTORE — restores Alpha OS database from a verified backup.
 *
 * This is the inverse of scripts/db_snapshot.ts and the backup step in
 * scripts/db_migrate.ts. It is the only sanctioned way to replace a live
 * database with a backup copy.
 *
 * SAFETY GUARANTEES:
 *   1. Validates the backup file before touching the destination:
 *        - file exists, non-trivial size, readable SQLite
 *        - PRAGMA integrity_check = ok
 *        - has the expected table count (>= 5 application tables)
 *   2. Confirms the destination and current application state:
 *        - prints destination path, current file size, table count
 *        - requires explicit --confirm flag (no implicit overwrite)
 *   3. Prevents accidental overwrite of valuable current data:
 *        - by default, refuses to overwrite if the destination exists and is
 *          non-trivial (> 4096 bytes); requires --allow-overwrite to proceed
 *        - creates a pre-restore snapshot of the current database before
 *          replacing it (so a botched restore is itself recoverable)
 *   4. Restores the required data:
 *        - copies the backup file to the destination atomically (via temp file
 *          + rename) so a partial write cannot corrupt the destination
 *   5. Runs database integrity checks after restore:
 *        - PRAGMA integrity_check, foreign_key_check
 *   6. Verifies critical financial records:
 *        - counts for guarded tables (PaperOrder, PaperPosition, PaperTrade,
 *          PaperAccount, RiskConfig, PortfolioSnapshot, AuditLog, etc.)
 *        - reports counts so the operator can compare against expected values
 *   7. Produces an auditable restore result (exit code + structured output).
 *
 * Usage:
 *   bun run scripts/db_restore.ts <backupFile> <destinationDb> [--confirm] [--allow-overwrite]
 *
 *   --confirm         Required to actually perform the restore.
 *   --allow-overwrite  Required when destination already has data.
 *
 * Exit codes: 0 = OK · 1 = failure · 2 = usage/confirmation error
 */
import { execFileSync } from "node:child_process";
import { existsSync, statSync, copyFileSync, renameSync, unlinkSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

/* ── .env loader ─────────────────────────────────────────────────────── */
(function loadEnvFile(): void {
  const envPath = path.join(import.meta.dir, "..", ".env");
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let val = m[2];
    const q = val.match(/^([\"'])([\s\S]*)\1$/);
    if (q) val = q[2];
    if (process.env[m[1]] === undefined) process.env[m[1]] = val;
  }
})();

const argv = process.argv.slice(2);
const positional = argv.filter((a) => !a.startsWith("--"));
const CONFIRM = argv.includes("--confirm");
const ALLOW_OVERWRITE = argv.includes("--allow-overwrite");

if (positional.length < 2) {
  console.error("usage: bun run scripts/db_restore.ts <backupFile> <destinationDb> [--confirm] [--allow-overwrite]");
  console.error("");
  console.error("  --confirm         Required to actually perform the restore.");
  console.error("  --allow-overwrite  Required when destination already has data (>4096 bytes).");
  process.exit(2);
}

const backupArg = positional[0];
const destArg = positional[1];
const backupPath = path.resolve(backupArg);
const destPath = path.resolve(destArg);

const GUARDED_TABLES = [
  "PaperOrder", "PaperPosition", "PaperTrade", "PortfolioSnapshot",
  "RiskConfig", "AuditLog", "KnowledgeChunk", "Instrument", "PriceBar",
  "NewsItem", "Recommendation", "CommitteeSession", "OfficeChat",
  "NoticeboardPost", "AgentProfile", "Department", "ManagerMessage",
  "TelegramInbound", "MarketQuote", "MarketDataSource",
  "OwnerFinancialProfile", "FinanceRecord", "Setting", "WorkflowRun",
];

function log(msg: string) { console.log(msg); }
function warn(msg: string) { console.warn(msg); }
function err(msg: string) { console.error(msg); }

async function main(): Promise<number> {
  const t0 = Date.now();
  log("════════════════════════════════════════════════════════════════");
  log("  Project Alpha OS — safe database restore");
  log(`  backup : ${backupPath}`);
  log(`  dest   : ${destPath}`);
  log(`  confirm: ${CONFIRM ? "YES" : "NO (dry-run)"}`);
  log("════════════════════════════════════════════════════════════════");

  // ── 1. Validate backup file ──────────────────────────────────────────
  if (!existsSync(backupPath)) {
    err(`[restore] FATAL: backup file not found: ${backupPath}`);
    return 1;
  }
  const backupSize = statSync(backupPath).size;
  if (backupSize < 4096) {
    err(`[restore] FATAL: backup file too small (${backupSize} bytes) — not a valid SQLite database`);
    return 1;
  }

  const { PrismaClient } = await import("@prisma/client");

  // Verify backup is readable SQLite with integrity_check = ok
  let backupTables = 0;
  let backupIntegrity = "unknown";
  try {
    const probe = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${backupPath}?mode=ro` } } });
    const ic = await probe.$queryRawUnsafe<any[]>("PRAGMA integrity_check;");
    backupIntegrity = String(ic?.[0]?.integrity_check ?? ic?.[0]?.[0] ?? "unknown");
    const tc = await probe.$queryRawUnsafe<any[]>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
    backupTables = Number(tc?.[0]?.n ?? 0);
    await probe.$disconnect();
  } catch (e: any) {
    err(`[restore] FATAL: backup file is not a readable SQLite database: ${String(e?.message ?? e).split("\n")[0]}`);
    return 1;
  }

  if (backupIntegrity !== "ok") {
    err(`[restore] FATAL: backup integrity_check = ${backupIntegrity} (expected 'ok')`);
    return 1;
  }
  if (backupTables < 5) {
    err(`[restore] FATAL: backup has only ${backupTables} tables (expected >= 5)`);
    return 1;
  }
  log(`[restore] backup validated: ${backupTables} tables, ${(backupSize / 1024).toFixed(0)} KB, integrity=${backupIntegrity}`);

  // Get backup row counts for guarded tables
  const backupCounts: Record<string, number> = {};
  try {
    const probe = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${backupPath}?mode=ro` } } });
    const rows = await probe.$queryRawUnsafe<any[]>("SELECT name FROM sqlite_master WHERE type='table'");
    const names = new Set(rows.map((r: any) => String(r.name)));
    for (const t of GUARDED_TABLES) {
      if (!names.has(t)) continue;
      try {
        const c = await probe.$queryRawUnsafe<any[]>(`SELECT COUNT(*) AS n FROM "${t}"`);
        backupCounts[t] = Number(c?.[0]?.n ?? 0);
      } catch { /* skip */ }
    }
    await probe.$disconnect();
  } catch { /* non-fatal */ }

  if (Object.keys(backupCounts).length > 0) {
    log(`[restore] backup guarded-table counts: ${Object.entries(backupCounts).map(([k, v]) => `${k}=${v}`).join(", ")}`);
  }

  // ── 2. Inspect destination ───────────────────────────────────────────
  const destExists = existsSync(destPath);
  let destSize = 0;
  let destTables = 0;
  let destIntegrity = "n/a";
  if (destExists) {
    destSize = statSync(destPath).size;
    if (destSize >= 4096) {
      try {
        const probe = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${destPath}?mode=ro` } } });
        const ic = await probe.$queryRawUnsafe<any[]>("PRAGMA integrity_check;");
        destIntegrity = String(ic?.[0]?.integrity_check ?? ic?.[0]?.[0] ?? "unknown");
        const tc = await probe.$queryRawUnsafe<any[]>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
        destTables = Number(tc?.[0]?.n ?? 0);
        await probe.$disconnect();
      } catch (e: any) {
        warn(`[restore] destination database unreadable: ${String(e?.message ?? e).split("\n")[0]}`);
      }
    }
  }
  log(`[restore] destination: exists=${destExists}, size=${destSize} bytes, tables=${destTables}, integrity=${destIntegrity}`);

  // ── 3. Safety checks ─────────────────────────────────────────────────
  if (destExists && destSize > 4096 && !ALLOW_OVERWRITE) {
    err("[restore] REFUSED: destination has existing data (>4096 bytes).");
    err("[restore] Pass --allow-overwrite to replace it (a pre-restore snapshot will be created first).");
    return 2;
  }

  if (!CONFIRM) {
    log("");
    log("[restore] DRY RUN — no changes made. Re-run with --confirm to perform the restore.");
    if (destExists && destSize > 4096) {
      log("[restore] (also pass --allow-overwrite since the destination has data)");
    }
    return 0;
  }

  // ── 4. Pre-restore snapshot of current destination ────────────────────
  if (destExists && destSize >= 4096) {
    const snapDir = path.join(path.dirname(destPath), "backups");
    mkdirSync(snapDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
    const snapPath = path.join(snapDir, `pre-restore-${stamp}.db`);
    try {
      const db = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${destPath}?mode=ro` } } });
      await db.$executeRawUnsafe(`VACUUM INTO '${snapPath.replace(/'/g, "''")}'`);
      await db.$disconnect();
      const snapSize = statSync(snapPath).size;
      log(`[restore] pre-restore snapshot created: ${path.relative(process.cwd(), snapPath)} (${(snapSize / 1024).toFixed(0)} KB)`);
    } catch (e: any) {
      err(`[restore] FATAL: could not create pre-restore snapshot: ${String(e?.message ?? e).split("\n")[0]}`);
      err("[restore] Aborting restore to avoid data loss.");
      return 1;
    }
  }

  // ── 5. Perform restore (atomic copy via temp file + rename) ──────────
  const tmpPath = destPath + ".restore-tmp";
  try {
    if (existsSync(tmpPath)) unlinkSync(tmpPath);
    copyFileSync(backupPath, tmpPath);
    // Verify the temp copy
    const probe = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${tmpPath}?mode=ro` } } });
    const ic = await probe.$queryRawUnsafe<any[]>("PRAGMA integrity_check;");
    const integrity = String(ic?.[0]?.integrity_check ?? ic?.[0]?.[0] ?? "unknown");
    await probe.$disconnect();
    if (integrity !== "ok") {
      throw new Error(`temp copy integrity_check = ${integrity}`);
    }
    // Atomic rename
    if (destExists) {
      // On Windows, rename over existing file may fail; remove first
      try { unlinkSync(destPath); } catch { /* may not exist */ }
    }
    renameSync(tmpPath, destPath);
    log(`[restore] database restored: ${destPath}`);
  } catch (e: any) {
    // Clean up temp file
    try { if (existsSync(tmpPath)) unlinkSync(tmpPath); } catch { /* ignore */ }
    err(`[restore] FATAL: restore failed: ${String(e?.message ?? e).split("\n")[0]}`);
    return 1;
  }

  // ── 6. Post-restore integrity checks ─────────────────────────────────
  let postIntegrity = "unknown";
  let postFkViolations = -1;
  let postTables = 0;
  try {
    const db = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${destPath}` } } });
    const ic = await db.$queryRawUnsafe<any[]>("PRAGMA integrity_check;");
    postIntegrity = String(ic?.[0]?.integrity_check ?? ic?.[0]?.[0] ?? "unknown");
    const fk = await db.$queryRawUnsafe<any[]>("PRAGMA foreign_key_check;");
    postFkViolations = fk.length;
    const tc = await db.$queryRawUnsafe<any[]>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
    postTables = Number(tc?.[0]?.n ?? 0);
    await db.$disconnect();
  } catch (e: any) {
    err(`[restore] post-restore check failed: ${String(e?.message ?? e).split("\n")[0]}`);
    return 1;
  }

  log(`[restore] post-restore integrity_check: ${postIntegrity}`);
  log(`[restore] post-restore foreign_key_check: ${postFkViolations === 0 ? "clean" : `${postFkViolations} violation(s)`}`);
  log(`[restore] post-restore tables: ${postTables}`);

  if (postIntegrity !== "ok") {
    err(`[restore] VERIFY FAILED: integrity_check = ${postIntegrity}`);
    return 1;
  }
  if (postFkViolations > 0) {
    err(`[restore] VERIFY FAILED: ${postFkViolations} foreign key violation(s)`);
    return 1;
  }

  // ── 7. Verify critical financial records ─────────────────────────────
  const postCounts: Record<string, number> = {};
  try {
    const db = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${destPath}` } } });
    const rows = await db.$queryRawUnsafe<any[]>("SELECT name FROM sqlite_master WHERE type='table'");
    const names = new Set(rows.map((r: any) => String(r.name)));
    for (const t of GUARDED_TABLES) {
      if (!names.has(t)) continue;
      try {
        const c = await db.$queryRawUnsafe<any[]>(`SELECT COUNT(*) AS n FROM "${t}"`);
        postCounts[t] = Number(c?.[0]?.n ?? 0);
      } catch { /* skip */ }
    }
    await db.$disconnect();
  } catch { /* non-fatal */ }

  if (Object.keys(postCounts).length > 0) {
    log(`[restore] restored guarded-table counts: ${Object.entries(postCounts).map(([k, v]) => `${k}=${v}`).join(", ")}`);
  }

  // Compare backup vs restored counts
  let countMismatch = false;
  for (const t of Object.keys(backupCounts)) {
    if (postCounts[t] !== undefined && postCounts[t] !== backupCounts[t]) {
      warn(`[restore] WARNING: table ${t} count mismatch: backup=${backupCounts[t]}, restored=${postCounts[t]}`);
      countMismatch = true;
    }
  }

  log("════════════════════════════════════════════════════════════════");
  if (countMismatch) {
    log(`[restore] RESULT: OK with warnings — restore completed but some table counts differ (${((Date.now() - t0) / 1000).toFixed(1)}s).`);
  } else {
    log(`[restore] RESULT: OK — restore completed, integrity verified, financial records intact (${((Date.now() - t0) / 1000).toFixed(1)}s).`);
  }
  log("════════════════════════════════════════════════════════════════");
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch(async (e) => {
    console.error("[restore] unexpected failure:", e);
    process.exit(1);
  });
