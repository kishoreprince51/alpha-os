import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/api";
import { piaCoordinate } from "@/lib/pia";

export async function POST() {
  const denied = await requireOwner();
  if (denied) return denied;
  return NextResponse.json(await piaCoordinate());
}
