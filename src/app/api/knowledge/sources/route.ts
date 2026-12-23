import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { listSources, getSource, createSource } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (id) {
      const s = await getSource(id);
      if (!s) return NextResponse.json({ ok: false, error: "NOT_FOUND" }, { status: 404 });
      return NextResponse.json({ ok: true, data: s });
    }
    const complianceStatus = url.searchParams.get("compliance") ?? undefined;
    const acquisitionStatus = url.searchParams.get("acquisition") ?? undefined;
    const rows = await listSources({ complianceStatus, acquisitionStatus });
    return NextResponse.json({ ok: true, data: { rows, count: rows.length } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    if (!body.title) return NextResponse.json({ ok: false, error: "title required" }, { status: 400 });
    const r = await createSource({ title: String(body.title), author: body.author, publisher: body.publisher, edition: body.edition, isbn: body.isbn, sourceUrl: body.sourceUrl, sourceType: body.sourceType, discoveryMethod: body.discoveryMethod, localFilePath: body.localFilePath, ocrRequired: body.ocrRequired, relevanceScore: body.relevanceScore, proposedScope: body.proposedScope });
    return NextResponse.json({ ok: r.ok, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
