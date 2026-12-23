import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { submitReview } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    if (!body.skillId || !body.reviewer || !body.decision) return NextResponse.json({ ok: false, error: "skillId, reviewer, decision required" }, { status: 400 });
    const r = await submitReview(String(body.skillId), { reviewer: String(body.reviewer), reviewerRole: body.reviewerRole, decision: body.decision, notes: body.notes });
    return NextResponse.json({ ok: r.ok, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
