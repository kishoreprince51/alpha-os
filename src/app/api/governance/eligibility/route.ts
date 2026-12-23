import { NextResponse } from "next/server";
import { checkLiveEligibility, setEligibility } from "@/lib/governance/deployment-gate";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const strategyId = url.searchParams.get("strategyId");
  if (!strategyId) return NextResponse.json({ error: "strategyId required" }, { status: 400 });
  const r = await checkLiveEligibility(strategyId, []);
  return NextResponse.json(r);
}

export async function POST(req: Request) {
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  const r = await setEligibility(body?.type ?? "strategy", String(body?.id ?? ""), String(body?.status ?? ""), body?.actor ?? "SYSTEM");
  return NextResponse.json({ ok: true, record: r });
}
