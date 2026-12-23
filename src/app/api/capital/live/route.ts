import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import {
  setLiveEnabled, verifyLiveBrokerBalance, markLiveBrokerUnavailable, getCapitalOverview,
} from "@/lib/capital";
export const runtime = "nodejs";

/** Live account controls: disabled by default. Enabling requires explicit Boss
 * confirmation AND a fresh verified broker balance. Effective live budget is
 * MIN(Boss allocation, verified broker available capital). */
export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const action = String(body.action || "").toUpperCase();
    let res: any;
    if (action === "ENABLE" || action === "DISABLE") {
      res = await setLiveEnabled({
        enabled: action === "ENABLE", actor: "BOSS", confirm: body.confirm === true,
        reason: body.reason ? String(body.reason).slice(0, 300) : undefined,
      });
    } else if (action === "VERIFY_BROKER") {
      if (body.availableCapital == null) return fail("INVALID_AMOUNT", "availableCapital is required", 400);
      res = await verifyLiveBrokerBalance({
        availableCapital: body.availableCapital, source: body.source ? String(body.source).slice(0, 80) : "BROKER",
        actor: "BOSS",
      });
    } else if (action === "BROKER_UNAVAILABLE") {
      res = await markLiveBrokerUnavailable(String(body.reason || "Broker balance unavailable").slice(0, 300), "BOSS");
    } else {
      return fail("BAD_REQUEST", "action must be ENABLE | DISABLE | VERIFY_BROKER | BROKER_UNAVAILABLE", 400);
    }
    if (!res.ok) {
      const status = res.code === "UNAUTHORIZED_ACTOR" ? 403 : res.code === "CONFIRMATION_REQUIRED" ? 428 : 422;
      return fail(res.code, res.detail, status);
    }
    const overview = await getCapitalOverview();
    return ok({ ...res, overview });
  } catch (e) {
    return handleError(e);
  }
}
