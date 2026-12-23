import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { reconcileWorkflows } from "@/lib/workflow/engine";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

/** Manual reconcile trigger (also runs automatically on every boot). */
export async function POST() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const res = await reconcileWorkflows();
    await audit("USER", "WORKFLOW_RECONCILE", "Workflow", "-", `reconciled ${res.reclaimed} interrupted workflow(s)`, {});
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}
