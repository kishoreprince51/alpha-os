import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { knowledgeToSkillDraft } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    if (!body.title || !body.query) return NextResponse.json({ ok: false, error: "title and query required" }, { status: 400 });
    const r = await knowledgeToSkillDraft({ title: String(body.title), category: body.category, query: String(body.query), agentRole: body.agentRole, createdBy: body.createdBy });
    return NextResponse.json({ ok: r.ok, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
