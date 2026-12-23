import { NextResponse } from "next/server";
import { z } from "zod";
import { requireOwner, parseStrictJson } from "@/lib/api";
import { updateSuggestionStatus } from "@/lib/suggestions/engine";

const STATUSES = [
  "NEW", "UNDER_REVIEW", "VERIFIED", "APPROVED", "REJECTED",
  "EXPERIMENTING", "VALIDATION_FAILED", "IMPLEMENTED", "MONITORING", "ROLLED_BACK",
] as const;

const bodySchema = z.object({
  status: z.enum(STATUSES),
}).strict();

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await requireOwner();
  if (denied) return denied;
  const { id } = await ctx.params;
  const parsed = await parseStrictJson(req, bodySchema);
  if (!parsed.ok) return parsed.response;
  try {
    // Actor is derived server-side; callers cannot forge another actor.
    const s = await updateSuggestionStatus(id, parsed.data.status, "OWNER");
    return NextResponse.json({ suggestion: s });
  } catch (e) {
    if (e instanceof Error && e.message === "INVALID_STATUS") {
      return NextResponse.json({ ok: false, error: "INVALID_STATUS" }, { status: 400 });
    }
    throw e;
  }
}
