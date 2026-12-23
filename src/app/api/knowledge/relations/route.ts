import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { addRelation, listRelations, deleteRelation } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const fromDocId = url.searchParams.get("fromDocId") ?? undefined;
    const rows = await listRelations(fromDocId);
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
    if (body.action === "delete" && body.id) {
      const r = await deleteRelation(String(body.id));
      return NextResponse.json({ ok: r.ok, data: r });
    }
    if (!body.fromDocId || !body.relationType) return NextResponse.json({ ok: false, error: "fromDocId and relationType required" }, { status: 400 });
    const r = await addRelation({ fromDocId: String(body.fromDocId), toDocId: body.toDocId, toSkillId: body.toSkillId, toExperimentId: body.toExperimentId, relationType: String(body.relationType), notes: body.notes });
    return NextResponse.json({ ok: true, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
