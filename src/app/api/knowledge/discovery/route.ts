import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { registerCandidate, listCandidates, submitCandidate, updateCandidateStatus } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const status = url.searchParams.get("status") ?? undefined;
    const topic = url.searchParams.get("topic") ?? undefined;
    const rows = await listCandidates({ status, topic });
    return NextResponse.json({ ok: true, data: { rows, count: rows.length } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    if (body.action === "submit" && body.candidateId) {
      const r = await submitCandidate(String(body.candidateId));
      return NextResponse.json({ ok: r.ok, data: r });
    }
    if (body.action === "status" && body.id && body.status) {
      const r = await updateCandidateStatus(String(body.id), String(body.status));
      return NextResponse.json({ ok: r.ok, data: r });
    }
    if (!body.topic || !body.title) return NextResponse.json({ ok: false, error: "topic and title required" }, { status: 400 });
    const r = await registerCandidate({ topic: String(body.topic), title: String(body.title), url: body.url, author: body.author, publisher: body.publisher, sourceType: body.sourceType, relevanceScore: body.relevanceScore, notes: body.notes, submittedBy: body.submittedBy });
    return NextResponse.json({ ok: r.ok, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
