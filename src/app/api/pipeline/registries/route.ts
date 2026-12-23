import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireOwner } from "@/lib/api";

export async function GET() {
  const denied = await requireOwner();
  if (denied) return denied;
  const [strategies, indicators] = await Promise.all([
    db.strategyRegistry.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    db.indicatorRegistry.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  return NextResponse.json({ strategies, indicators });
}
