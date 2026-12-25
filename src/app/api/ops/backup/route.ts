import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
import { ownerGuard } from "@/lib/auth";
import { existsSync, statSync, mkdirSync, unlinkSync, copyFileSync } from "node:fs";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROJECT_ROOT = path.resolve(process.cwd());

function dbFilePath(): string {
  const url = process.env.DATABASE_URL ?? "file:../db/custom.db";
  let p = url.startsWith("file:") ? url.slice(5) : url;
  p = p.split("?")[0];
  try { p = decodeURIComponent(p); } catch { /* keep */ }
  if (!path.isAbsolute(p)) p = path.resolve(PROJECT_ROOT, "prisma", p);
  return p;
}

async function tableCount(prisma: any, table: string): Promise<number> {
  try {
    const r = await prisma.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM "${table}"`);
    return Number(r?.[0]?.n ?? 0);
  } catch {
    return -1;
  }
}

export async function GET(req: NextRequest) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const action = url.searchParams.get("action");

    if (action === "status") {
      const dbPath = dbFilePath();
      const exists = existsSync(dbPath);
      const size = exists ? statSync(dbPath).size : 0;
      const backupDir = path.join(PROJECT_ROOT, "db", "backups");
      const backups = existsSync(backupDir)
        ? (await import("node:fs")).readdirSync(backupDir).filter((f: string) => f.endsWith(".db")).sort().reverse().slice(0, 10)
        : [];
      return ok({ dbPath, exists, sizeBytes: size, backupDir, recentBackups: backups });
    }

    return ok({ message: "Backup & DR operations. Use POST with action: snapshot | drill | restore_check" });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: NextRequest) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));
    const action = body?.action;

    const dbPath = dbFilePath();
    const backupDir = path.join(PROJECT_ROOT, "db", "backups");
    mkdirSync(backupDir, { recursive: true });

    const { PrismaClient } = await import("@prisma/client");

    // ── Create a consistent snapshot ──
    if (action === "snapshot") {
      const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
      const snapPath = path.join(backupDir, `manual-${stamp}.db`);
      const probe = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${dbPath}?mode=ro` } } });
      await probe.$executeRawUnsafe(`VACUUM INTO '${snapPath.replace(/'/g, "''")}'`);
      await probe.$disconnect();
      const size = statSync(snapPath).size;
      const verify = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${snapPath}?mode=ro` } } });
      const ic = await verify.$queryRawUnsafe<any[]>("PRAGMA integrity_check;");
      const integrity = String(ic?.[0]?.integrity_check ?? ic?.[0]?.[0] ?? "unknown");
      const tc = await verify.$queryRawUnsafe<any[]>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
      const tables = Number(tc?.[0]?.n ?? 0);
      await verify.$disconnect();
      if (integrity !== "ok" || tables < 5) {
        try { unlinkSync(snapPath); } catch {}
        return fail("SNAPSHOT_FAILED", `integrity=${integrity}, tables=${tables}`);
      }
      await db.auditLog.create({
        data: { actor: "owner", action: "BACKUP:SNAPSHOT", entity: "database", summary: `Manual snapshot created: ${path.basename(snapPath)} (${tables} tables, ${(size / 1024).toFixed(0)} KB)` },
      }).catch(() => {});
      return ok({ path: snapPath, name: path.basename(snapPath), sizeBytes: size, tables, integrity });
    }

    // ── DR drill: snapshot → restore to temp → verify → cleanup ──
    if (action === "drill") {
      const drillDir = path.join(PROJECT_ROOT, "db", "drills");
      mkdirSync(drillDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
      const snapPath = path.join(drillDir, `drill-snapshot-${stamp}.db`);
      const restorePath = path.join(drillDir, `drill-restore-${stamp}.db`);

      // Step 1: snapshot live DB
      const probe = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${dbPath}?mode=ro` } } });
      await probe.$executeRawUnsafe(`VACUUM INTO '${snapPath.replace(/'/g, "''")}'`);
      await probe.$disconnect();
      const snapSize = statSync(snapPath).size;

      // Step 2: verify snapshot integrity
      const snapVerify = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${snapPath}?mode=ro` } } });
      const sic = await snapVerify.$queryRawUnsafe<any[]>("PRAGMA integrity_check;");
      const snapIntegrity = String(sic?.[0]?.integrity_check ?? sic?.[0]?.[0] ?? "unknown");
      const stc = await snapVerify.$queryRawUnsafe<any[]>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
      const snapTables = Number(stc?.[0]?.n ?? 0);
      const guardedTables = ["PaperOrder", "PaperPosition", "PaperTrade", "AuditLog", "RiskConfig", "Setting", "Instrument"];
      const snapCounts: Record<string, number> = {};
      for (const t of guardedTables) snapCounts[t] = await tableCount(snapVerify, t);
      await snapVerify.$disconnect();
      if (snapIntegrity !== "ok" || snapTables < 5) {
        try { unlinkSync(snapPath); } catch {}
        return fail("DRILL_SNAPSHOT_FAILED", `integrity=${snapIntegrity}, tables=${snapTables}`);
      }

      // Step 3: restore snapshot to temp location (atomic copy)
      copyFileSync(snapPath, restorePath);
      const restoreVerify = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${restorePath}` } } });
      const ric = await restoreVerify.$queryRawUnsafe<any[]>("PRAGMA integrity_check;");
      const restoreIntegrity = String(ric?.[0]?.integrity_check ?? ric?.[0]?.[0] ?? "unknown");
      const rfc = await restoreVerify.$queryRawUnsafe<any[]>("PRAGMA foreign_key_check;");
      const fkViolations = rfc.length;
      const rtc = await restoreVerify.$queryRawUnsafe<any[]>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
      const restoreTables = Number(rtc?.[0]?.n ?? 0);
      const restoreCounts: Record<string, number> = {};
      for (const t of guardedTables) restoreCounts[t] = await tableCount(restoreVerify, t);
      await restoreVerify.$disconnect();

      // Cleanup drill artifacts
      try { unlinkSync(snapPath); } catch {}
      try { unlinkSync(restorePath); } catch {}

      const drillPassed = restoreIntegrity === "ok" && fkViolations === 0 && restoreTables >= 5;
      // verify counts match
      let countMismatch = false;
      for (const t of guardedTables) {
        if (snapCounts[t] >= 0 && restoreCounts[t] >= 0 && snapCounts[t] !== restoreCounts[t]) countMismatch = true;
      }
      const finalPassed = drillPassed && !countMismatch;

      await db.auditLog.create({
        data: {
          actor: "owner",
          action: "BACKUP:DR_DRILL",
          entity: "database",
          summary: `DR drill ${finalPassed ? "PASSED" : "FAILED"}: snapshot ${snapTables} tables, restore ${restoreTables} tables, integrity=${restoreIntegrity}, fk_violations=${fkViolations}, countMismatch=${countMismatch}`,
        },
      }).catch(() => {});

      return ok({
        drillPassed: finalPassed,
        snapshot: { tables: snapTables, sizeBytes: snapSize, integrity: snapIntegrity, counts: snapCounts },
        restore: { tables: restoreTables, integrity: restoreIntegrity, fkViolations, counts: restoreCounts },
        countMismatch,
        message: finalPassed ? "DR drill passed — backup/restore verified" : "DR drill FAILED — investigate",
      });
    }

    // ── Restore check (dry-run validation of a backup file) ──
    if (action === "restore_check") {
      const backupFile = String(body.backupFile ?? "");
      if (!backupFile) return fail("INVALID_INPUT", "backupFile path required");
      const backupPath = path.isAbsolute(backupFile) ? backupFile : path.resolve(PROJECT_ROOT, backupFile);
      if (!existsSync(backupPath)) return fail("NOT_FOUND", "Backup file not found");
      const size = statSync(backupPath).size;
      const probe = new PrismaClient({ log: ["error"], datasources: { db: { url: `file:${backupPath}?mode=ro` } } });
      const ic = await probe.$queryRawUnsafe<any[]>("PRAGMA integrity_check;");
      const integrity = String(ic?.[0]?.integrity_check ?? ic?.[0]?.[0] ?? "unknown");
      const tc = await probe.$queryRawUnsafe<any[]>("SELECT COUNT(*) AS n FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
      const tables = Number(tc?.[0]?.n ?? 0);
      const fk = await probe.$queryRawUnsafe<any[]>("PRAGMA foreign_key_check;");
      await probe.$disconnect();
      const valid = integrity === "ok" && tables >= 5 && fk.length === 0;
      return ok({ backupFile: backupPath, sizeBytes: size, integrity, tables, fkViolations: fk.length, valid });
    }

    return fail("UNKNOWN_ACTION", "Supported: snapshot, drill, restore_check");
  } catch (e) {
    return handleError(e);
  }
}