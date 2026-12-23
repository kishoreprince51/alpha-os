import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, handleError } from "@/lib/api";
import { workflowQueueStats } from "@/lib/workflow/engine";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const url = new URL(req.url);
    const status = url.searchParams.get("status");
    const kind = url.searchParams.get("kind");
    const limit = Math.min(Number(url.searchParams.get("limit") ?? 30), 100);
    const where: Record<string, unknown> = {};
    if (status) where.status = status;
    if (kind) where.kind = kind;
    const [rows, stats] = await Promise.all([
      db.workflow.findMany({
        where, orderBy: { createdAt: "desc" }, take: limit,
        select: {
          id: true, kind: true, status: true, idemKey: true, trigger: true, sessionId: true,
          currentStep: true, stepsDone: true, stepsTotal: true, attempt: true, error: true,
          createdAt: true, startedAt: true, finishedAt: true,
        },
      }),
      workflowQueueStats(),
    ]);
    const deadLetters = await db.deadLetter.findMany({
      where: { resolvedAt: null }, orderBy: { createdAt: "desc" }, take: 20,
    });
    return ok({ workflows: rows, stats, deadLetters });
  } catch (e) {
    return handleError(e);
  }
}
