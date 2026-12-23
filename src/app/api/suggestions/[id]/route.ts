import { NextResponse } from "next/server";
import { updateSuggestionStatus } from "@/lib/suggestions/engine";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }
  const s = await updateSuggestionStatus(id, String(body?.status ?? ""), body?.actor ?? "OWNER");
  return NextResponse.json({ suggestion: s });
}
