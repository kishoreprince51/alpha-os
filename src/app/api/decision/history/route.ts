import { NextResponse } from "next/server";
import { adieHistory } from "@/lib/adie";

export async function GET() {
  return NextResponse.json({ records: await adieHistory(50) });
}
