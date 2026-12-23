import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

export const LIVE_ELIGIBLE_STATUSES = ["LIVE_AUTHORIZED"];

export async function checkStrategyEligibility(strategyId: string) {
  const s = await db.strategyRegistry.findUnique({ where: { id: strategyId } });
  if (!s) return { ok: false, reason: "STRATEGY_NOT_FOUND" };
  if (s.eligibilityStatus !== "LIVE_AUTHORIZED") return { ok: false, reason: `STRATEGY_NOT_LIVE_AUTHORIZED (${s.eligibilityStatus})` };
  return { ok: true, strategy: s };
}

export async function checkIndicatorEligibility(indicatorId: string) {
  const i = await db.indicatorRegistry.findUnique({ where: { id: indicatorId } });
  if (!i) return { ok: false, reason: "INDICATOR_NOT_FOUND" };
  if (i.eligibilityStatus !== "LIVE_AUTHORIZED") return { ok: false, reason: `INDICATOR_NOT_LIVE_AUTHORIZED (${i.eligibilityStatus})` };
  return { ok: true, indicator: i };
}

export async function checkLiveEligibility(strategyId: string, indicatorIds: string[] = []) {
  const strat = await checkStrategyEligibility(strategyId);
  if (!strat.ok) return strat;
  for (const ind of indicatorIds) {
    const r = await checkIndicatorEligibility(ind);
    if (!r.ok) return r;
  }
  await audit("DEPLOYMENT_GATE", "LIVE_ELIGIBILITY_CHECK", "Strategy", strategyId, "Live eligibility verified", { indicatorIds }).catch(() => {});
  return { ok: true };
}

export async function setEligibility(type: "strategy" | "indicator", id: string, status: string, actor = "SYSTEM") {
  if (type === "strategy") {
    const s = await db.strategyRegistry.update({ where: { id }, data: { eligibilityStatus: status } });
    await audit(actor, "ELIGIBILITY_CHANGE", "Strategy", id, `${status}`, { status }).catch(() => {});
    return s;
  }
  const i = await db.indicatorRegistry.update({ where: { id }, data: { eligibilityStatus: status } });
  await audit(actor, "ELIGIBILITY_CHANGE", "Indicator", id, `${status}`, { status }).catch(() => {});
  return i;
}
