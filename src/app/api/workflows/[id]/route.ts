import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const { id } = await params;
    const wf = await db.workflow.findUnique({
      where: { id },
      include: {
        steps: { orderBy: { seq: "asc" } },
        events: { orderBy: { ts: "asc" }, take: 200 },
      },
    });
    if (!wf) return fail("WORKFLOW_NOT_FOUND", `no workflow with id ${id}`, 404);
    return ok({
      workflow: {
        id: wf.id, kind: wf.kind, status: wf.status, idemKey: wf.idemKey, trigger: wf.trigger,
        sessionId: wf.sessionId, currentStep: wf.currentStep, attempt: wf.attempt, maxResumes: wf.maxResumes,
        error: wf.error, createdAt: wf.createdAt, startedAt: wf.startedAt, finishedAt: wf.finishedAt,
        input: JSON.parse(wf.inputJson || "{}"),
      },
      steps: wf.steps.map((s) => ({
        seq: s.seq, name: s.name, status: s.status, attempt: s.attempt, maxAttempts: s.maxAttempts,
        error: s.error, startedAt: s.startedAt, finishedAt: s.finishedAt,
        output: (() => { try { return JSON.parse(s.outputJson || "{}"); } catch { return {}; } })(),
      })),
      events: wf.events.map((e) => ({ ts: e.ts, type: e.type, detail: e.detail })),
    });
  } catch (e) {
    return handleError(e);
  }
}
