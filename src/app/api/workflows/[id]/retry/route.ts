import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { requeueWorkflow } from "@/lib/workflow/engine";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

/** Manual, audited recovery of a failed/dead-lettered workflow. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const { id } = await params;
    const res = await requeueWorkflow(id, "USER");
    await audit("USER", "WORKFLOW_REQUEUE", "Workflow", id, `requeue → ${res.status}${res.reason ? ` (${res.reason})` : ""}`, {});
    if (res.reason) return fail(res.reason.split(":")[0], res.reason, 409);
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}
