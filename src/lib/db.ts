/**
 * Prisma client bootstrap with portable SQLite URL handling + hardening.
 *
 * ── Why "database is locked" happened (all verified empirically) ──────────
 *  R1. Prisma's SQLite driver pools MULTIPLE connections by default. A
 *      `PRAGMA busy_timeout` executed via $queryRawUnsafe only configures
 *      ONE pooled connection; the others keep the driver default (~5 s).
 *      Under concurrent writes (scheduler tick + Telegram poller + API
 *      routes + setup scripts) a query lands on an unconfigured connection,
 *      waits 5 s and then fails with `Raw query failed. Code: 5. Message:
 *      database is locked`.
 *  R2. The old bootstrap was a fire-and-forget async IIFE racing the first
 *      API requests and the scheduler/Telegram startup — concurrent writes
 *      during initialization.
 *  R3. The old code marked the hardening "done" (global flag) BEFORE the
 *      async work finished, so a failed WAL switch was never retried in
 *      that process.
 *
 * ── The fix ───────────────────────────────────────────────────────────────
 *  F1. `?connection_limit=1` is appended to every file: URL → exactly one
 *      connection per process. Intra-process contention becomes impossible
 *      (Prisma serialises the queue) and every PRAGMA we run applies to THE
 *      connection and stays for its lifetime.
 *  F2. `dbBoot()` — a memoized, VERIFIED, retried initialization sequence:
 *      busy_timeout → journal_mode=WAL (read back and confirmed) → FTS
 *      bootstrap → core singletons. Awaited by the instrumentation hook
 *      before any background service starts, and self-heals if it fails.
 *  F3. `withSqliteRetry()` — bounded exponential-backoff retry for the
 *      residual cross-process BUSY (a setup script running while the dev
 *      server holds the write lock, and vice versa).
 *
 * ── Portable DATABASE_URL (unchanged behaviour) ───────────────────────────
 *  The canonical value is the RELATIVE url `file:../db/custom.db`, which
 *  Prisma resolves against the schema directory (prisma/), i.e. always
 *  `<project>/db/custom.db`, on Windows, Linux and macOS. A missing env var
 *  is defaulted to it; a broken absolute url (missing parent folder) fails
 *  with an actionable message instead of SQLite "Error code 14".
 */
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

/** Resolves (via prisma/) to <project>/db/custom.db on every OS. */
export const PORTABLE_SQLITE_URL = "file:../db/custom.db";

/** Busy timeout applied at boot (ms). Cross-process writers (setup scripts
 *  vs a running server) wait up to this long instead of failing at ~5 s. */
export const SQLITE_BUSY_TIMEOUT_MS = 15_000;

function isAbsolutePath(p: string): boolean {
  return /^([A-Za-z]:[\\/]|\\\\|\/)/.test(p);
}

/** Append ?connection_limit=1 to a file: URL (keeping existing params). */
function withSingleConnection(raw: string): string {
  if (!raw.startsWith("file:")) return raw; // postgres://… etc. — leave untouched
  const q = raw.indexOf("?");
  if (q >= 0) {
    const params = raw.slice(q + 1);
    if (/(^|&)connection_limit=/.test(params)) return raw; // already pinned
    return `${raw}&connection_limit=1`;
  }
  return `${raw}?connection_limit=1`;
}

function normalizeSqliteUrl(): void {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) {
    process.env.DATABASE_URL = withSingleConnection(PORTABLE_SQLITE_URL);
    console.warn(`[db] DATABASE_URL not set — using portable default ${PORTABLE_SQLITE_URL}`);
    return;
  }
  if (!raw.startsWith("file:")) return; // postgres://… etc. — leave untouched

  // Strip query params (?connection_limit=…) and percent-decoding for inspection.
  const noQuery = raw.slice("file:".length).split("?")[0];
  let p: string;
  try {
    p = decodeURIComponent(noQuery);
  } catch {
    p = noQuery;
  }

  if (!isAbsolutePath(p)) {
    // Relative url: Prisma resolves it against the schema dir (prisma/).
    // Make sure the target directory exists when we can locate the project
    // root (cwd that contains prisma/schema.prisma — true for `next dev`).
    const cwd = process.cwd();
    if (existsSync(path.join(cwd, "prisma", "schema.prisma"))) {
      const target = path.resolve(cwd, "prisma", p);
      mkdirSync(path.dirname(target), { recursive: true });
    }
    process.env.DATABASE_URL = withSingleConnection(raw);
    return; // keep the relative url — it stays portable across machines/copies
  }

  // Absolute url: the parent folder must already exist. Refuse with a clear
  // message instead of letting SQLite fail with "Error code 14".
  const clean = p.replace(/[\\/]+$/, "");
  const parent = path.dirname(clean);
  if (!existsSync(parent)) {
    throw new Error(
      `[db] Cannot open the SQLite database — DATABASE_URL points into a missing folder.\n` +
        `        DATABASE_URL      = ${raw}\n` +
        `        Parent folder     = ${parent}\n` +
        `        Fix (recommended): open .env in the project root and set\n` +
        `        DATABASE_URL=${PORTABLE_SQLITE_URL}\n` +
        `        (portable: resolves to <project>\\db\\custom.db on this machine).`,
    );
  }
  process.env.DATABASE_URL = withSingleConnection(raw);
}

