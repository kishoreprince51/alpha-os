import "server-only";
import { db } from "@/lib/db";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const TEMP_ROOT = path.join(process.cwd(), "data", "tmp-knowledge-uploads");

function ensureDir(p: string) { if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true }); }

export function tempRoot() { ensureDir(TEMP_ROOT); return TEMP_ROOT; }

export function newUploadId() { return "upl_" + crypto.randomBytes(8).toString("hex"); }

export async function createUploadJob(input: { filename: string; fileType: string; fileSize: number }) {
  const uploadId = newUploadId();
  const job = await db.uploadJob.create({
    data: { uploadId, filename: input.filename, fileType: input.fileType, fileSize: input.fileSize, status: "RECEIVED" },
  });
  return { ok: true, uploadJob: job, uploadId };
}

export async function registerTempFile(uploadJobId: string, filePath: string, kind: string, size: number) {
  return db.temporaryFile.create({ data: { uploadJobId, path: filePath, kind, size } });
}

export async function getUploadJob(uploadId: string) {
  return db.uploadJob.findUnique({ where: { uploadId }, include: { tempFiles: true, cleanupJobs: { include: { logs: true } } } });
}

export async function updateUploadJob(uploadId: string, patch: any) {
  const data: any = {};
  if (patch.status) data.status = patch.status;
  if (patch.complianceStatus) data.complianceStatus = patch.complianceStatus;
  if (patch.processingJobId) data.processingJobId = patch.processingJobId;
  if (patch.sourceId) data.sourceId = patch.sourceId;
  if (typeof patch.generatedDocCount === "number") data.generatedDocCount = patch.generatedDocCount;
  if (patch.error) data.error = patch.error;
  if (typeof patch.deletionConfirmed === "boolean") data.deletionConfirmed = patch.deletionConfirmed;
  return db.uploadJob.update({ where: { uploadId }, data });
}

// Cleanup service
export async function runCleanup(uploadJobId: string) {
  const job = await db.uploadJob.findUnique({ where: { id: uploadJobId }, include: { tempFiles: true } });
  if (!job) return { ok: false, error: "NOT_FOUND" };
  const cleanup = await db.cleanupJob.create({ data: { uploadJobId, status: "RUNNING", startedAt: new Date() } });
  let allOk = true;
  for (const tf of job.tempFiles) {
    if (tf.deleted) continue;
    try {
      if (fs.existsSync(tf.path)) fs.unlinkSync(tf.path);
      await db.temporaryFile.update({ where: { id: tf.id }, data: { deleted: true, deletedAt: new Date() } });
      await db.cleanupLog.create({ data: { cleanupJobId: cleanup.id, action: "DELETE", path: tf.path, success: true, detail: "deleted" } });
    } catch (e) {
      allOk = false;
      await db.cleanupLog.create({ data: { cleanupJobId: cleanup.id, action: "DELETE", path: tf.path, success: false, detail: String((e as Error)?.message ?? e) } });
    }
  }
  // orphan detection: scan temp dir for files older than 1 day not tracked
  try {
    const files = fs.readdirSync(TEMP_ROOT);
    for (const f of files) {
      const p = path.join(TEMP_ROOT, f);
      const stat = fs.statSync(p);
      const age = Date.now() - stat.mtimeMs;
      if (age > 24 * 60 * 60 * 1000) {
        try { fs.unlinkSync(p); await db.cleanupLog.create({ data: { cleanupJobId: cleanup.id, action: "ORPHAN_DELETE", path: p, success: true, detail: "orphan removed" } }); }
        catch (e) { await db.cleanupLog.create({ data: { cleanupJobId: cleanup.id, action: "ORPHAN_DELETE", path: p, success: false, detail: String((e as Error)?.message ?? e) } }); }
      }
    }
  } catch { /* ignore */ }

  await db.cleanupJob.update({
    where: { id: cleanup.id },
    data: { status: allOk ? "COMPLETED" : "FAILED", verified: allOk, completedAt: new Date(), attempts: { increment: 1 }, error: allOk ? null : "some deletions failed" },
  });
  if (allOk) await db.uploadJob.update({ where: { id: uploadJobId }, data: { deletionConfirmed: true } });
  return { ok: allOk, cleanupJobId: cleanup.id, verified: allOk };
}

export async function retryCleanup(uploadJobId: string) {
  const last = await db.cleanupJob.findFirst({ where: { uploadJobId }, orderBy: { createdAt: "desc" } });
  if (last && last.attempts >= last.maxAttempts) return { ok: false, error: "MAX_ATTEMPTS_REACHED" };
  return runCleanup(uploadJobId);
}

export async function listUploadJobs() {
  return db.uploadJob.findMany({ orderBy: { createdAt: "desc" }, include: { tempFiles: true, cleanupJobs: true } });
}

export async function detectOrphans() {
  ensureDir(TEMP_ROOT);
  const tracked = await db.temporaryFile.findMany({ where: { deleted: false } });
  const trackedPaths = new Set(tracked.map((t) => t.path));
  const orphans: string[] = [];
  for (const f of fs.readdirSync(TEMP_ROOT)) {
    const p = path.join(TEMP_ROOT, f);
    if (!trackedPaths.has(p)) orphans.push(p);
  }
  return orphans;
}
