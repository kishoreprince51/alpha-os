import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { listAgentKnowledgeProfiles, retrieveForAgent } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    return NextResponse.json({ ok: true, data: { profiles: listAgentKnowledgeProfiles() } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}

/**
 * Run retrieval as a named agent. Permissions are resolved from the agent
 * profile on the server. A client cannot request OWNER scope or bypass
 * collection/document ACLs.
 */
export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    const agentRole = String(body.agentRole ?? "").trim();
    const query = String(body.query ?? body.q ?? "").trim();
    if (!agentRole) return NextResponse.json({ ok: false, error: "agentRole required" }, { status: 400 });
    if (!query) return NextResponse.json({ ok: false, error: "query required" }, { status: 400 });
    const filters = body.filters && typeof body.filters === "object" ? { ...body.filters } : undefined;
    const res = await retrieveForAgent({
      agentRole,
      query,
      topK: Number(body.topK ?? 8),
      mode: (body.mode === "keyword" || body.mode === "semantic" || body.mode === "hybrid") ? body.mode : "hybrid",
      collections: Array.isArray(body.collections) ? body.collections.map(String) : undefined,
      filters,
      // Trusted server rule: only owner-facing executive profiles are owner context;
      // client input is never used to grant owner scope.
    });
    if (!res.ok) return NextResponse.json({ ok: false, error: res.error ?? "RETRIEVAL_FAILED", data: res }, { status: 400 });
    return NextResponse.json({ ok: true, data: res });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
