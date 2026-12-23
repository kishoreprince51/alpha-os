import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError } from "@/lib/api";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const { id } = await params;
    const session = await db.committeeSession.findUnique({
      where: { id },
      include: { messages: { orderBy: { seq: "asc" } } },
    });
    if (!session) return fail("NOT_FOUND", id, 404);
    const recommendation = session.recommendationId
      ? await db.recommendation.findUnique({ where: { id: session.recommendationId } })
      : null;
    return ok({
      session: {
        id: session.id, symbol: session.symbol, status: session.status, mode: session.mode,
        decision: session.decision, startedAt: session.startedAt, finishedAt: session.finishedAt,
        durationMs: session.durationMs, llmCalls: session.llmCalls, error: session.error,
      },
      messages: session.messages.map((m) => ({
        seq: m.seq, role: m.agentRole, name: m.agentName, phase: m.phase,
        round: m.roundNo, content: m.content, verdict: m.verdict, confidence: m.confidence,
        evidence: JSON.parse(m.evidenceJson || "{}"), createdAt: m.createdAt,
      })),
      recommendation: recommendation
        ? { id: recommendation.id, payload: JSON.parse(recommendation.payloadJson), status: recommendation.status }
        : null,
    });
  } catch (e) {
    return handleError(e);
  }
}
