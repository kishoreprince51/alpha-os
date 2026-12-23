import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { addTestResult, listTestResults } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const skillId = url.searchParams.get("skillId");
    if (!skillId) return NextResponse.json({ ok: false, error: "skillId required" }, { status: 400 });
    const rows = await listTestResults(skillId);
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
    if (!body.skillId || !body.testName) return NextResponse.json({ ok: false, error: "skillId and testName required" }, { status: 400 });
    const r = await addTestResult(String(body.skillId), { testName: String(body.testName), passed: !!body.passed, details: body.details, runBy: body.runBy });
    return NextResponse.json({ ok: r.ok, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
