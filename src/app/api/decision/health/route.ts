import { NextResponse } from "next/server";
import { adieHealth } from "@/lib/adie";

export async function GET() {
  return NextResponse.json(await adieHealth());
}
