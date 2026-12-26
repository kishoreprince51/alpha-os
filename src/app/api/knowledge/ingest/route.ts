import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { ingestBatch, ingestDocument } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    if (Array.isArray(body.documents)) {
      const inputs = body.documents.map((d: any) => ({
        collection: String(d.collection ?? ""),
        title: String(d.title ?? "Untitled"),
        content: String(d.content ?? ""),
        sourceUrl: d.sourceUrl ?? null,
        sourceType: d.sourceType ?? "INTERNAL",
        repoName: d.repoName ?? null,
        commitSha: d.commitSha ?? null,
        version: d.version ?? "1.0.0",
        licence: d.licence ?? null,
        validationStatus: d.validationStatus,
        trustLevel: d.trustLevel,
        verified: d.verified === true,
        department: d.department != null ? String(d.department) : undefined,
        accessScope: d.accessScope != null ? String(d.accessScope) : undefined,
        ownerKey: d.ownerKey != null ? String(d.ownerKey) : undefined,
        sourceFile: d.sourceFile != null ? String(d.sourceFile) : null,
        mimeType: d.mimeType != null ? String(d.mimeType) : null,
        metadata: d.metadata && typeof d.metadata === "object" ? d.metadata : {},
      }));
      const res = await ingestBatch(inputs);
      return NextResponse.json({ ok: true, data: res });
    }
    // single
    const res = await ingestDocument({
      collection: String(body.collection ?? ""),
      title: String(body.title ?? "Untitled"),
      content: String(body.content ?? ""),
      sourceUrl: body.sourceUrl ?? null,
      sourceType: body.sourceType ?? "INTERNAL",
      repoName: body.repoName ?? null,
      commitSha: body.commitSha ?? null,
      version: body.version ?? "1.0.0",
      licence: body.licence ?? null,
      validationStatus: body.validationStatus,
      trustLevel: body.trustLevel,
      verified: body.verified === true,
      department: body.department != null ? String(body.department) : undefined,
      accessScope: body.accessScope != null ? String(body.accessScope) : undefined,
      ownerKey: body.ownerKey != null ? String(body.ownerKey) : undefined,
      sourceFile: body.sourceFile != null ? String(body.sourceFile) : null,
      mimeType: body.mimeType != null ? String(body.mimeType) : null,
      metadata: body.metadata && typeof body.metadata === "object" ? body.metadata : {},
    });
    return NextResponse.json({ ok: res.ok, data: res });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
