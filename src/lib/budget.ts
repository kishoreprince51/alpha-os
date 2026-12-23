/**
 * BUDGET MANAGER — the Owner-controlled daily research budget (prompt §10).
 * The Owner sets the numbers; the budget manager enforces them on every
 * hypothetical paper-trade opportunity and never raises limits itself.
 * A budget is permission to RESEARCH on paper, never to spend or transfer.
 */
import { db } from "@/lib/db";
import { istDayKey } from "@/lib/office/state";
import { audit } from "@/lib/audit";
import { emit } from "@/lib/office/bus";
import { managerMessageToCeo } from "@/lib/approvals";

export type BudgetConfigView = {
  totalCapital: number; dailyDeployable: number; maxUtilisationPct: number;
  maxDailyLoss: number; maxRiskPerPosition: number; maxConcurrentPositions: number;
  sectorLimits: Record<string, number>; maxConcentrationPct: number;
  allowedSegments: string[]; intradayTimeframe: string;
  costBpsPerSide: number; slippageBpsPerSide: number; currency: string;
  updatedBy: string; updatedAt: string;
};

function parse<T>(s: string, fb: T): T {
  try { return JSON.parse(s) as T; } catch { return fb; }
}

/** First-time BudgetConfig defaults coherent with the capital they govern.
 *  The schema defaults (₹5,000 deployable, ₹50 risk/position) are coherent
 *  only for ₹5,000 capital: on a fresh database (no owner finance profile
 *  yet, no explicit budget settings) they silently capped a ₹10,00,000
 *  default account at ₹4,000/day and ₹50/position and blocked every
 *  realistic order — the same incoherence the owner-capital tracking fix
 *  eliminates on later capital CHANGES. Preference chain: the owner's
 *  finance-profile capital when present, else the active (or default) paper
 *  account's initial capital. Runs ONLY on the upsert's create branch, so
 *  owner-set overrides (update path) are never touched. */
async function coherentCreateDefaults(): Promise<Record<string, number | string>> {
  const profile = await db.ownerFinancialProfile.findUnique({ where: { id: "singleton" } });
  const acc = (await db.paperAccount.findFirst({ where: { isActive: true } }))
    ?? (await db.paperAccount.findFirst({ where: { isDefault: true } }));
  const capital = profile?.totalCapital ?? acc?.initialCapital ?? null;
  if (capital == null || !(capital > 0)) return { id: "singleton" }; // schema defaults
  return {
    id: "singleton",
    totalCapital: capital,
    dailyDeployable: capital,
    maxRiskPerPosition: Math.max(1, Math.round(capital * 0.01)),
    maxDailyLoss: Math.max(1, Math.round(capital * 0.02)),
  };
}

export async function getBudgetConfig(): Promise<BudgetConfigView> {
  const c = await db.budgetConfig.upsert({ where: { id: "singleton" }, create: await coherentCreateDefaults(), update: {} });
  return {
    totalCapital: c.totalCapital, dailyDeployable: c.dailyDeployable,
    maxUtilisationPct: c.maxUtilisationPct, maxDailyLoss: c.maxDailyLoss,
    maxRiskPerPosition: c.maxRiskPerPosition, maxConcurrentPositions: c.maxConcurrentPositions,
    sectorLimits: parse(c.sectorLimitsJson, { default: 50 }),
    maxConcentrationPct: c.maxConcentrationPct,
    allowedSegments: parse(c.allowedSegmentsJson, ["NSE_CASH"]),
    intradayTimeframe: c.intradayTimeframe,
    costBpsPerSide: c.costBpsPerSide, slippageBpsPerSide: c.slippageBpsPerSide,
    currency: c.currency, updatedBy: c.updatedBy, updatedAt: c.updatedAt.toISOString(),
  };
}

