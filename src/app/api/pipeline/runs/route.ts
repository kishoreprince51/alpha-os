import { NextResponse } from "next/server";
import { queueResearchPipeline, listPipelineRuns } from "@/lib/pipeline/research";

export async function GET() {
  const runs = await listPipelineRuns(30);
  return NextResponse.json({ runs });
}

export async function POST(req: Request) {
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  const res = await queueResearchPipeline({ trigger: body?.trigger ?? "MANUAL" });
  return NextResponse.json(res);
}
