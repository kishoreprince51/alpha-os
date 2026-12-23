import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { searchKnowledge, evaluateRetrieval } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    const action = String(body.action ?? "search");
    if (action === "evaluate") {
      const res = await evaluateRetrieval({
        query: String(body.q ?? body.query ?? ""),
        collections: Array.isArray(body.collections) ? body.collections : undefined,
        agentRole: body.agentRole ? String(body.agentRole) : undefined,
      });
      return NextResponse.json({ ok: true, data: res });
    }
    const results = await searchKnowledge({
      query: String(body.q ?? body.query ?? ""),
      collections: Array.isArray(body.collections) ? body.collections : undefined,
      agentRole: body.agentRole ? String(body.agentRole) : undefined,
      topK: Number(body.topK ?? body.limit ?? 10),
      mode: (body.mode === "keyword" || body.mode === "semantic" || body.mode === "hybrid") ? body.mode : "hybrid",
      filters: body.filters && typeof body.filters === "object" ? body.filters : undefined,
      versionAware: body.versionAware !== false,
    });
    return NextResponse.json({ ok: true, data: { results, count: results.length } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
