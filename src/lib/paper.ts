/**
 * Paper trading glue — approvals, snapshots, kill switch, capital report.
 * The advanced order lifecycle (LIMIT/SL/SL-M/TARGET, trailing, partials,
 * expiry, gap-through-stop) lives in @/lib/paper-orders; this module keeps
 * the public surface the routes already use and delegates to it.
 * All fills are SIMULATED through the deterministic Python engine.
 */
import { db } from "@/lib/db";
import { runEngine } from "@/lib/engine";
import { getLastLabeledPrice } from "@/lib/prices";
import { getRiskConfig, computeAccountState, configToEngine } from "@/lib/risklib";
import { audit } from "@/lib/audit";
import { placeOrder, exitPositionPartial, checkPositionExits } from "@/lib/paper-orders";

export async function createSnapshot() {
  const cfg = await getRiskConfig();
  const acct = await computeAccountState();
  // Investment Office v4: keep the owner's real-capital profile truthful —
  // allocatedCapital mirrors the paper book (positions at cost) after every fill.
  await import("@/lib/finance").then((m) => m.syncAllocatedCapital()).catch(() => {});
  const istLabel = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const last = await db.portfolioSnapshot.findFirst({ orderBy: { ts: "desc" } });
  await db.portfolioSnapshot.create({
    data: {
      dayLabel: istLabel,
      cash: acct.cash, marketValue: acct.marketValue, totalValue: acct.equity,
      dayPnl: acct.todayPnl, unrealizedPnl: acct.unrealizedPnl, realizedToDate: acct.realizedToDate,
      exposureJson: JSON.stringify({
        by_sector: acct.positions.reduce((m: any, p) => { m[p.sector] = Math.round((m[p.sector] ?? 0) + p.qty * p.last); return m; }, {}),
        price_unavailable: acct.priceUnavailable,
      }),
    },
  });
  return { cfg, acct, previous: last };
}

