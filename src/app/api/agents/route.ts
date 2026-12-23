import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { listAgents, getAgent, updateAgentStatus, listTasks } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const role = url.searchParams.get("role");
    if (role) {
      const a = await getAgent(role);
      const tasks = await listTasks(role, 20);
      return NextResponse.json({ ok: true, data: { agent: a, tasks } });
    }
    const rows = await listAgents();
    return NextResponse.json({ ok: true, data: { rows, count: rows.length } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await (await import("@/lib/api")).readJson(req);
    if (body.action === "status" && body.role && body.status) {
      const r = await updateAgentStatus(String(body.role), String(body.status));
      return NextResponse.json({ ok: true, data: r });
    }
    return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
