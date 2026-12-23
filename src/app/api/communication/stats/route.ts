import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { communicationStats } from "@/lib/communication";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    return NextResponse.json({ ok: true, data: await communicationStats() });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
