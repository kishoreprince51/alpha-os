import { ownerGuard } from "@/lib/auth";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { setEmergencyLock, getCapitalOverview } from "@/lib/capital";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const engage = body.engage === true;
    if (engage && !body.reason) return fail("BAD_REQUEST", "engage requires a reason", 400);
    const res = await setEmergencyLock({
      engage,
      reason: body.reason ? String(body.reason).slice(0, 300) : undefined,
      actor: "BOSS",
      scope: body.scope === "LIVE" ? "LIVE" : "PAPER",
      paperAccountId: body.paperAccountId ? String(body.paperAccountId) : undefined,
    });
    if (!res.ok) return fail(res.code, res.detail, res.code === "UNAUTHORIZED_ACTOR" ? 403 : 422);
    const overview = await getCapitalOverview();
    return ok({ ...res, overview });
  } catch (e) {
    return handleError(e);
  }
}
