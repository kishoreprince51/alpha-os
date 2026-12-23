import { NextResponse } from "next/server";
import { piaCoordinate } from "@/lib/pia";

export async function POST() {
  return NextResponse.json(await piaCoordinate());
}
