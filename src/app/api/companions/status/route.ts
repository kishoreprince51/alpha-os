import { NextResponse } from "next/server";
import { companionStatus } from "@/lib/companions";
import { db } from "@/lib/db";
import { requireOwner } from "@/lib/api";

async function ensureProfiles() {
  for (const [role, name, desc] of [
    ["FYNN", "Fynn", "Boss Companion / Personal AI Executive Assistant"],
    ["OLLIE", "Ollie", "Constitutional Guardian / Independent AI Watchdog"],
  ] as const) {
    await db.agentProfile.upsert({
      where: { role },
      create: { role, name, description: desc, weight: 1, enabled: true },
      update: { name, description: desc, enabled: true },
    });
  }
}

export async function GET() {
  const denied = await requireOwner();
  if (denied) return denied;
  await ensureProfiles();
  const [fynn, ollie] = await Promise.all([companionStatus("FYNN"), companionStatus("OLLIE")]);
  return NextResponse.json({ fynn, ollie });
}
