import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { approveRecommendation } from "@/lib/paper";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const { id } = await params;
    const body = await readJson(req);
    const confirm = body.confirm;
    if (confirm !== true) {
      return fail("CONFIRMATION_REQUIRED",
        "Approving a paper order requires { confirm: true } in the body — this mirrors the explicit human-approval requirement.", 428);
    }
    const res = await approveRecommendation(id);
    if (!res.ok) {
      const status = res.error === "RISK_BLOCKED" ? 422
        : res.error === "KILL_SWITCH_ENGAGED" ? 423
        : res.error === "DUPLICATE_ORDER" ? 409
        : 400;
      return fail(res.error ?? "ERROR", (res as any).detail ?? "", status);
    }
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}
