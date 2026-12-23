import { NextResponse } from "next/server";
import { isCompanion, companionHistory } from "@/lib/companions";

export async function GET(_req: Request, ctx: { params: Promise<{ agent: string }> }) {
  const { agent } = await ctx.params;
  const id = agent.toUpperCase();
  if (!isCompanion(id)) return NextResponse.json({ error: "unknown companion" }, { status: 404 });
  const history = await companionHistory(id as any);
  return NextResponse.json({ agent: id, history });
}
