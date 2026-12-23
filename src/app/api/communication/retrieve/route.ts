import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { retrieveContext, assembleContextText } from "@/lib/communication";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    const agentRole = String(body.agentRole ?? "BOSS");
    const ownerMessage = String(body.ownerMessage ?? body.q ?? "");
    const bundle = await retrieveContext({
      agentRole,
      ownerMessage,
      collections: Array.isArray(body.collections) ? body.collections : undefined,
      topK: Number(body.topK ?? 8),
      timeoutMs: Number(body.timeoutMs ?? 4000),
    });
    return NextResponse.json({ ok: true, data: { bundle, contextText: assembleContextText(bundle) } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
