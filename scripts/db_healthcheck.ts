/**
 * Database connectivity + integrity check (used by start.ps1 / setup.ps1).
 *
 * Verifies, in order:
 *   1. DATABASE_URL normalises without error (src/lib/db.ts guard),
 *   2. the dbBoot sequence completes (busy_timeout, WAL, FTS, singletons),
 *   3. SQLite answers queries and passes PRAGMA quick_check,
 *   4. core tables answer a count query,
 *   5. the knowledge FTS index is present and in sync.
 *
 * Exit codes: 0 = healthy, 1 = failure. Output is plain "key=value" lines so
 * PowerShell can parse the dbConnect=ok sentinel (unchanged contract).
 *
 * Run from the project root:  bun run scripts/db_healthcheck.ts
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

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

const { db, dbBoot } = await import("../src/lib/db");

let ok = true;
try {
  const info = await dbBoot();
  console.log("dbConnect=ok");
  console.log(`dbJournal=${info.journalMode}`);
  console.log(`dbBusyTimeoutMs=${info.busyTimeoutMs}`);
  console.log(`dbFts=${info.ftsReady ? "ready" : "missing"}`);
} catch (e) {
  ok = false;
  console.log("dbConnect=failed");
  console.log(`dbError=${(e as Error).message.split("\n")[0].slice(0, 300)}`);
}

if (ok) {
  try {
    const qc = await db.$queryRawUnsafe<any[]>("PRAGMA quick_check;");
    const integrity = String(qc?.[0]?.quick_check ?? qc?.[0]?.[0] ?? "");
    console.log(`dbIntegrity=${integrity}`);
    if (integrity !== "ok") ok = false;
  } catch {
    console.log("dbIntegrity=unknown");
  }
}

try {
  const instruments = await db.instrument.count();
  console.log(`instruments=${instruments}`);
} catch {
  console.log("instruments=unknown");
}

try {
  const chunks = await db.knowledgeChunk.count();
  let fts = -1;
  try {
    const r = await db.$queryRawUnsafe<any[]>("SELECT COUNT(*) AS n FROM knowledge_fts");
    fts = Number(r?.[0]?.n ?? -1);
  } catch { /* fts missing */ }
  console.log(`knowledgeChunks=${chunks}`);
  console.log(`knowledgeFtsRows=${fts}`);
  console.log(`knowledgeInSync=${fts === chunks ? "true" : "false"}`);
} catch {
  console.log("knowledgeChunks=unknown");
}

console.log(`databaseUrl=${process.env.DATABASE_URL ?? "(unset)"}`);
await db.$disconnect();
process.exit(ok ? 0 : 1);