normalizeSqliteUrl();

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    // 'query' logging flooded the console and buried real errors (700 KB dev.log);
    // keep errors and warnings only.
    log: ['error', 'warn'],
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db

/* ── SQLite BUSY retry helper ──────────────────────────────────────────────
 * Even with WAL + busy_timeout, a cross-process writer can hold the lock
 * longer than the timeout (long batch seed, prisma migration). This helper
 * retries ONLY genuine lock errors with exponential backoff — it never
 * swallows other errors and never turns a failure into fake success. */
export function isSqliteLocked(e: unknown): boolean {
  const err = e as any;
  const msg = String(err?.message ?? "");
  return (
    err?.code === 5 ||
    (err?.code === "P2010" && /database is locked/i.test(msg)) ||
    /SQLITE_BUSY|database is locked/i.test(msg)
  );
}

export async function withSqliteRetry<T>(
  fn: () => Promise<T>,
  opts: { attempts?: number; baseMs?: number; label?: string } = {},
): Promise<T> {
  const attempts = opts.attempts ?? 6;
  const baseMs = opts.baseMs ?? 150;
  let lastErr: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!isSqliteLocked(e) || i === attempts) throw e;
      lastErr = e;
      const wait = Math.min(4_000, baseMs * 2 ** (i - 1)) + Math.floor(Math.random() * 100);
      console.warn(`[db] SQLITE_BUSY${opts.label ? ` (${opts.label})` : ""} — retry ${i}/${attempts - 1} in ${wait}ms`);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw lastErr;
}

/* ── Single controlled initialization sequence ─────────────────────────────
 * Runs at most once PER PROCESS (memoized promise). Callers that write at
 * boot (instrumentation: scheduler + Telegram poller; setup scripts) await
 * it first, so no two initialization paths ever write simultaneously.
 * On total failure the memo is cleared and a retry is scheduled — a failed
 * boot is never reported as success. */
export type DbBootInfo = {
  journalMode: string;
  busyTimeoutMs: number;
  ftsReady: boolean;
  attempts: number;
  bootedAt: string;
};

const G2 = globalThis as unknown as {
  __dbBoot?: Promise<DbBootInfo>;
  __dbBootInfo?: DbBootInfo;
};

