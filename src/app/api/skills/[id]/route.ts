import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { getSkill, updateSkill, publishVersion, deprecateSkill } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const skill = await getSkill(id);
    if (!skill) return NextResponse.json({ ok: false, error: "NOT_FOUND" }, { status: 404 });
    return NextResponse.json({ ok: true, data: skill });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    if (body.action === "publishVersion") {
      const r = await publishVersion(id, { content: body.content ?? "", changelog: body.changelog, newVersion: body.newVersion, createdBy: body.createdBy });
      return NextResponse.json({ ok: r.ok, data: r });
    }
    if (body.action === "deprecate") {
      const r = await deprecateSkill(id, body.reason);
      return NextResponse.json({ ok: r.ok, data: r });
    }
    const r = await updateSkill(id, body);
    return NextResponse.json({ ok: r.ok, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
