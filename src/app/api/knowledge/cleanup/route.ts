import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { runCleanup, retryCleanup, detectOrphans } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const orphans = await detectOrphans();
    return NextResponse.json({ ok: true, data: { orphans, count: orphans.length } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    if (body.action === "retry" && body.uploadJobId) {
      const r = await retryCleanup(String(body.uploadJobId));
      return NextResponse.json({ ok: r.ok, data: r });
    }
    if (!body.uploadJobId) return NextResponse.json({ ok: false, error: "uploadJobId required" }, { status: 400 });
    const r = await runCleanup(String(body.uploadJobId));
    return NextResponse.json({ ok: r.ok, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
