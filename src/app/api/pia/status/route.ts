import { NextResponse } from "next/server";
import { piaStatus } from "@/lib/pia";

export async function GET() {
  return NextResponse.json(await piaStatus());
}
