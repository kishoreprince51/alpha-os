import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { readJson } from "@/lib/api";
import { listAllPermissions, grantAccess, revokeAccess, listAccess } from "@/lib/knowledge";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const agent = url.searchParams.get("agent");
    const data = agent ? await listAccess(agent) : await listAllPermissions();
    return NextResponse.json({ ok: true, data });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const body = await readJson(req);
    const action = String(body.action ?? "grant");
    const agentRole = String(body.agentRole ?? "");
    const collection = String(body.collection ?? "");
    if (!agentRole || !collection) return NextResponse.json({ ok: false, error: "agentRole and collection required" }, { status: 400 });
    const res = action === "revoke"
      ? await revokeAccess(agentRole, collection, "OWNER_WEB")
      : await grantAccess(agentRole, collection, "OWNER_WEB");
    return NextResponse.json({ ok: res.ok, data: res });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 });
  }
}