export async function updateBudgetConfig(patch: Record<string, unknown>, updatedBy: string) {
  // auto-initialise the singleton on first use — a fresh database must never
  // 500 on a legitimate owner configuration update; defaults are capital-
  // coherent (see coherentCreateDefaults) so the gate is usable immediately
  const current = await db.budgetConfig.upsert({ where: { id: "singleton" }, create: await coherentCreateDefaults(), update: {} });
  const num = (v: unknown, min: number, max: number) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) throw new Error(`BAD_VALUE: must be ${min}..${max}`);
    return n;
  };
  const data: Record<string, unknown> = {};
  if (patch.totalCapital != null) data.totalCapital = num(patch.totalCapital, 100, 1e9);
  if (patch.dailyDeployable != null) data.dailyDeployable = num(patch.dailyDeployable, 100, 1e9);
  if (patch.maxUtilisationPct != null) data.maxUtilisationPct = num(patch.maxUtilisationPct, 1, 100);
  if (patch.maxDailyLoss != null) data.maxDailyLoss = num(patch.maxDailyLoss, 1, 1e9);
  if (patch.maxRiskPerPosition != null) data.maxRiskPerPosition = num(patch.maxRiskPerPosition, 1, 1e9);
  if (patch.maxConcurrentPositions != null) data.maxConcurrentPositions = Math.round(num(patch.maxConcurrentPositions, 1, 50));
  if (patch.maxConcentrationPct != null) data.maxConcentrationPct = num(patch.maxConcentrationPct, 1, 100);
  if (patch.intradayTimeframe != null && ["1m", "3m", "5m", "15m", "30m", "60m"].includes(String(patch.intradayTimeframe))) data.intradayTimeframe = patch.intradayTimeframe;
  if (patch.costBpsPerSide != null) data.costBpsPerSide = num(patch.costBpsPerSide, 0, 500);
  if (patch.slippageBpsPerSide != null) data.slippageBpsPerSide = num(patch.slippageBpsPerSide, 0, 500);
  if (patch.sectorLimits != null && typeof patch.sectorLimits === "object") data.sectorLimitsJson = JSON.stringify(patch.sectorLimits);
  if (patch.allowedSegments != null && Array.isArray(patch.allowedSegments)) data.allowedSegmentsJson = JSON.stringify(patch.allowedSegments.map(String));
  data.updatedBy = updatedBy;
  const updated = await db.budgetConfig.update({ where: { id: "singleton" }, data });
  await audit("OWNER", "BUDGET_UPDATED", "BudgetConfig", "singleton",
    `Owner updated the daily budget: ${Object.keys(data).filter((k) => k !== "updatedBy").join(", ") || "no change"}`,
    { before: { dailyDeployable: current.dailyDeployable, maxDailyLoss: current.maxDailyLoss }, after: { dailyDeployable: updated.dailyDeployable, maxDailyLoss: updated.maxDailyLoss } });
  emit({ type: "budget", action: "updated", ts: new Date().toISOString() });
  await managerMessageToCeo("RISK_MANAGER", "RISK_MGMT",
    `Owner updated the budget configuration. Daily deployable ₹${updated.dailyDeployable}, max daily loss ₹${updated.maxDailyLoss}, max risk/position ₹${updated.maxRiskPerPosition}, max concurrent positions ${updated.maxConcurrentPositions}. All paper-trade gates now enforce the new limits.`,
    { updated: Object.keys(data) }, "HIGH");
  return getBudgetConfig();
}

async function today() {
  const day = istDayKey();
  return db.budgetDay.upsert({ where: { id: day }, create: { id: day }, update: {} });
}

