import { NextResponse } from "next/server";
import { isCompanion, companionHistory } from "@/lib/companions";
import { requireOwner } from "@/lib/api";

export async function GET(_req: Request, ctx: { params: Promise<{ agent: string }> }) {
  const denied = await requireOwner();
  if (denied) return denied;
  const { agent } = await ctx.params;
  const id = agent.toUpperCase();
  if (!isCompanion(id)) return NextResponse.json({ error: "unknown companion" }, { status: 404 });
  const history = await companionHistory(id as any);
  return NextResponse.json({ agent: id, history });
}
