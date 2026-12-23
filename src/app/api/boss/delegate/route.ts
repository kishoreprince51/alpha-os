import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { delegateFromBoss } from "@/lib/chief/boss";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const res = await delegateFromBoss({
      targetId: String(body.targetId || ""),
      objective: String(body.objective || ""),
      symbol: body.symbol ? String(body.symbol) : undefined,
      priority: body.priority === "HIGH" || body.priority === "LOW" ? body.priority : "NORMAL",
      taskKind: body.taskKind ? String(body.taskKind) : undefined,
    });
    if (!res.ok) {
      const status = res.error === "UNKNOWN_TARGET" ? 404 : res.error === "DELEGATION_NOT_ALLOWED" ? 403 : 400;
      return fail(res.error, res.detail ?? "", status);
    }
    return ok(res);
  } catch (e) {
    return handleError(e);
  }
}