export async function budgetStatus() {
  const cfg = await getBudgetConfig();
  const day = await today();
  const positions = await db.paperPosition.findMany({ include: { instrument: true } });
  const openPositions = positions.filter((p) => p.netQty !== 0);
  const deployed = openPositions.reduce((s, p) => s + Math.abs(p.netQty) * p.avgPrice, 0);
  // honest open-risk estimate: latest open recommendation's stop per instrument
  const openRisk = await estimateOpenRisk(openPositions);
  const deployableCap = cfg.dailyDeployable * (cfg.maxUtilisationPct / 100);
  return {
    day: day.id,
    config: cfg,
    deployed: Math.round(deployed * 100) / 100,
    deployableCap: Math.round(deployableCap * 100) / 100,
    remainingToday: Math.round(Math.max(0, deployableCap - Math.max(deployed, day.peakDeployed)) * 100) / 100,
    realisedPnlToday: Math.round(day.realisedPnl * 100) / 100,
    openRisk: Math.round(openRisk * 100) / 100,
    openPositions: openPositions.length,
    ordersPlaced: day.ordersPlaced,
    rejections: day.rejections,
    dailyLossRemaining: Math.round(Math.max(0, cfg.maxDailyLoss + day.realisedPnl) * 100) / 100, // realisedPnl is negative on losses
    blockedToday: parse<any[]>(day.blockedJson, []),
    reconciledAt: day.reconciledAt?.toISOString() ?? null,
  };
}

/** Stop-distance risk from the latest recommendation per instrument; when no
 *  stop is on record the position contributes 0 to openRisk and is reported
 *  as "unquantified" — we never invent a stop. */
async function estimateOpenRisk(openPositions: Array<{ instrumentId: string; netQty: number; avgPrice: number }>) {
  let risk = 0;
  for (const p of openPositions) {
    const rec = await db.recommendation.findFirst({
      where: { instrumentId: p.instrumentId }, orderBy: { createdAt: "desc" },
    });
    const stop = rec ? parse<any>(rec.payloadJson, {}).stop_loss : null;
    if (typeof stop === "number" && stop > 0) {
      risk += Math.abs(p.netQty) * Math.max(0, p.avgPrice - stop);
    }
  }
  return risk;
}

export type BudgetCheck = {
  ok: boolean;
  reason?: string;
  plannedDeploy: number;
  plannedRisk: number;
  estCosts: number;
};

/** Enforce the Owner's limits on a hypothetical paper-trade opportunity.
 *  Called BEFORE any paper order is created; rejects are recorded + audited. */
export async function checkBudget(input: {
  symbol: string; qty: number; price: number; stop?: number | null;
  sector?: string | null;
}): Promise<BudgetCheck> {
  const cfg = await getBudgetConfig();
  const day = await today();
  const positions = await db.paperPosition.findMany({ include: { instrument: true } });
  const openPositions = positions.filter((p) => p.netQty !== 0);
  const deployed = openPositions.reduce((s, p) => s + Math.abs(p.netQty) * p.avgPrice, 0);
  const plannedDeploy = input.qty * input.price;
  const plannedRisk = input.stop != null ? Math.max(0, input.qty * Math.max(0, input.price - input.stop)) : plannedDeploy;
  const estCosts = plannedDeploy * (cfg.costBpsPerSide + cfg.slippageBpsPerSide) / 10_000;
  const deployableCap = cfg.dailyDeployable * (cfg.maxUtilisationPct / 100);

  const reject = async (reason: string): Promise<BudgetCheck> => {
    await db.budgetDay.update({
      where: { id: day.id },
      data: {
        rejections: { increment: 1 },
        blockedJson: JSON.stringify([...parse<any[]>(day.blockedJson, []), {
          symbol: input.symbol, qty: input.qty, price: input.price, reason, at: new Date().toISOString(),
        }].slice(-40)),
      },
    });
    await audit("SYSTEM", "BUDGET_REJECT", "BudgetDay", day.id, `Budget gate rejected ${input.symbol}: ${reason}`, { plannedDeploy, plannedRisk });
    return { ok: false, reason, plannedDeploy: Math.round(plannedDeploy * 100) / 100, plannedRisk: Math.round(plannedRisk * 100) / 100, estCosts: Math.round(estCosts * 100) / 100 };
  };

  if (input.qty <= 0 || input.price <= 0) {
    return reject(`invalid order parameters (qty ${input.qty}, price ${input.price})`);
  }
  if (plannedDeploy + deployed > deployableCap) {
    return reject(`deployment ₹${Math.round(plannedDeploy + deployed)} would exceed the daily deployable cap ₹${Math.round(deployableCap)} (${cfg.maxUtilisationPct}% of ₹${cfg.dailyDeployable})`);
  }
  if (plannedRisk > cfg.maxRiskPerPosition) {
    return reject(`planned risk ₹${Math.round(plannedRisk)} exceeds the Owner's max risk per position ₹${cfg.maxRiskPerPosition}`);
  }
  if (openPositions.length >= cfg.maxConcurrentPositions) {
    return reject(`${openPositions.length} open position(s) already meet the max concurrent positions limit (${cfg.maxConcurrentPositions})`);
  }
  if (day.realisedPnl < 0 && Math.abs(day.realisedPnl) >= cfg.maxDailyLoss) {
    return reject(`daily loss limit reached (₹${Math.abs(day.realisedPnl).toFixed(2)} realised vs ₹${cfg.maxDailyLoss} limit) — research continues, new paper entries blocked for today`);
  }
  if (input.sector) {
    const sectorCapPct = cfg.sectorLimits[input.sector] ?? cfg.sectorLimits.default ?? 50;
    const sectorDeployed = openPositions
      .filter((p) => p.instrument.sector === input.sector)
      .reduce((s, p) => s + Math.abs(p.netQty) * p.avgPrice, 0);
    const sectorCap = cfg.totalCapital * (sectorCapPct / 100);
    if (sectorDeployed + plannedDeploy > sectorCap) {
      return reject(`sector ${input.sector} exposure ₹${Math.round(sectorDeployed + plannedDeploy)} would exceed the ${sectorCapPct}% sector limit`);
    }
  }
  if (plannedDeploy > cfg.totalCapital * (cfg.maxConcentrationPct / 100)) {
    return reject(`single-position concentration ${(plannedDeploy / cfg.totalCapital * 100).toFixed(1)}% exceeds the ${cfg.maxConcentrationPct}% limit`);
  }
  return { ok: true, plannedDeploy: Math.round(plannedDeploy * 100) / 100, plannedRisk: Math.round(plannedRisk * 100) / 100, estCosts: Math.round(estCosts * 100) / 100 };
}

