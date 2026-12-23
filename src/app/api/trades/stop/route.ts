import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { modifyPositionStop } from "@/lib/decision";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

/** STOP-LOSS CONFIGURATION endpoint — every stop modification goes through the
 * engine's no-widening gate (safety rules R1–R8): geometry validated against
 * direction, tick-size compliance, never widened on a losing trade, never
 * beyond the original risk authorization; refusals are persisted as blocked
 * TradeEvents and audited. A USER and an AGENT:<role> actor meet exactly the
 * same gate — the endpoint cannot tell them apart, which is the point. */
export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const positionId = String(body.positionId || "");
    const stop = Number(body.stop);
    const reason = String(body.reason || "").trim();
    const actor = body.actor ? String(body.actor) : "USER";
    if (!positionId) return fail("BAD_REQUEST", "need { positionId, stop, reason }");
    if (!Number.isFinite(stop) || stop <= 0) {
      return fail("BAD_REQUEST", "stop must be a finite positive price");
    }
    if (!reason) return fail("BAD_REQUEST", "a reason is required for every stop change (audit trail)");
    const out = await modifyPositionStop(positionId, stop, reason, actor);
    if (!out.ok) {
      // refusal is a documented outcome (STOP_CHANGE_REFUSED etc.), not a crash
      return fail(out.error, out.detail || "stop modification refused by the stop engine", 422);
    }
    return ok(out);
  } catch (e) {
    return handleError(e);
  }
}
