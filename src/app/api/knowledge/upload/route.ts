import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import fs from "node:fs";
import path from "node:path";
import {
  createUploadJob, registerTempFile, updateUploadJob, getUploadJob, listUploadJobs,
  createSource, setComplianceStatus, ingestFileBuffer, isCollection,
  SUPPORTED_UPLOAD_EXTENSIONS, safeUploadFilename, maxUploadBytes, ACCESS_SCOPES,
} from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED = new Set<string>(SUPPORTED_UPLOAD_EXTENSIONS);

function originalsDir(): string {
  const dir = process.env.ALPHA_KNOWLEDGE_ORIGINALS_DIR || path.join(process.cwd(), "data", "knowledge-originals");
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  let uploadId: string | null = null;
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "file required" }, { status: 400 });

    const safeName = safeUploadFilename(file.name);
    const ext = path.extname(safeName).toLowerCase();
    if (!ALLOWED.has(ext)) {
      return NextResponse.json({ ok: false, error: `unsupported format (allowed: ${[...ALLOWED].join(", ")})` }, { status: 400 });
    }
    if (file.size <= 0) return NextResponse.json({ ok: false, error: "empty file" }, { status: 400 });
    if (file.size > maxUploadBytes()) {
      return NextResponse.json({ ok: false, error: `file too large (max ${maxUploadBytes()} bytes)` }, { status: 400 });
    }
    const collection = String(form.get("collection") ?? "STRATEGY_RESEARCH");
    if (!isCollection(collection)) return NextResponse.json({ ok: false, error: "unknown collection" }, { status: 400 });
    const department = String(form.get("department") ?? "GENERAL").toUpperCase().trim() || "GENERAL";
    const accessScope = String(form.get("accessScope") ?? "OFFICE").toUpperCase();
    if (!(ACCESS_SCOPES as readonly string[]).includes(accessScope)) {
      return NextResponse.json({ ok: false, error: "invalid accessScope" }, { status: 400 });
    }
    const title = String(form.get("title") ?? "").trim() || undefined;

    const { uploadJob, uploadId: uid } = await createUploadJob({ filename: safeName, fileType: ext, fileSize: file.size });
    uploadId = uid;
    const buf = Buffer.from(await file.arrayBuffer());
    // Preserve the original document for source-level traceability (never executed, owner-only path).
    const dest = path.join(originalsDir(), `${uid}${ext}`);
    fs.writeFileSync(dest, buf);
    await registerTempFile(uploadJob.id, dest, "ORIGINAL", buf.length);

    // Provenance record + owner-upload authorization.
    const src = await createSource({
      title: safeName, sourceType: "DOCUMENT", discoveryMethod: "OWNER_UPLOAD",
      localFilePath: dest, ocrRequired: ext === ".pdf",
    });
    await setComplianceStatus(src.source.id, {
      status: "APPROVED_FOR_PROCESSING", reason: "Owner-uploaded document processed on the local machine.", decision: "APPROVED", reviewer: "OWNER_UPLOAD",
    }).catch(() => {});
    await updateUploadJob(uid, { sourceId: src.source.id, status: "PROCESSING", complianceStatus: "APPROVED_FOR_PROCESSING" });

    const ing = await ingestFileBuffer({
      filename: safeName, buffer: buf, collection, title, department, accessScope,
      sourceType: "DOCUMENT", validationStatus: "UNVERIFIED", trustLevel: "REVIEWED", verified: false,
      metadata: { originalFile: safeName, originalBytes: buf.length, sourceId: src.source.id, uploadId: uid },
      uploadId: uid, sourceId: src.source.id,
    });

    if (!ing.result) {
      const error = ing.error ?? "EXTRACTION_FAILED";
      await updateUploadJob(uid, { status: "FAILED", error: `${ing.code ?? "EXTRACT"}: ${error}`.slice(0, 400) });
      return NextResponse.json({
        ok: false, error, code: ing.code ?? "EXTRACTION_FAILED", needsOcr: ing.needsOcr === true,
        data: { uploadId: uid, uploadJobId: uploadJob.id, sourceId: src.source.id, status: "FAILED" },
      }, { status: 422 });
    }

    const res = ing.result;
    if (res.status === "STORED" || res.status === "DUPLICATE") {
      await updateUploadJob(uid, {
        status: "PUBLISHED", processingJobId: res.jobId,
        generatedDocCount: res.status === "STORED" ? 1 : 0,
      });
      return NextResponse.json({
        ok: true,
        data: {
          uploadId: uid, uploadJobId: uploadJob.id, sourceId: src.source.id,
          status: res.status, documentId: res.documentId, jobId: res.jobId,
          chunks: res.chunks, vectors: res.vectors ?? 0, keywords: res.keywords ?? 0,
          extraction: ing.extraction, warnings: res.warnings ?? [],
        },
      });
    }

    await updateUploadJob(uid, {
      status: "FAILED", processingJobId: res.jobId,
      error: `${res.status}: ${res.error ?? "INGESTION_FAILED"}`.slice(0, 400),
      generatedDocCount: res.documentId ? 1 : 0,
    });
    return NextResponse.json({
      ok: false, error: res.error ?? "INGESTION_FAILED", code: res.status,
      data: {
        uploadId: uid, uploadJobId: uploadJob.id, sourceId: src.source.id,
        status: res.status, documentId: res.documentId ?? null, jobId: res.jobId,
        chunks: res.chunks, vectors: res.vectors ?? 0, keywords: res.keywords ?? 0,
        extraction: ing.extraction, warnings: res.warnings ?? [],
      },
    }, { status: 422 });
  } catch (e) {
    if (uploadId) await updateUploadJob(uploadId, { status: "FAILED", error: String((e as Error)?.message ?? e).slice(0, 400) }).catch(() => {});
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const uploadId = url.searchParams.get("uploadId");
    if (uploadId) {
      const job = await getUploadJob(uploadId);
      return NextResponse.json({ ok: true, data: job });
    }
    const rows = await listUploadJobs();
    return NextResponse.json({ ok: true, data: { rows, count: rows.length } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
