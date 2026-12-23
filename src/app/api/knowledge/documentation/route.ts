import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { processSource, listDocumentationJobs } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const status = url.searchParams.get("status") ?? undefined;
    const sourceId = url.searchParams.get("sourceId") ?? undefined;
    const rows = await listDocumentationJobs({ status, sourceId });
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
    if (!body.sourceId || !body.extractedText || !body.neutralTitle) return NextResponse.json({ ok: false, error: "sourceId, extractedText, neutralTitle required" }, { status: 400 });
    const r = await processSource(String(body.sourceId), {
      extractedText: String(body.extractedText),
      neutralTitle: String(body.neutralTitle),
      category: body.category,
      collection: body.collection,
      formulaText: body.formulaText,
      strategyName: body.strategyName,
      indicatorName: body.indicatorName,
    });
    return NextResponse.json({ ok: r.ok, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
