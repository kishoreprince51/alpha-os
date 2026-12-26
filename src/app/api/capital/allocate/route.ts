import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { allocateCapital, getCapitalOverview } from "@/lib/capital";
export const runtime = "nodejs";

/**
 * Boss-only capital allocation. The actor is always the authenticated owner
 * ("BOSS"); any attempt to pass an agent/CEO actor is rejected. No agent can
 * call this route to increase its own budget.
 */
export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const claimedActor = body.actor != null ? String(body.actor).toUpperCase() : "BOSS";
    if (!["BOSS", "OWNER", "USER"].includes(claimedActor)) {
      return fail("UNAUTHORIZED_ACTOR", "Only Boss (owner) can allocate or change the trading budget", 403);
    }
    const rawAction = String(body.action ?? "SET").toUpperCase();
    const action = rawAction === "ALLOCATE" ? "SET" : rawAction;
    if (!["SET", "INCREASE", "DECREASE"].includes(action)) {
      return fail("INVALID_ACTION", "action must be ALLOCATE | SET | INCREASE | DECREASE", 400);
    }
    if (body.amount == null) return fail("INVALID_AMOUNT", "amount is required", 400);
    const scope = body.scope === "LIVE" ? "LIVE" : "PAPER";
    const res = await allocateCapital({
      scope,
      paperAccountId: body.paperAccountId ? String(body.paperAccountId) : undefined,
      action: action as "SET" | "INCREASE" | "DECREASE",
      amount: body.amount,
      actor: "BOSS",
      reason: body.reason ? String(body.reason).slice(0, 300) : undefined,
      confirm: body.confirm === true,
    });
    if (!res.ok) {
      const status = res.code === "UNAUTHORIZED_ACTOR" ? 403
        : res.code === "ALLOCATION_BELOW_COMMITTED" ? 409
        : res.code === "CONFIRMATION_REQUIRED" ? 428
        : res.code === "CAPITAL_LIMIT_EXCEEDED" ? 422 : 422;
      return fail(res.code, res.detail, status);
    }
    const overview = await getCapitalOverview();
    return ok({ ...res, overview });
  } catch (e) {
    return handleError(e);
  }
}
