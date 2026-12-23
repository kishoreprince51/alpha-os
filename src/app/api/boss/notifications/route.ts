import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { listBossNotifications } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const type = url.searchParams.get("type") ?? undefined;
    const rows = await listBossNotifications({ type });
    return NextResponse.json({ ok: true, data: { rows, count: rows.length } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
