import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { getRestrictedProvenance } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const sourceId = url.searchParams.get("sourceId");
    if (!sourceId) return NextResponse.json({ ok: false, error: "sourceId required" }, { status: 400 });
    const p = await getRestrictedProvenance(sourceId);
    return NextResponse.json({ ok: true, data: p });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
