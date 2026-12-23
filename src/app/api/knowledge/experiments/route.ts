import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { createExperiment, listExperiments, updateExperiment, ingestFailedExperiment } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const status = url.searchParams.get("status") ?? undefined;
    const strategyName = url.searchParams.get("strategy") ?? undefined;
    const rows = await listExperiments({ status, strategyName });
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
      const r = await updateExperiment(String(body.id), body);
      return NextResponse.json({ ok: r.ok, data: r });
    }
    if (body.action === "ingestFailed" && body.id) {
      const r = await ingestFailedExperiment(String(body.id));
      const ok = (r as any).ok === true || (r as any).status === "STORED";
      return NextResponse.json({ ok, data: r });
    }
    const r = await createExperiment(body);
    return NextResponse.json({ ok: r.ok, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
