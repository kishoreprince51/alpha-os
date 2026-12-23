import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET() {
  const denied = await requireOwner();
  if (denied) return denied;
  return NextResponse.json({ message: "Alpha OS API", liveTradingEnabled: false });
}
