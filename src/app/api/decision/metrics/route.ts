import { NextResponse } from "next/server";
import { adieMetrics } from "@/lib/adie";

export async function GET() {
  return NextResponse.json(await adieMetrics());
}
