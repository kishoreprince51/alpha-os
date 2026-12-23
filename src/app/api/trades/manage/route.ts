import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { managePosition } from "@/lib/decision";
import { audit } from "@/lib/audit";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

/** TRADE MANAGEMENT tick — runs the trade manager (break-even arming, profit
 * protection, ATR/swing/step trailing, partial booking) plus the independent
 * exit engine (mandatory stop/target/time/regime/integrity exits) for ONE open
 * position, using labeled office prices. The engine's advisory actions are
 * returned for the desk to act on; MANDATORY exits are flagged overridable:
 * false — no actor (user or AI) may ignore them. */
export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const positionId = String(body.positionId || "");
    const actor = body.actor ? String(body.actor) : "SYSTEM";
    if (!positionId) return fail("BAD_REQUEST", "need { positionId }");
    const out = await managePosition(positionId, actor);
    if (!out.ok) return fail(out.error, "position not found or price unavailable", 404);
    const final = (out.data as any).final ?? {};
    if (final.action && final.action !== "MONITOR") {
      await audit(actor, "TRADE_MANAGEMENT_ACTION", "PaperPosition", positionId,
        `${final.action}${final.new_stop ? ` → stop ₹${final.new_stop}` : ""}: ${final.detail ?? ""}`,
        { mandatory: final.mandatory ?? false, overridable: final.overridable ?? true });
    }
    return ok(out.data);
  } catch (e) {
    return handleError(e);
  }
}
