import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { classifyAndRoute, listRoutingTasks, updateRoutingTask } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const status = url.searchParams.get("status") ?? undefined;
    const destinationAgent = url.searchParams.get("agent") ?? undefined;
    const documentId = url.searchParams.get("documentId") ?? undefined;
    const rows = await listRoutingTasks({ status, destinationAgent, documentId });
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
    if (body.action === "classify" && body.documentId) {
      const r = await classifyAndRoute(String(body.documentId), { priority: body.priority });
      return NextResponse.json({ ok: r.ok, data: r });
    }
    if (body.action === "update" && body.id) {
      const r = await updateRoutingTask(String(body.id), body);
      return NextResponse.json({ ok: true, data: r });
    }
    return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