export async function approveRecommendation(recId: string) {
  const cfg = await getRiskConfig();
  if (cfg.killSwitch) {
    return { ok: false as const, error: "KILL_SWITCH_ENGAGED", detail: cfg.killSwitchReason ?? "" };
  }
  const rec = await db.recommendation.findUnique({ where: { id: recId }, include: { instrument: true } });
  if (!rec) return { ok: false as const, error: "NOT_FOUND" };
  if (rec.status !== "PROPOSED") return { ok: false as const, error: "NOT_PROPOSED", detail: `status=${rec.status}` };
  const payload = JSON.parse(rec.payloadJson);
  if (payload.recommendation !== "BUY" && payload.recommendation !== "SELL") {
    return { ok: false as const, error: "NOT_ACTIONABLE", detail: payload.recommendation };
  }
  const lp = await getLastLabeledPrice(rec.instrumentId);
  if (!lp) return { ok: false as const, error: "PRICE_UNAVAILABLE" };
  const qty = payload.suggested_qty ?? 1;

  // ── BOSS CONTROLS: owner pause switches block approving a recommendation
  // whose strategy, participating agent or contributing department is paused.
  // The risk gateway / decision engine below still run and stay authoritative.
  {
    const ledgerRow = await db.decisionLedger.findFirst({ where: { recommendationId: rec.id }, orderBy: { decidedAt: "desc" } });
    let depts: string[] = [];
    try { depts = JSON.parse(ledgerRow?.contributingDeptsJson || "[]"); } catch { depts = []; }
    const agents: Array<string | null> = Array.isArray(payload.agents_participated) ? payload.agents_participated.map((a: any) => String(a)) : [];
    agents.push("MASTER_MANAGER");
    const { checkBossTradingGate } = await import("@/lib/boss/controls");
    const gate = await checkBossTradingGate({ strategy: rec.strategy, agents, departments: depts });
    if (!gate.allowed) {
      await audit("USER", "RECOMMENDATION_BOSS_PAUSED", "Recommendation", rec.id,
        `${rec.instrument.symbol}: approval blocked by owner control (${gate.code})`, { code: gate.code, detail: gate.detail });
      return { ok: false as const, error: "BOSS_PAUSED", code: gate.code, detail: gate.detail };
    }
  }

  // ── SENIOR TRADER DECISION ENGINE (master prompt §17): every recommendation
  // is evaluated through the central decision flow before an order is placed.
  // The committee's thesis is preserved as evidence; a structured NO_TRADE
  // refuses the approval with explicit reasons (never a silent block).
  let decision: any = null;
  try {
    const { evaluateDecision } = await import("@/lib/decision");
    decision = await evaluateDecision(rec.instrument.symbol, {
      strategy: rec.strategy ? `COMMITTEE:${rec.strategy}` : "COMMITTEE",
      decidedBy: "AGENT:COMMITTEE",
      recommendationId: rec.id,
    });
  } catch (e) {
    // decision-engine outage degrades to the deterministic risk gate below —
    // recorded honestly in the audit log, never silently skipped
    await audit("SYSTEM", "DECISION_ENGINE_UNAVAILABLE", "Recommendation", rec.id,
      `decision.evaluate failed (${String((e as Error).message).slice(0, 160)}) — falling back to the risk gate`, {});
  }
  if (decision && decision.verdict === "NO_TRADE") {
    await db.recommendation.update({ where: { id: rec.id }, data: { status: "RISK_BLOCKED" } });
    await audit("AGENT:COMMITTEE", "DECISION_NO_TRADE", "Recommendation", rec.id,
      `${rec.instrument.symbol}: decision engine refused (${decision.reasonCode}): ${decision.reason ?? ""}`, {});
    return { ok: false as const, error: "DECISION_NO_TRADE",
             detail: `${decision.reasonCode}: ${decision.reason ?? ""}` };
  }

  const res = await placeOrder({
    symbol: rec.instrument.symbol,
    side: payload.recommendation as "BUY" | "SELL",
    qty,
    orderType: "MARKET",
    stopLossPrice: rec.stopLoss ?? undefined,
    targetPrice: rec.target1 ?? undefined,
    note: `Committee recommendation ${rec.id} approved by operator; engine-sized with full risk plan`,
    source: "RECOMMENDATION",
    requestedBy: "USER",
    recommendationId: rec.id,
  });
  if (!res.ok) {
    if (res.error === "RISK_BLOCKED") {
      await db.recommendation.update({ where: { id: rec.id }, data: { status: "RISK_BLOCKED" } });
    }
    if (res.error === "DUPLICATE_ORDER") {
      return { ok: false as const, error: "DUPLICATE_ORDER", detail: res.detail };
    }
    return { ok: false as const, error: res.error, detail: (res as any).detail ?? "" };
  }
  await db.recommendation.update({ where: { id: rec.id }, data: { status: "APPROVED_PAPER" } });
  const order = res.order as any;
  // link the decision document to the executed order (lifecycle auditability)
  if (decision?.data?.planId) {
    await db.tradePlan.update({
      where: { id: String(decision.data.planId) },
      data: { orderId: order.id, status: "EXECUTED" },
    }).catch(() => {});
  }
  await audit("USER", "ORDER_FILLED_PAPER", "PaperOrder", order.id,
    `SIMULATED ${payload.recommendation} ${order.qty} × ${rec.instrument.symbol} @ ₹${order.fillPrice ?? "?"} (ref ${lp.label} ₹${lp.price})`,
    { riskPlan: order.riskPlanJson ? JSON.parse(order.riskPlanJson) : null });
  return { ok: true as const, order, risk: res.risk };
}

export async function rejectRecommendation(recId: string, note?: string) {
  const rec = await db.recommendation.findUnique({ where: { id: recId } });
  if (!rec) return { ok: false as const, error: "NOT_FOUND" };
  if (rec.status !== "PROPOSED") return { ok: false as const, error: "NOT_PROPOSED" };
  await db.recommendation.update({ where: { id: rec.id }, data: { status: "REJECTED_BY_USER" } });
  await audit("USER", "RECOMMENDATION_REJECTED", "Recommendation", rec.id, note || "Operator rejected the recommendation", {});
  return { ok: true as const };
}

/** Manual instant paper order (MARKET). Kept for the existing UI route. */
export async function manualOrder(symbol: string, side: "BUY" | "SELL", qty: number) {
  const res = await placeOrder({
    symbol, side, qty, orderType: "MARKET",
    note: "Manual paper order (SIMULATED) — stop auto-placed at 3% unless specified",
    source: "MANUAL",
  });
  if (!res.ok) return res;
  const order = res.order as any;
  const stop = order.stopLossPrice;
  await audit("USER", "MANUAL_ORDER_FILLED_PAPER", "PaperOrder", order.id,
    `SIMULATED manual ${side} ${order.qty} × ${symbol} @ ₹${order.fillPrice}${stop ? ` (stop ₹${Number(stop).toFixed(2)})` : ""}`,
    { fill: res.fill, charges: (res.fill as any)?.charges });
  return { ok: true as const, order, fill: res.fill, risk: res.risk };
}

