import { NextResponse } from "next/server";
import { requireOwner, parseStrictJson, boundedJsonObject } from "@/lib/api";
import { adieClassify } from "@/lib/adie";

export async function POST(req: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const parsed = await parseStrictJson(req, boundedJsonObject);
  if (!parsed.ok) return parsed.response;
  return NextResponse.json(await adieClassify(parsed.data));
}