async function runDbBoot(attemptNo: number): Promise<DbBootInfo> {
  // 1. busy_timeout on THE single connection (see F1).
  // (PRAGMA result column is named "timeout" — verified against Prisma 6.)
  await db.$queryRawUnsafe(`PRAGMA busy_timeout=${SQLITE_BUSY_TIMEOUT_MS};`);
  const bt = await db.$queryRawUnsafe<any[]>("PRAGMA busy_timeout;");
  const busyTimeoutMs = Number(bt?.[0]?.busy_timeout ?? bt?.[0]?.timeout ?? bt?.[0]?.[0] ?? 0);

  // 2. WAL journal mode — persistent in the file, but VERIFY instead of
  //    assuming: switching requires a brief exclusive lock, so retry.
  let journalMode = "";
  for (let i = 0; i < 5; i++) {
    try {
      const rows = await db.$queryRawUnsafe<any[]>("PRAGMA journal_mode=WAL;");
      journalMode = String(rows?.[0]?.journal_mode ?? rows?.[0]?.[0] ?? "");
    } catch (e) {
      if (!isSqliteLocked(e)) throw e;
      await new Promise((r) => setTimeout(r, 300 * (i + 1)));
      continue;
    }
    if (/wal/i.test(journalMode)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!/wal/i.test(journalMode)) {
    throw new Error(`[db] journal_mode=WAL could not be confirmed (current: ${journalMode || "unknown"}) — another process may hold the database`);
  }

  // 3. FTS bootstrap — the knowledge_fts virtual table lives OUTSIDE the
  //    Prisma schema (that is exactly why `prisma db push` must never run
  //    against it; scripts/db_migrate.ts handles migrations). IF NOT EXISTS
  //    keeps existing rows: this never drops or rebuilds anything.
  let ftsReady = false;
  try {
    await db.$executeRawUnsafe(
      "CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(" +
      "content, ref_type UNINDEXED, ref_id UNINDEXED, chunk_no UNINDEXED, " +
      "visibility UNINDEXED, dept_key UNINDEXED, day_key UNINDEXED, " +
      "tokenize='porter unicode61');"
    );
    ftsReady = true;
  } catch (e) {
    console.error("[db] knowledge_fts bootstrap failed:", (e as Error).message);
  }

  // Trade-experience FTS (learning memory search). Its own virtual table so
  // the CEO knowledge index and the learning index evolve independently.
  let learningFtsReady = false;
  try {
    await db.$executeRawUnsafe(
      "CREATE VIRTUAL TABLE IF NOT EXISTS trade_experience_fts USING fts5(" +
      "content, ref_id UNINDEXED, symbol UNINDEXED, strategy UNINDEXED, " +
      "regime UNINDEXED, quadrant UNINDEXED, day_key UNINDEXED, " +
      "tokenize='porter unicode61');"
    );
    learningFtsReady = true;
  } catch (e) {
    console.error("[db] trade_experience_fts bootstrap failed:", (e as Error).message);
  }

  // 4. Core runtime singletons (self-healing: the app works even if the
  //    setup migrations were not run yet). Idempotent upserts.
  try {
    await db.schedulerState.upsert({
      where: { id: "singleton" },
      create: { id: "singleton", bootAt: new Date(), phase: "BOOT", busy: false },
      update: {},
    });
    await db.telegramConfig.upsert({
      where: { id: "singleton" },
      create: { id: "singleton" },
      update: {},
    });
  } catch (e) {
    // Schema not pushed yet (fresh database, setup not run) — the app still
    // boots; setup.ps1 reports this honestly.
    console.warn("[db] core singleton ensure skipped (schema not ready?):", (e as Error).message?.slice(0, 120));
  }

  const info: DbBootInfo = { journalMode, busyTimeoutMs, ftsReady, attempts: attemptNo, bootedAt: new Date().toISOString() };
  console.log(
    `[db] boot ok: journal=${journalMode} busy_timeout=${busyTimeoutMs}ms fts=${ftsReady ? "ready" : "MISSING"} learning_fts=${learningFtsReady ? "ready" : "MISSING"}`,
  );
  return info;
}

export function dbBoot(): Promise<DbBootInfo> {
  if (G2.__dbBootInfo) return Promise.resolve(G2.__dbBootInfo);
  if (!G2.__dbBoot) {
    G2.__dbBoot = (async () => {
      let lastErr: unknown;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const info = await runDbBoot(attempt);
          G2.__dbBootInfo = info;
          return info;
        } catch (e) {
          lastErr = e;
          console.error(`[db] boot attempt ${attempt}/3 failed:`, (e as Error).message);
          if (attempt < 3) await new Promise((r) => setTimeout(r, 2_000 * attempt));
        }
      }
      // Do not cache failure — clear the memo and schedule a retry so the
      // next caller (or the 60 s timer) starts over. The error propagates
      // honestly to the current caller.
      G2.__dbBoot = undefined;
      setTimeout(() => { dbBoot().catch(() => {}); }, 60_000).unref?.();
      throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
    })();
  }
  return G2.__dbBoot;
}

/** True when the database boot has completed successfully in this process. */
export function dbBooted(): boolean {
  return !!G2.__dbBootInfo;
}

/** Live SQLite diagnostics for /api/health (cheap; no writes). */
export async function dbDiagnostics(): Promise<{
  connected: boolean; journalMode: string | null; busyTimeoutMs: number | null;
  integrity: string | null; walFrames: number | null; error?: string;
}> {
  try {
    const [jm, bt, qc, wal] = await Promise.all([
      db.$queryRawUnsafe<any[]>("PRAGMA journal_mode;"),
      db.$queryRawUnsafe<any[]>("PRAGMA busy_timeout;"),
      db.$queryRawUnsafe<any[]>("PRAGMA quick_check;"),
      db.$queryRawUnsafe<any[]>("PRAGMA wal_checkpoint(PASSIVE);"),
    ]);
    return {
      connected: true,
      journalMode: String(jm?.[0]?.journal_mode ?? jm?.[0]?.[0] ?? ""),
      busyTimeoutMs: Number(bt?.[0]?.busy_timeout ?? bt?.[0]?.timeout ?? bt?.[0]?.[0] ?? 0),
      integrity: String(qc?.[0]?.quick_check ?? qc?.[0]?.integrity_check ?? qc?.[0]?.[0] ?? ""),
      walFrames: Number(wal?.[0]?.log ?? wal?.[0]?.[0] ?? -1),
    };
  } catch (e) {
    return { connected: false, journalMode: null, busyTimeoutMs: null, integrity: null, walFrames: null, error: (e as Error).message?.slice(0, 200) };
  }
}
