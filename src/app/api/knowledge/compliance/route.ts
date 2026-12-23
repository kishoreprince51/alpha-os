import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { setComplianceStatus, listComplianceDecisions, canProcess } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const sourceId = url.searchParams.get("sourceId");
    if (sourceId && url.searchParams.get("decisions") === "1") {
      const rows = await listComplianceDecisions(sourceId);
      return NextResponse.json({ ok: true, data: { rows, count: rows.length } });
    }
    if (sourceId) {
      const allowed = await canProcess(sourceId);
      return NextResponse.json({ ok: true, data: { canProcess: allowed } });
    }
    return NextResponse.json({ ok: true, data: {} });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    if (!body.sourceId || !body.status) return NextResponse.json({ ok: false, error: "sourceId and status required" }, { status: 400 });
    const r = await setComplianceStatus(String(body.sourceId), { status: String(body.status), reason: body.reason, reviewer: body.reviewer, conditions: body.conditions, decision: body.decision });
    return NextResponse.json({ ok: r.ok, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