/** Full close of the open position (kept for the existing UI route). */
export async function closePosition(symbol: string, exitReason: "MANUAL" | "TARGET" | "STOP" | "TIME" = "MANUAL") {
  const inst = await db.instrument.findUnique({ where: { symbol } });
  if (!inst) return { ok: false as const, error: "INSTRUMENT_NOT_FOUND" };
  const pos = await db.paperPosition.findFirst({ where: { instrumentId: inst.id }, include: { instrument: true } });
  if (!pos) return { ok: false as const, error: "NO_POSITION" };
  const lp = await getLastLabeledPrice(pos.instrumentId);
  if (!lp) return { ok: false as const, error: "PRICE_UNAVAILABLE" };
  const res = await exitPositionPartial(inst.id, Math.abs(pos.netQty), lp.price, exitReason);
  if (!res.ok) return res;
  // post-trade forensics via engine (feature 8 lite)
  let forensics: any = null;
  const trade = res.trade as any;
  if (trade.orderId) {
    const entryOrder = await db.paperOrder.findUnique({ where: { id: trade.orderId } });
    if (entryOrder?.recommendationId) {
      const rec = await db.recommendation.findUnique({ where: { id: entryOrder.recommendationId } });
      if (rec) {
        forensics = await runEngine<any>("forensic.report", {
          trade: {
            id: trade.id, entryPrice: trade.entryPrice, exitPrice: trade.exitPrice,
            pnl: trade.pnl, charges: trade.charges, exitReason, slippageRs: trade.slippageRs,
          },
          recommendation: JSON.parse(rec.payloadJson),
        }, 30_000).catch(() => null);
        if (forensics) {
          await db.paperTrade.update({ where: { id: trade.id }, data: { forensicsJson: JSON.stringify(forensics) } });
        }
      }
    }
  }
  await audit("USER", "POSITION_CLOSED_PAPER", "PaperTrade", trade.id,
    `SIMULATED exit ${exitReason}: ${symbol} net ₹${trade.pnl.toFixed(2)} (charges ₹${trade.charges.toFixed(2)})`,
    { exit: { exitPrice: trade.exitPrice }, forensics: !!forensics });
  return { ok: true as const, trade, forensics };
}

/** SL/TP trigger evaluation (delegates to the upgraded engine with partials). */
export async function checkExitTriggers() {
  return checkPositionExits();
}

export async function killSwitch(engage: boolean, reason?: string) {
  const cfg = await getRiskConfig();
  await db.riskConfig.update({
    where: { id: "default" },
    data: engage
      ? { killSwitch: true, killSwitchReason: reason ?? "Manual operator kill switch", killSwitchAt: new Date() }
      : { killSwitch: false, killSwitchReason: null, killSwitchAt: null },
  });
  await db.riskEvent.create({
    data: { type: engage ? "KILL_ENGAGED" : "KILL_LIFTED", severity: engage ? "CRITICAL" : "INFO",
            message: engage ? `Kill switch ENGAGED${reason ? `: ${reason}` : ""} — all trading actions blocked` : "Kill switch lifted by operator — trading actions re-enabled",
            detailsJson: "{}" },
  });
  if (engage) {
    await db.paperOrder.updateMany({ where: { status: { in: ["PENDING_APPROVAL", "OPEN", "PARTIAL"] } }, data: { status: "CANCELLED", notes: "Cancelled by kill switch" } });
  }
  await audit("USER", engage ? "KILL_SWITCH_ENGAGED" : "KILL_SWITCH_LIFTED", "RiskConfig", "default",
    engage ? `Engaged${reason ? `: ${reason}` : ""}` : "Lifted", {});
  await import("@/lib/telegram").then((m) => m.sendTelegram("KILL",
    engage
      ? `🚨 KILL SWITCH ENGAGED${reason ? `: ${reason}` : ""}\nAll paper trading actions are blocked.`
      : "✅ Kill switch lifted — paper trading actions re-enabled."
  ).catch(() => {}));
  return { ok: true as const };
}

export async function capitalReport() {
  const cfg = await getRiskConfig();
  const acct = await computeAccountState();
  return runEngine<any>("risk.capital_report", {
    config: configToEngine(cfg),
    account: {
      equity: acct.equity, today_pnl: acct.todayPnl, week_pnl: acct.weekPnl,
      consecutive_loss_days: acct.consecutiveLossDays,
      positions: acct.positions.map((p) => ({ symbol: p.symbol, sector: p.sector, qty: p.qty, avg: p.avg, last: p.last })),
    },
  }, 30_000);
}
