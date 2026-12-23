import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { kisJobs, kisFailedJobs } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const failed = url.searchParams.get("failed") === "1";
    const limit = Number(url.searchParams.get("limit") ?? 50);
    const jobs = failed ? await kisFailedJobs(limit) : await kisJobs(limit);
    return NextResponse.json({ ok: true, data: { jobs, count: jobs.length } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
