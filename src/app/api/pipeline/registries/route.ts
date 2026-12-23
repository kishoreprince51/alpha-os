import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET() {
  const [strategies, indicators] = await Promise.all([
    db.strategyRegistry.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    db.indicatorRegistry.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  return NextResponse.json({ strategies, indicators });
}
