/**
 * Consistent SQLite snapshot via VACUUM INTO.
 *
 * Why this exists: copying a live WAL-mode database with cp/hardlinks tears
 * pages and — when -wal/-shm hardlinks survive a partial copy — makes SQLite
 * replay foreign WAL frames into the copy (nondeterministic state). VACUUM
 * INTO takes a single read transaction, merges the WAL, and writes a
 * standalone, consistent snapshot file. Used by the E2E harness and available
 * for any "copy the DB" need.
 *
 * Run: bun scripts/db_snapshot.ts <sourceDb> <destDb>
 * Verifies: destination is readable, has tables, non-trivial size.
 */
import { PrismaClient } from "@prisma/client";
import { statSync, existsSync, mkdirSync } from "fs";
import path from "path";

const [, , srcArg, dstArg] = process.argv;
if (!srcArg || !dstArg) {
  console.error("usage: bun scripts/db_snapshot.ts <sourceDb> <destDb>");
  process.exit(2);
}
const src = path.resolve(srcArg);
const dst = path.resolve(dstArg);
if (!existsSync(src)) {
  console.error(`snapshot] source missing: ${src}`);
  process.exit(2);
}
if (existsSync(dst)) {
  console.error(`snapshot] destination exists, refusing to overwrite: ${dst}`);
  process.exit(2);
}

const db = new PrismaClient({
  log: ["error"],
  datasources: { db: { url: `file:${src}?mode=ro` } },
});
try {
  mkdirSync(path.dirname(dst), { recursive: true });
  const tb = Date.now();
  // VACUUM INTO cannot run inside a transaction; Prisma $executeRawUnsafe is fine.
  // Quote-escape the destination path (same pattern as db_migrate.ts backups).
  await db.$executeRawUnsafe(`VACUUM INTO '${dst.replace(/'/g, "''")}'`);
  const size = statSync(dst).size;
  const probe = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${dst}?mode=ro` } } });
  const tables = await probe.$queryRawUnsafe<Array<{ n: number }>>(
    `SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`,
  );
  await probe.$disconnect();
  if (!tables?.[0]?.n || tables[0].n < 5 || size < 4096) {
    throw new Error(`snapshot verification failed (${tables?.[0]?.n} tables, ${size} bytes)`);
  }
  console.log(`snapshot] OK: ${src} → ${dst} (${tables[0].n} tables, ${(size / 1024).toFixed(0)} KB, ${Date.now() - tb}ms)`);
} catch (e) {
  console.error(`snapshot] FAILED: ${e?.message ?? e}`);
  process.exit(1);
} finally {
  await db.$disconnect();
}