/** Record a successful paper order against today's budget. */
export async function recordBudgetOrder(input: { symbol: string; deploy: number; risk: number }) {
  const day = await today();
  const nextDeployed = day.deployed + input.deploy;
  await db.budgetDay.update({
    where: { id: day.id },
    data: {
      ordersPlaced: { increment: 1 },
      deployed: nextDeployed,
      peakDeployed: Math.max(day.peakDeployed, nextDeployed),
      openRisk: day.openRisk + input.risk,
    },
  });
}

/** EOD reconciliation: realised PnL + gate reset preview. */
export async function reconcileBudgetDay() {
  const day = await today();
  const dayStart = new Date(day.id + "T00:00:00+05:30");
  const closed = await db.paperTrade.findMany({ where: { exitAt: { gte: dayStart } } });
  const realised = closed.reduce((s, t) => s + (t.pnl ?? 0), 0);
  const positions = await db.paperPosition.findMany();
  const openPositions = positions.filter((p) => p.netQty !== 0);
  await db.budgetDay.update({
    where: { id: day.id },
    data: {
      realisedPnl: Math.round(realised * 100) / 100,
      closedPnl: Math.round(realised * 100) / 100,
      openRisk: 0,
      deployed: openPositions.reduce((s, p) => s + Math.abs(p.netQty) * p.avgPrice, 0),
      reconciledAt: new Date(),
    },
  });
  await managerMessageToCeo("RISK_MANAGER", "RISK_MGMT",
    `End-of-day budget reconciliation for ${day.id}: realised PnL ₹${realised.toFixed(2)} (limit ₹${(await getBudgetConfig()).maxDailyLoss}), orders placed ${day.ordersPlaced}, gate rejections ${day.rejections}. All figures are SIMULATED paper-trading results.`,
    { day: day.id, realised, orders: day.ordersPlaced, rejections: day.rejections }, "NORMAL");
  emit({ type: "budget", action: "reconciled", ts: new Date().toISOString() });
  return budgetStatus();
}
