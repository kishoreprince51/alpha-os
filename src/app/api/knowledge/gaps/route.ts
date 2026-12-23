import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { createKnowledgeGap, listKnowledgeGaps, updateKnowledgeGap } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const status = url.searchParams.get("status") ?? undefined;
    const priority = url.searchParams.get("priority") ?? undefined;
    const rows = await listKnowledgeGaps({ status, priority });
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
    if (body.action === "update" && body.id) {
      const r = await updateKnowledgeGap(String(body.id), body);
      return NextResponse.json({ ok: r.ok, data: r });
    }
    if (!body.topic) return NextResponse.json({ ok: false, error: "topic required" }, { status: 400 });
    const r = await createKnowledgeGap({ topic: String(body.topic), description: body.description, identifiedBy: body.identifiedBy, priority: body.priority });
    return NextResponse.json({ ok: r.ok, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
