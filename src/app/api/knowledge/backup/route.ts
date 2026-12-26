import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { backupKnowledge, restoreKnowledge, listKnowledgeBackups } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    return NextResponse.json({ ok: true, data: { backups: listKnowledgeBackups() } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    if (body?.action === "restore") {
      if (!body.filePath || typeof body.filePath !== "string") {
        return NextResponse.json({ ok: false, error: "filePath required (a file listed by GET /api/knowledge/backup)" }, { status: 400 });
      }
      const res = await restoreKnowledge({ filePath: body.filePath });
      return NextResponse.json({ ok: res.ok, data: res }, { status: res.ok ? 200 : 400 });
    }
    const res = await backupKnowledge();
    return NextResponse.json({ ok: res.ok, data: res }, { status: res.ok ? 200 : 500 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
