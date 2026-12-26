import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { searchKnowledgeDetailed, evaluateRetrieval } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    const action = String(body.action ?? "search");
    const query = String(body.q ?? body.query ?? "");
    if (action === "evaluate") {
      const res = await evaluateRetrieval({
        query,
        collections: Array.isArray(body.collections) ? body.collections : undefined,
        agentRole: body.agentRole ? String(body.agentRole) : undefined,
      });
      return NextResponse.json({ ok: true, data: res });
    }
    const agentRole = body.agentRole ? String(body.agentRole) : undefined;
    const filters = body.filters && typeof body.filters === "object" ? { ...body.filters } : {};
    if (body.department) filters.department = String(body.department);
    if (body.minScore != null && Number.isFinite(Number(body.minScore))) filters.minScore = Number(body.minScore);
    if (body.similarityThreshold != null && Number.isFinite(Number(body.similarityThreshold))) filters.similarityThreshold = Number(body.similarityThreshold);
    if (body.sourceFile) filters.sourceFile = String(body.sourceFile);
    if (body.documentId) filters.documentId = String(body.documentId);

    // Owner UI search (no agentRole) runs as OWNER principal. When previewing an
    // agent role, the server enforces agent permissions and never accepts a
    // client-supplied principal/allowOwnerScope flag.
    const out = await searchKnowledgeDetailed({
      query,
      collections: Array.isArray(body.collections) ? body.collections.map(String) : undefined,
      agentRole,
      topK: Number(body.topK ?? body.limit ?? 10),
      mode: (body.mode === "keyword" || body.mode === "semantic" || body.mode === "hybrid") ? body.mode : "hybrid",
      filters,
      versionAware: body.versionAware !== false,
      rerank: body.rerank === false ? false : undefined,
      principal: agentRole ? "AGENT" : "OWNER",
    });
    return NextResponse.json({
      ok: true,
      data: { results: out.results, count: out.results.length, meta: out.meta, warnings: out.meta.warnings },
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
