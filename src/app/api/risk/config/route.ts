import { ownerGuard } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

const NUMERIC_FIELDS: Array<[string, number, number]> = [
  ["maxRiskPerTradePct", 0.05, 2],
  ["dailyLossLimitPct", 0.1, 10],
  ["weeklyDdLimitPct", 0.5, 20],
  ["maxSingleStockPct", 1, 50],
  ["maxSectorPct", 5, 80],
  ["maxOpenPositions", 1, 25],
  ["maxDailyOrders", 1, 50],
  ["consecutiveLossDaysHalt", 1, 10],
  ["minRiskReward", 1, 5],
  ["eventBlockHoursBefore", 0, 72],
];

export async function PUT(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    const patch: Record<string, unknown> = {};
    if (body.capital != null) {
      const c = Number(body.capital);
      if (!Number.isFinite(c) || c < 1 || c > 1000) {
        return fail("BAD_REQUEST", "capital must be between ₹1 and ₹1,000 (CAPITAL CONSTITUTION maximum)");
      }
      patch.capital = c;
    }
    for (const [field, lo, hi] of NUMERIC_FIELDS) {
      if (body[field] != null) {
        const v = Number(body[field]);
        if (!Number.isFinite(v) || v < lo || v > hi) {
          return fail("BAD_REQUEST", `${field} must be between ${lo} and ${hi}`);
        }
        patch[field] = v;
      }
    }
    if (body.tradingEnabled != null) patch.tradingEnabled = !!body.tradingEnabled;
    // leverage can NEVER be enabled via this API (no code path allows it in v1)
    if (body.leverageEnabled === true) {
      await audit("SYSTEM", "LEVERAGE_ENABLE_REJECTED", "RiskConfig", "default", "Leverage enablement attempt rejected — prohibited in v1", {});
      return fail("LEVERAGE_PROHIBITED", "Leverage is prohibited in v1 (compliance design).", 403);
    }
    if (!Object.keys(patch).length) return fail("BAD_REQUEST", "no valid fields provided");
    await db.riskConfig.update({ where: { id: "default" }, data: patch as any });
    await audit("USER", "RISK_CONFIG_UPDATED", "RiskConfig", "default",
      `Updated: ${Object.keys(patch).join(", ")}`, patch);
    return ok(await db.riskConfig.findUnique({ where: { id: "default" } }));
  } catch (e) {
    return handleError(e);
  }
}
