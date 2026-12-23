import { NextResponse } from "next/server";
import { adieHistory } from "@/lib/adie";
import { requireOwner } from "@/lib/api";

export async function GET() {
  const denied = await requireOwner();
  if (denied) return denied;
  return NextResponse.json({ records: await adieHistory(50) });
}
