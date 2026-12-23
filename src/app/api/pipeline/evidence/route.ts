import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOwner, parseStrictJson } from "@/lib/api";
import { db } from "@/lib/db";

const bodySchema = z.object({
  claim: z.string().trim().min(1).max(2000),
  sourceType: z.string().trim().regex(/^[A-Z_]{2,40}$/).optional(),
  source: z.string().trim().min(1).max(200).optional(),
  state: z.enum(["VERIFIED", "UNVERIFIED", "REJECTED", "STALE"]).optional(),
  detail: z.record(z.string(), z.unknown()).optional(),
}).strict();

export async function GET() {
  const denied = await requireOwner();
  if (denied) return denied;
  const records = await db.evidenceRecord.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  return NextResponse.json({ records });
}

export async function POST(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const parsed = await parseStrictJson(req, bodySchema);
  if (!parsed.ok) return parsed.response;
  const body = parsed.data;
  const rec = await db.evidenceRecord.create({
    data: {
      claim: body.claim,
      source: body.source ?? "INTERNAL",
      sourceType: body.sourceType ?? "INTERNAL",
      state: body.state ?? "UNVERIFIED",
      detailJson: JSON.stringify(body.detail ?? {}),
    },
  });
  return NextResponse.json({ record: rec });
}
