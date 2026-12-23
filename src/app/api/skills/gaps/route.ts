import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { createSkillGap, listSkillGaps, resolveSkillGap } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const status = url.searchParams.get("status") ?? undefined;
    const rows = await listSkillGaps({ status });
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
    if (body.action === "resolve" && body.gapId && body.skillId) {
      const r = await resolveSkillGap(String(body.gapId), String(body.skillId));
      return NextResponse.json({ ok: r.ok, data: r });
    }
    if (!body.topic) return NextResponse.json({ ok: false, error: "topic required" }, { status: 400 });
    const r = await createSkillGap({ topic: String(body.topic), description: body.description, identifiedBy: body.identifiedBy, priority: body.priority });
    return NextResponse.json({ ok: r.ok, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
