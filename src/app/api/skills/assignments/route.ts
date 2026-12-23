import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { assignSkill, listAssignments, revokeAssignment } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const agentRole = url.searchParams.get("agent") ?? undefined;
    const rows = await listAssignments(agentRole);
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
    if (body.action === "revoke" && body.skillId && body.agentRole) {
      const r = await revokeAssignment(String(body.skillId), String(body.agentRole));
      return NextResponse.json({ ok: r.ok, data: r });
    }
    if (!body.skillId || !body.agentRole) return NextResponse.json({ ok: false, error: "skillId and agentRole required" }, { status: 400 });
    const r = await assignSkill(String(body.skillId), String(body.agentRole), body.assignedBy);
    return NextResponse.json({ ok: r.ok, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
