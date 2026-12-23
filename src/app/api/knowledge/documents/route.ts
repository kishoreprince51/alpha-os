import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { kisDocuments, deleteDocument, reindexDocument, ingestDocument } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const collection = url.searchParams.get("collection") ?? undefined;
    const limit = Number(url.searchParams.get("limit") ?? 100);
    const docs = await kisDocuments(collection, limit);
    return NextResponse.json({ ok: true, data: { documents: docs, count: docs.length } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    if (body?.action === "delete" && body?.id) {
      const res = await deleteDocument(String(body.id));
      return NextResponse.json({ ok: res.ok, data: res });
    }
    if (body?.action === "reindex" && body?.id) {
      const res = await reindexDocument(String(body.id));
      return NextResponse.json({ ok: res.ok, data: res });
    }
    // Default: ingest a single document.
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
      metadata: body.metadata && typeof body.metadata === "object" ? body.metadata : {},
    });
    return NextResponse.json({ ok: res.ok, data: res });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
