import { NextResponse } from "next/server";
import { adieStatus } from "@/lib/adie";

export async function GET() {
  return NextResponse.json(await adieStatus());
}
