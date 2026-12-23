import { ownerGuard } from "@/lib/auth";
/**
 * INVESTMENT OFFICE v4 — CEO Knowledge Base (retrieval layer).
 * GET  : index statistics (chunk counts per type, FTS sync state).
 * POST : { action: "search", q, visibility? } — hybrid BM25 + recency
 *        retrieval with human-readable citations (the same layer the CEO
 *          chat answers from; OWNER visibility sees owner-private chunks);
 *        { action: "backfill" } — (re)index existing company records
 *          (idempotent: unchanged documents are skipped by content hash).
 */
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { retrieve, knowledgeStats, backfillKnowledge, citeLabel } from "@/lib/office/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const stats = await knowledgeStats();
    return ok({
      ...stats,
      explanation: "Zero-budget retrieval over SQLite: chunks in KnowledgeChunk + an FTS5 virtual table (BM25, porter+unicode61). Hybrid score = 0.8*lexical + 0.2*recency, weighted per type. Owner-private chunks (conversations, finance) are never returned to office-wide consumers.",
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const action = String(body.action ?? "");

    if (action === "search") {
      const q = String(body.q ?? "").trim().slice(0, 400);
      if (!q) return fail("BAD_VALUE", "q is required");
      const visibility = body.visibility === "OFFICE" ? "OFFICE" : "OWNER";
      const chunks = await retrieve(q, { limit: Math.min(20, Number(body.limit) || 8), visibility });
      return ok({
        q,
        visibility,
        results: chunks.map((c) => ({
          citation: citeLabel(c),
          refType: c.refType, refId: c.refId, dayKey: c.dayKey,
          deptKey: c.deptKey, visibility: c.visibility,
          score: c.score, bm25Rank: c.bm25Rank,
          content: c.content,
        })),
      });
    }

    if (action === "backfill") {
      const indexed = await backfillKnowledge({
        chats: body.chats ?? undefined,
        noticeboard: body.noticeboard ?? undefined,
        meetings: body.meetings ?? undefined,
        recommendations: body.recommendations ?? undefined,
        managerMessages: body.managerMessages ?? undefined,
      });
      const stats = await knowledgeStats();
      await audit("OWNER", "KNOWLEDGE_BACKFILL", "KnowledgeChunk", "knowledge_fts",
        `CEO knowledge backfill: ${Object.entries(indexed).filter(([, n]) => n > 0).map(([t, n]) => `${t}:${n}`).join(", ") || "nothing new (all unchanged)"}`, indexed);
      return ok({ indexed, stats });
    }

    return fail("BAD_ACTION", "expected search | backfill");
  } catch (e) {
    return handleError(e);
  }
}
