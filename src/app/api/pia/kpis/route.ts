import { NextResponse } from "next/server";
import { piaKpis } from "@/lib/pia";

export async function GET() {
  return NextResponse.json(await piaKpis());
}
