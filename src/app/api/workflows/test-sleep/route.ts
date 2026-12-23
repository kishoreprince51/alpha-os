import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { createWorkflow, executeWorkflow } from "@/lib/workflow/engine";
import { ensureSchedulerKindsRegistered } from "@/lib/workflow/kinds";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

/**
 * TEST MODE ONLY (requires ALPHA_TEST_MODE=1 on the server).
 * Workflow test endpoint used by the crash-recovery suite to prove that a
 * SIGKILL mid-workflow loses no state and resumes on restart, that retries
 * are bounded, and that exhausted workflows dead-letter.
 */
export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    if (process.env.ALPHA_TEST_MODE !== "1") {
      return fail("TEST_MODE_DISABLED", "Set ALPHA_TEST_MODE=1 to use the workflow test endpoint", 403);
    }
    ensureSchedulerKindsRegistered(); // registers TEST_* kinds when ALPHA_TEST_MODE=1
    const body = await readJson(req);
    const kind = body.kind === "TEST_FAIL" ? "TEST_FAIL" : "TEST_SLEEP";
    const ms = Math.max(500, Math.min(Number(body.ms) || 2000, 60_000));
    const created = await createWorkflow(kind, { ms }, { trigger: "TEST", idemKey: body.idemKey ?? undefined });
    if (!created.created) return ok({ duplicate: true, workflowId: created.workflowId });
    const res = await executeWorkflow(created.workflowId);
    return ok({ duplicate: false, workflowId: created.workflowId, status: res.status, error: res.error });
  } catch (e) {
    return handleError(e);
  }
}
