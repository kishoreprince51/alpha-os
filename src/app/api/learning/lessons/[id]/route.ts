import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError } from "@/lib/api";
import { lessonEvidence } from "@/lib/learning/memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const { id } = await ctx.params;
    const res = await lessonEvidence(id);
    return res ? ok(res) : fail("LESSON_NOT_FOUND", id, 404);
  } catch (e) {
    return handleError(e);
  }
}
