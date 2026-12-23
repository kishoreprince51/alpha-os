import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { createFinding, listFindings, approveFinding, rejectFinding, supersedeFinding, ingestValidatedFinding } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const status = url.searchParams.get("status") ?? undefined;
    const evidenceLabel = url.searchParams.get("evidence") ?? undefined;
    const rows = await listFindings({ status, evidenceLabel });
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
    if (body.action === "approve" && body.id) {
      const r = await approveFinding(String(body.id), String(body.approver ?? "OWNER"));
      return NextResponse.json({ ok: r.ok, data: r });
    }
    if (body.action === "reject" && body.id) {
      const r = await rejectFinding(String(body.id), body.notes);
      return NextResponse.json({ ok: r.ok, data: r });
    }
    if (body.action === "supersede" && body.oldId && body.newId) {
      const r = await supersedeFinding(String(body.oldId), String(body.newId));
      return NextResponse.json({ ok: r.ok, data: r });
    }
    if (body.action === "ingest" && body.id) {
      const r = await ingestValidatedFinding(String(body.id));
      const ok = (r as any).ok === true || (r as any).status === "STORED";
      return NextResponse.json({ ok, data: r });
    }
    const r = await createFinding(body);
    return NextResponse.json({ ok: r.ok, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
