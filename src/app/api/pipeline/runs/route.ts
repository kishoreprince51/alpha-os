import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOwner, parseStrictJson } from "@/lib/api";
import { queueResearchPipeline, listPipelineRuns } from "@/lib/pipeline/research";

const bodySchema = z.object({
  trigger: z.string().trim().regex(/^[A-Z_]{2,40}$/).optional(),
}).strict();

export async function GET() {
  const denied = await requireOwner();
  if (denied) return denied;
  const runs = await listPipelineRuns(30);
  return NextResponse.json({ runs });
}

export async function POST(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const parsed = await parseStrictJson(req, bodySchema);
  if (!parsed.ok) return parsed.response;
  const res = await queueResearchPipeline({ trigger: parsed.data.trigger ?? "MANUAL" });
  return NextResponse.json(res);
}
