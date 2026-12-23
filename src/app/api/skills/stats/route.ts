import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { skillStats, suggestImprovements } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const stats = await skillStats();
    const suggestions = await suggestImprovements();
    return NextResponse.json({ ok: true, data: { stats, suggestions } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
