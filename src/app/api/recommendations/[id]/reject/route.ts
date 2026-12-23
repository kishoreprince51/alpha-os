import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { rejectRecommendation } from "@/lib/paper";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const { id } = await params;
    const body = await readJson(req);
    const res = await rejectRecommendation(id, body.note);
    if (!res.ok) return fail(res.error, "", 400);
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}
