import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import fs from "node:fs";
import path from "node:path";
import { createUploadJob, registerTempFile, tempRoot } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED = new Set([".epub",".pdf",".jpg",".jpeg",".png",".md",".html",".htm",".txt"]);
const MAX_BYTES = 50 * 1024 * 1024;

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "file required" }, { status: 400 });
    const ext = path.extname(file.name).toLowerCase();
    if (!ALLOWED.has(ext)) return NextResponse.json({ ok: false, error: "unsupported format" }, { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json({ ok: false, error: "file too large" }, { status: 400 });

    const { uploadJob, uploadId } = await createUploadJob({ filename: file.name, fileType: ext, fileSize: file.size });
    const dir = tempRoot();
    const safeName = `${uploadId}${ext}`;
    const dest = path.join(dir, safeName);
    const buf = Buffer.from(await file.arrayBuffer());
    fs.writeFileSync(dest, buf);
    await registerTempFile(uploadJob.id, dest, "ORIGINAL", file.size);

    // Create a KnowledgeSource in compliance review (pending).
    const { createSource } = await import("@/lib/knowledge");
    const src = await createSource({ title: file.name, sourceType: "DOCUMENT", discoveryMethod: "OWNER_UPLOAD", localFilePath: dest, ocrRequired: [".pdf",".jpg",".jpeg",".png"].includes(ext) });
    await (await import("@/lib/knowledge")).updateUploadJob(uploadId, { sourceId: src.source.id, status: "COMPLIANCE_REVIEW", complianceStatus: "PENDING" });

    return NextResponse.json({ ok: true, data: { uploadId, uploadJobId: uploadJob.id, sourceId: src.source.id } });
  } catch (e) {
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
      const job = await (await import("@/lib/knowledge")).getUploadJob(uploadId);
      return NextResponse.json({ ok: true, data: job });
    }
    const rows = await (await import("@/lib/knowledge")).listUploadJobs();
    return NextResponse.json({ ok: true, data: { rows, count: rows.length } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
