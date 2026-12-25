import { ownerGuard } from "@/lib/auth";
import { ok, handleError } from "@/lib/api";
import { setBossControl } from "@/lib/boss/controls";
import { db } from "@/lib/db";
export const runtime = "nodejs";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const controls = await db.bossControl.findMany({ orderBy: [{ scope: "asc" }, { target: "asc" }] });
    return ok({ controls });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await req.json().catch(() => ({}));
    const scope = String(body?.scope ?? "").trim().toUpperCase();
    const target = String(body?.target ?? "ALL").trim().toUpperCase();
    const paused = !!body?.paused;
    const reason = body?.reason ? String(body.reason).trim().slice(0, 500) : null;
    const result = await setBossControl({ scope: scope as any, target, paused, reason: reason ?? undefined });
    return ok(result);
  } catch (e) {
    return handleError(e);
  }
}
