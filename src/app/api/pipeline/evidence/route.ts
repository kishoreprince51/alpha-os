import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET() {
  const records = await db.evidenceRecord.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  return NextResponse.json({ records });
}

export async function POST(req: Request) {
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  const rec = await db.evidenceRecord.create({
    data: {
      claim: String(body?.claim ?? "unspecified claim"),
      source: String(body?.source ?? "INTERNAL"),
      sourceType: String(body?.sourceType ?? "INTERNAL"),
      state: String(body?.state ?? "UNVERIFIED"),
      detailJson: JSON.stringify(body?.detail ?? {}),
    },
  });
  return NextResponse.json({ record: rec });
}
