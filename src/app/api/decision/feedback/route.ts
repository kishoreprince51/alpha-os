import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOwner, parseStrictJson } from "@/lib/api";
import { adieFeedback } from "@/lib/adie";

const bodySchema = z.object({
  id: z.string().trim().min(1).max(120),
  outcome: z.record(z.string(), z.unknown()),
}).strict();

export async function POST(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const parsed = await parseStrictJson(req, bodySchema);
  if (!parsed.ok) return parsed.response;
  return NextResponse.json(await adieFeedback(parsed.data.id, parsed.data.outcome));
}
