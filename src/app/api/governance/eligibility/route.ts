import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOwner, parseStrictJson } from "@/lib/api";
import { checkLiveEligibility, setEligibility } from "@/lib/governance/deployment-gate";

const bodySchema = z.object({
  type: z.enum(["strategy", "indicator"]),
  id: z.string().trim().min(1).max(120),
  status: z.string().trim().regex(/^[A-Z_]{2,40}$/),
}).strict();

export async function GET(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const url = new URL(req.url);
  const strategyId = url.searchParams.get("strategyId");
  if (!strategyId) return NextResponse.json({ error: "strategyId required" }, { status: 400 });
  const r = await checkLiveEligibility(strategyId, []);
  return NextResponse.json(r);
}

export async function POST(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const parsed = await parseStrictJson(req, bodySchema);
  if (!parsed.ok) return parsed.response;
  const { type, id, status } = parsed.data;
  // Actor is always the authenticated owner; caller-supplied actor is rejected.
  const r = await setEligibility(type, id, status, "OWNER");
  return NextResponse.json({ ok: true, record: r });
}
