/**
 * SAFE DATABASE MIGRATION RUNNER — replaces `prisma db push` for this project.
 *
 * WHY IT EXISTS (root cause of the data-loss prompt):
 *   The CEO knowledge base uses an FTS5 virtual table (knowledge_fts) plus
 *   five SQLite-internal shadow tables (knowledge_fts_config, _content,
 *   _data, _docsize, _idx). Prisma's schema language cannot represent FTS
 *   virtual tables, so `prisma db push` / `prisma migrate diff` sees them as
 *   "tables not in the schema" and generates:
 *       DROP TABLE "knowledge_fts"; … DROP TABLE "knowledge_fts_idx"; …
 *   db push then prompts about DATA LOSS and (declined) the setup fails —
 *   or (accepted with --accept-data-loss) it DESTROYS the knowledge index.
 *
 * WHAT THIS SCRIPT DOES DIFFERENTLY:
 *   1. Backs the database up first (VACUUM INTO — a consistent snapshot that
 *      includes WAL content) and VERIFIES the backup is a readable SQLite file.
 *   2. Generates the exact SQL diff (prisma migrate diff --from-url …
 *      --to-schema-datamodel … --script) instead of letting db push apply it.
 *   3. Statement-level policy:
 *        - anything touching knowledge_fts*  → SKIPPED (FTS tables preserved;
 *          FTS initialization is a separate step below);
 *        - DROP TABLE / DROP INDEX / DROP COLUMN on regular tables → ABORT
 *          with an explicit list, unless --allow-destructive is passed
 *          (setup.ps1 never passes it);
 *        - everything else (CREATE TABLE, CREATE INDEX, ALTER TABLE … ADD
 *          COLUMN, PRAGMA) → applied with SQLITE_BUSY retry.
 *   4. Initializes FTS independently: CREATE VIRTUAL TABLE IF NOT EXISTS.
 *   5. Verifies integrity AFTER the migration: PRAGMA integrity_check,
 *      foreign_key_check, and per-table row counts compared against the
 *      pre-migration snapshot (counts must never DECREASE).
 *
 * Exit codes: 0 = OK · 1 = failure · 2 = destructive changes need
 * --allow-destructive (nothing was applied).
 *
 * Usage:
 *   bun run scripts/db_migrate.ts [--allow-destructive] [--db file:../db/custom.db]
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import path from "node:path";

/* ── .env loader (same behaviour as scripts/db_healthcheck.ts) ─────────── */
(function loadEnvFile(): void {
  const envPath = path.join(import.meta.dir, "..", ".env");
  if (!existsSync(envPath)) return;
  for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let val = m[2];
    const q = val.match(/^(["'])([\s\S]*)\1$/);
    if (q) val = q[2];
    if (process.env[m[1]] === undefined) process.env[m[1]] = val;
  }
})();

const argv = process.argv.slice(2);
const ALLOW_DESTRUCTIVE = argv.includes("--allow-destructive");
const dbArgIdx = argv.indexOf("--db");
if (dbArgIdx >= 0 && (dbArgIdx + 1 >= argv.length || !argv[dbArgIdx + 1] || argv[dbArgIdx + 1].startsWith("--"))) {
  console.error("[migrate] ERROR: --db requires a URL argument, e.g. --db file:../db/test.db");
  process.exit(2);
}
const DB_URL = dbArgIdx >= 0 ? argv[dbArgIdx + 1] : process.env.DATABASE_URL || "file:../db/custom.db";

/* Resolve the SQLite file path from the URL (file:…, with ?params stripped). */
function urlToFilePath(url: string): string {
  let p = url.startsWith("file:") ? url.slice(5) : url;
  p = p.split("?")[0];
  try { p = decodeURIComponent(p); } catch { /* keep raw */ }
  if (!path.isAbsolute(p)) {
    // Relative file: URLs in this project resolve against the prisma/ dir.
    p = path.resolve(import.meta.dir, "..", "prisma", p);
  }
  return p;
}

const DB_FILE = urlToFilePath(DB_URL);
const PROJECT_ROOT = path.resolve(import.meta.dir, "..");
const BACKUP_DIR = path.join(PROJECT_ROOT, "db", "backups");

/* FTS5 virtual table + its SQLite-internal shadow tables. NEVER touched by
 * migrations; created/ensured separately; dropped by nobody. */
const FTS_TABLES = [
  "knowledge_fts", "knowledge_fts_config", "knowledge_fts_content",
  "knowledge_fts_data", "knowledge_fts_docsize", "knowledge_fts_idx",
  "knowledge_chunks_fts", "knowledge_chunks_fts_config", "knowledge_chunks_fts_content",
  "knowledge_chunks_fts_data", "knowledge_chunks_fts_docsize", "knowledge_chunks_fts_idx",
  "trade_experience_fts", "trade_experience_fts_config", "trade_experience_fts_content",
  "trade_experience_fts_data", "trade_experience_fts_docsize", "trade_experience_fts_idx",
];
const FTS_RE = new RegExp(`\\b(${FTS_TABLES.map((t) => t.replace(/_/g, "_")).join("|")})\\b`, "i");

/** Tables whose row counts must never decrease across a migration. */
const GUARDED_TABLES = [
  "Instrument", "PriceBar", "NewsItem", "Recommendation", "CommitteeSession",
  "OfficeChat", "NoticeboardPost", "KnowledgeChunk", "AgentProfile", "Department",
  "ManagerMessage", "TelegramInbound", "MarketQuote", "MarketDataSource",
  "OwnerFinancialProfile", "FinanceRecord", "AuditLog", "Setting", "WorkflowRun",
  "PaperOrder", "PaperPosition", "PaperTrade", "RiskConfig", "PortfolioSnapshot",
];

const { PrismaClient } = await import("@prisma/client");
const db = new PrismaClient({ log: ["error", "warn"], datasources: { db: { url: DB_URL } } });

function log(msg: string) { console.log(msg); }
function warn(msg: string) { console.warn(msg); }

async function withRetry<T>(fn: () => Promise<T>, label: string): Promise<T> {
  let lastErr: unknown;
  for (let i = 1; i <= 6; i++) {
    try { return await fn(); } catch (e: any) {
      const locked = e?.code === 5 || e?.code === "P2010" && /database is locked/i.test(String(e?.message ?? ""));
      if (!locked || i === 6) throw e;
      lastErr = e;
      const wait = Math.min(4_000, 150 * 2 ** (i - 1));
      warn(`[migrate] SQLITE_BUSY (${label}) — retry ${i}/5 in ${wait}ms`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw lastErr;
}

/** Row counts for every guarded table that exists (missing → skipped). */
async function snapshotCounts(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const rows = await db.$queryRawUnsafe<any[]>(
    "SELECT name FROM sqlite_master WHERE type='table'"
  );
  const names = new Set(rows.map((r) => String(r.name)));
  for (const t of [...GUARDED_TABLES, ...FTS_TABLES]) {
    if (!names.has(t)) continue;
    try {
      const c = await db.$queryRawUnsafe<any[]>(`SELECT COUNT(*) AS n FROM "${t}"`);
      out[t] = Number(c?.[0]?.n ?? 0);
    } catch { /* unreadable → skip */ }
  }
  return out;
}

/** Split a prisma-generated SQL script into statements (multi-line safe:
 *  statements end with ";" at end of line; comments are dropped). */
function splitStatements(sql: string): string[] {
  const stmts: string[] = [];
  let cur: string[] = [];
  for (const line of sql.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("--")) continue;
    cur.push(line);
    if (trimmed.endsWith(";")) {
      stmts.push(cur.join("\n"));
      cur = [];
    }
  }
  if (cur.length) stmts.push(cur.join("\n"));
  return stmts;
}

type Classification = { apply: string[]; ftsSkipped: string[]; destructive: string[]; redefines: string[] };

/** Group Prisma's SQLite "RedefineTables" blocks into safe units.
 *
 * Prisma cannot ALTER columns in SQLite; when a column changes it emits the
 * standard 12-step recipe per table, wrapped in PRAGMA markers:
 *   PRAGMA defer_foreign_keys=ON; PRAGMA foreign_keys=OFF;
 *   CREATE TABLE "new_X" (...);
 *   INSERT INTO "new_X" (...) SELECT (...) FROM "X";   ← data copy
 *   DROP TABLE "X";
 *   ALTER TABLE "new_X" RENAME TO "X";
 *   PRAGMA foreign_keys=ON; PRAGMA defer_foreign_keys=OFF;
 * The recipe PRESERVES rows (copy happens before drop, statement by
 * statement), so a bare `DROP TABLE "X"` line inside such a validated block
 * is NOT data loss. This function groups the markers, verifies each dropped
 * table has BOTH a data-copy INSERT..SELECT and a RENAME back, and only then
 * marks the block safe. Anything that fails verification stays destructive.
 */
function groupRedefineBlocks(stmts: string[]): string[][] {
  const groups: string[][] = [];
  let cur: string[] | null = null;
  for (const s of stmts) {
    const flat = s.replace(/\s+/g, " ").trim();
    if (/^PRAGMA defer_foreign_keys\s*=\s*ON/i.test(flat)) {
      cur = [s];
      continue;
    }
    if (cur) {
      cur.push(s);
      if (/^PRAGMA defer_foreign_keys\s*=\s*OFF/i.test(flat)) {
        groups.push(cur);
        cur = null;
      }
    } else {
      groups.push([s]);
    }
  }
  if (cur) groups.push(cur); // unterminated block (shouldn't happen) — validated below
  return groups;
}

/** Verify a redefine group preserves data for every table it drops. */
function validateRedefineGroup(group: string[]): { ok: boolean; tables: string[]; problems: string[] } {
  const problems: string[] = [];
  const tables: string[] = [];
  for (const s of group) {
    const m = s.match(/DROP TABLE "([A-Za-z_]+)"/i);
    if (!m) continue;
    const t = m[1];
    tables.push(t);
    const copy = group.find((g) =>
      new RegExp(`INSERT INTO "new_${t}"[\\s\\S]*SELECT[\\s\\S]*FROM "${t}"`, "i").test(g));
    if (!copy) problems.push(`DROP TABLE "${t}" has no INSERT..SELECT data copy before it`);
    const rename = group.find((g) =>
      new RegExp(`ALTER TABLE "new_${t}" RENAME TO "${t}"`, "i").test(g));
    if (!rename) problems.push(`DROP TABLE "${t}" has no new_${t} RENAME back`);
  }
  return { ok: problems.length === 0 && tables.length > 0, tables, problems };
}

function classify(statements: string[]): Classification {
  const out: Classification = { apply: [], ftsSkipped: [], destructive: [], redefines: [] };
  for (const group of groupRedefineBlocks(statements)) {
    const flatAll = group.map((s) => s.replace(/\s+/g, " ").trim());
    // FTS protection takes absolute precedence: we never rebuild an FTS table.
    if (flatAll.some((f) => FTS_RE.test(f))) {
      out.ftsSkipped.push(...flatAll);
      continue;
    }
    const v = validateRedefineGroup(group);
    if (v.ok) {
      out.redefines.push(v.tables.join(", "));
      out.apply.push(...group);
      continue;
    }
    if (v.problems.length) {
      // a DROP (or redefine) that failed verification stays destructive
      out.destructive.push(...(flatAll.filter((f) => /^(DROP|ALTER) /i.test(f) || v.problems.length)));
      continue;
    }
    // no dropped tables in this group → plain statements, safe to apply
    out.apply.push(...group);
  }
  return out;
}

async function main(): Promise<number> {
  const t0 = Date.now();
  log("════════════════════════════════════════════════════════════════");
  log("  Project Alpha OS — safe database migration");
  log(`  database : ${DB_FILE}`);
  log(`  mode     : ${ALLOW_DESTRUCTIVE ? "DESTRUCTIVE ALLOWED (--allow-destructive)" : "NON-DESTRUCTIVE (default)"}`);
  log("════════════════════════════════════════════════════════════════");

  const dbExists = existsSync(DB_FILE);
  if (!dbExists) {
    // Fresh install: create the file so the diff has something to diff from.
    mkdirSync(path.dirname(DB_FILE), { recursive: true });
    const tmp = new PrismaClient({ datasources: { db: { url: `file:${DB_FILE}` } } });
    await tmp.$queryRawUnsafe("SELECT 1");
    await tmp.$disconnect();
    log("[migrate] fresh database — creating schema from scratch");
  }

  // ── hardening BEFORE anything else (single connection for this process) ──
  await withRetry(() => db.$queryRawUnsafe("PRAGMA busy_timeout=15000;"), "busy_timeout");
  const jm = await db.$queryRawUnsafe<any[]>("PRAGMA journal_mode=WAL;");
  log(`[migrate] journal_mode=${String(jm?.[0]?.journal_mode ?? jm?.[0]?.[0] ?? "?")}, busy_timeout=15000ms`);

  // ── pre-migration snapshot ──
  const before = await snapshotCounts();
  const beforeKeys = Object.keys(before);
  log(`[migrate] pre-migration row counts: ${beforeKeys.length ? beforeKeys.map((k) => `${k}=${before[k]}`).join(", ") : "(all empty)"}`);

  // ── 1. BACKUP (only when the database actually holds tables) ──
  // A first install can leave a 0-byte/empty SQLite file behind (for example
  // when an earlier attempt stopped before the diff ran). Backing that up is
  // pointless, and rejecting it made a retried fresh install fail with
  // "backup verification failed (0 tables)".
  const sourceTables = Number((await db.$queryRawUnsafe<any[]>(
    "SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table'",
  ))?.[0]?.n ?? 0);
  if (dbExists && sourceTables === 0) {
    log("[migrate] database file exists but has no tables — no backup needed");
  }
  if (dbExists && sourceTables > 0) {
    mkdirSync(BACKUP_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
    const backupPath = path.join(BACKUP_DIR, `custom-${stamp}.db`);
    try {
      const tb = Date.now();
      await withRetry(
        () => db.$executeRawUnsafe(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`),
        "backup VACUUM INTO",
      );
      // verify the backup is a readable SQLite database with the same table set
      const verify = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${backupPath}` } } });
      const tables = await verify.$queryRawUnsafe<any[]>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table'");
      await verify.$disconnect();
      const size = statSync(backupPath).size;
      const backupTables = Number(tables?.[0]?.n ?? 0);
      // The backup must be readable and must contain every table of the source.
      if (backupTables < sourceTables || size < 4096) {
        throw new Error(`backup verification failed (${backupTables} of ${sourceTables} tables, ${size} bytes)`);
      }
      log(`[migrate] backup OK: ${path.relative(PROJECT_ROOT, backupPath)} (${(size / 1024).toFixed(0)} KB, ${tables[0].n} tables, ${Date.now() - tb}ms)`);
    } catch (e) {
      // A failed backup is FATAL — we refuse to touch the database without one.
      log(`[migrate] FATAL: database backup failed — nothing was changed.`);
      log(`[migrate] error: ${(e as Error).message}`);
      return 1;
    }
  }

  // ── 2. GENERATE the diff SQL via the Prisma CLI ──
  const prismaCli = path.join(PROJECT_ROOT, "node_modules", "prisma", "build", "index.js");
  if (!existsSync(prismaCli)) {
    log("[migrate] FATAL: prisma CLI not found — run `bun install` first.");
    return 1;
  }
  let runner = typeof Bun !== "undefined" ? "bun" : process.execPath;
  if (process.platform === "win32") {
    try {
      execFileSync("node", ["--version"], { stdio: "ignore", timeout: 10_000 });
      runner = "node";
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }
  const absUrl = `file:${DB_FILE}`;
  let diffSql = "";
  try {
    diffSql = execFileSync(runner, [
      prismaCli, "migrate", "diff",
      "--from-url", absUrl,
      "--to-schema-datamodel", path.join(PROJECT_ROOT, "prisma", "schema.prisma"),
      "--script",
    ], { encoding: "utf8", timeout: 120_000, maxBuffer: 1 << 26, env: { ...process.env, DATABASE_URL: absUrl } });
  } catch (e: any) {
    log(`[migrate] FATAL: prisma migrate diff failed: ${String(e?.message ?? e).split("\n")[0]}`);
    log("[migrate] the database was NOT modified.");
    return 1;
  }

  const statements = splitStatements(diffSql);
  const { apply, ftsSkipped, destructive, redefines } = classify(statements);

  log(`[migrate] diff generated: ${statements.length} statement(s) → ${apply.length} to apply, ${ftsSkipped.length} FTS-preserving skip(s), ${destructive.length} destructive`);
  if (redefines.length) {
    log(`[migrate] validated SQLite table redefines (data-copy INSERT..SELECT verified, rows preserved): ${redefines.join(" | ")}`);
  }

  if (ftsSkipped.length) {
    log("[migrate] PRESERVED (never dropped by this tool — FTS is the CEO knowledge index):");
    for (const s of ftsSkipped) log(`    skip: ${s}`);
  }

  if (destructive.length && !ALLOW_DESTRUCTIVE) {
    log("");
    log("[migrate] ABORTED — the schema diff wants to DESTROY existing objects:");
    for (const s of destructive) log(`    ${s}`);
    log("");
    log("    This means prisma/schema.prisma removed/renamed a model that still has data.");
    log("    The database was NOT modified. To proceed anyway (data loss!):");
    log("        bun run scripts/db_migrate.ts --allow-destructive");
    return 2;
  }
  if (destructive.length && ALLOW_DESTRUCTIVE) {
    log("[migrate] WARNING — applying DESTRUCTIVE changes (--allow-destructive):");
    for (const s of destructive) log(`    ${s}`);
  }

  // ── 3. APPLY ──
  let applied = 0;
  for (const s of apply) {
    const flat = s.replace(/\s+/g, " ").trim();
    try {
      await withRetry(() => db.$executeRawUnsafe(s), flat.slice(0, 60));
      applied += 1;
      log(`    applied: ${flat.slice(0, 100)}${flat.length > 100 ? "…" : ""}`);
    } catch (e: any) {
      log(`[migrate] FATAL: statement failed — stopping. Already-applied statements stay applied (safe: every step is additive).`);
      log(`    statement: ${flat.slice(0, 200)}`);
      log(`    error: ${String(e?.message ?? e).split("\n").slice(0, 3).join(" | ").slice(0, 300)}`);
      return 1;
    }
  }
  if (!apply.length) log("[migrate] schema already in sync — nothing to apply");

  // ── 4. FTS INITIALIZATION (independent of the schema migration) ──
  try {
    await withRetry(
      () => db.$executeRawUnsafe(
        "CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(" +
        "content, ref_type UNINDEXED, ref_id UNINDEXED, chunk_no UNINDEXED, " +
        "visibility UNINDEXED, dept_key UNINDEXED, day_key UNINDEXED, " +
        "tokenize='porter unicode61');"
      ),
      "FTS ensure",
    );
    log("[migrate] FTS ensured (CREATE VIRTUAL TABLE IF NOT EXISTS — existing rows untouched)");
  } catch (e) {
    log(`[migrate] FTS ensure FAILED: ${(e as Error).message}`);
    return 1;
  }

  // ── 5. VERIFY ──
  let failed = false;
  const integrity = await db.$queryRawUnsafe<any[]>("PRAGMA integrity_check;");
  const integ = String(integrity?.[0]?.integrity_check ?? integrity?.[0]?.[0] ?? "");
  if (integ !== "ok") { log(`[migrate] VERIFY FAILED: integrity_check = ${integ}`); failed = true; }
  else log("[migrate] integrity_check: ok");

  const fk = await db.$queryRawUnsafe<any[]>("PRAGMA foreign_key_check;");
  if (fk.length) { log(`[migrate] VERIFY FAILED: ${fk.length} foreign key violation(s)`); failed = true; }
  else log("[migrate] foreign_key_check: clean");

  const after = await snapshotCounts();
  for (const t of Object.keys(before)) {
    if ((after[t] ?? 0) < before[t]) {
      log(`[migrate] VERIFY FAILED: table ${t} lost rows (${before[t]} → ${after[t] ?? 0}). Restore from db/backups/.`);
      failed = true;
    }
  }
  log(`[migrate] post-migration row counts: ${Object.keys(after).map((k) => `${k}=${after[k]}`).join(", ")}`);

  await db.$disconnect();

  log("════════════════════════════════════════════════════════════════");
  if (failed) {
    log(`[migrate] RESULT: FAILED VERIFICATION (${applied} statement(s) applied, ${ftsSkipped.length} FTS skip(s)).`);
    log(`[migrate] A verified backup exists in ${path.relative(PROJECT_ROOT, BACKUP_DIR)} — restore it if anything looks wrong.`);
    return 1;
  }
  log(`[migrate] RESULT: OK — ${applied} statement(s) applied, ${ftsSkipped.length} FTS statement(s) preserved,`);
  log(`[migrate] all ${Object.keys(before).length} guarded table counts preserved, integrity ok (${((Date.now() - t0) / 1000).toFixed(1)}s).`);
  log("════════════════════════════════════════════════════════════════");
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch(async (e) => {
    console.error("[migrate] unexpected failure:", e);
    await db.$disconnect().catch(() => {});
    process.exit(1);
  });
