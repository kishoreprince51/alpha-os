import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOwner, parseStrictJson } from "@/lib/api";
import { checkAction } from "@/lib/governance/constitutional-policy";

const bodySchema = z.object({
  agent: z.string().trim().min(1).max(80),
  action: z.string().trim().min(1).max(120),
  context: z.record(z.string(), z.unknown()).optional(),
}).strict();

export async function POST(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const parsed = await parseStrictJson(req, bodySchema);
  if (!parsed.ok) return parsed.response;
  const { agent, action, context } = parsed.data;
  const r = await checkAction(agent, action, context ?? {});
  return NextResponse.json(r);
}
