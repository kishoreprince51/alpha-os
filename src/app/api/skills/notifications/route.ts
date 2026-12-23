import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { listSkillNotifications } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const rows = await listSkillNotifications();
    return NextResponse.json({ ok: true, data: { rows, count: rows.length } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
