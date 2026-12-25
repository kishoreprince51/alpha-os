/**
 * PAPER ORDER LIFECYCLE ENGINE — advanced simulated execution.
 *
 * Order types: MARKET | LIMIT | SL (stop-loss-limit) | SL_M (stop-loss-market)
 *               | TARGET (limit-style profit exit)
 * Validities:   DAY (expires at NSE close) | GTC
 *
 * Hard rules enforced here (not by convention):
 *  - every fill is SIMULATED through the deterministic Python engine and
 *    labeled PAPER — never at a fictitious price, never through a broker;
 *  - a pending order fills ONLY when labeled reference data genuinely crosses
 *    its trigger; gap-through-stop fills happen at the bar OPEN (honest);
 *  - stale labeled prices (>24h) freeze pending-order processing and new
 *    entries — recorded honestly, never bypassed;
 *  - every order carries a full status history (lifecycle record);
 *  - entries pass the deterministic risk engine AND the owner budget gate;
 *    exits never need them (closing reduces risk);
 *  - every lifecycle event notifies Telegram (when configured) and the audit log.
 */
import { db } from "@/lib/db";
import type { Prisma } from "@prisma/client";
import { runEngine } from "@/lib/engine";
import { getLastLabeledPrice, getBars } from "@/lib/prices";
import { getRiskConfig, computeAccountState, evaluateProposal, configToEngine } from "@/lib/risklib";
import { getActiveAccount, activeScope, scopeWhere } from "@/lib/paper-accounts";
import { audit } from "@/lib/audit";
import { sendTelegram } from "@/lib/telegram";
import {
  reserveForOrder, settleCapitalFill, releaseReservation, revalidatePendingFill, buildPriceMapForPaper,
} from "@/lib/capital";

/** Decision-engine timeline writer (dynamically imported: decision.ts owns the
 * TradeEvent model surface; this module owns the order lifecycle). */
async function decisionEvent(e: {
  planId?: string | null; orderId?: string | null; positionRef?: string | null;
  accountId?: string | null; instrumentId: string; symbol: string; event: string;
  actor?: string; oldValue?: unknown; newValue?: unknown; reason?: string; metadata?: unknown;
}) {
  try {
    const { recordTradeEvent } = await import("@/lib/decision");
    await recordTradeEvent(e);
  } catch { /* timeline must never break the financial path */ }
}

const STALE_MS = 24 * 3600 * 1000;
const ENTRY_TYPES = new Set(["MARKET", "LIMIT", "SL", "SL_M"]);

export type OrderType = "MARKET" | "LIMIT" | "SL" | "SL_M" | "TARGET";
export type TrailConfig = { kind: "FIXED_PCT" | "ATR" | "SWING" | "BREAK_EVEN"; value?: number };

export interface PlaceOrderInput {
  symbol: string;
  side: "BUY" | "SELL";
  qty: number;
  orderType: OrderType;
  limitPrice?: number;
  triggerPrice?: number;
  stopLossPrice?: number;
  targetPrice?: number;
  targets?: Array<{ price: number; qtyPct: number }>;
  trailConfig?: TrailConfig;
  product?: "INTRADAY" | "DELIVERY";
  validity?: "DAY" | "GTC";
  note?: string;
  source?: "MANUAL" | "RECOMMENDATION" | "RISK_EXIT";
  requestedBy?: "USER" | "CEO" | "SYSTEM";
  recommendationId?: string;
  skipEntryGates?: boolean; // internal: exits placed by the risk monitor
}

function pushHistory(historyJson: string | null, entry: Record<string, unknown>): string {
  let h: any[] = [];
  try { h = JSON.parse(historyJson || "[]"); } catch { h = []; }
  h.push({ at: new Date().toISOString(), ...entry });
  return JSON.stringify(h).slice(0, 7500);
}

/* ─────────────────── account-scoped positions (audit §7.2) ─────────────────── */

/** Normalized account scope for position identity. Legacy rows (accountId
 * null) map to "DEFAULT", so existing behaviour is preserved exactly. */
export function accountKeyOf(accountId: string | null | undefined): string {
  const k = String(accountId ?? "").trim();
  return k.length ? k : "DEFAULT";
}

export function positionKey(accountId: string | null | undefined, instrumentId: string) {
  return { accountKey_instrumentId: { accountKey: accountKeyOf(accountId), instrumentId } };
}

/* ─────────────────── order state machine (audit §7.3) ───────────────────
 * Persisted vocabulary (kept for UI/API compatibility) mapped to the audit's
 * canonical states:
 *   PENDING_APPROVAL ≈ CREATED/RISK_PENDING · OPEN ≈ RISK_APPROVED/SUBMITTED/
 *   ACKNOWLEDGED · PARTIAL ≈ PARTIALLY_FILLED · FILLED · REJECTED ·
 *   CANCELLED · EXPIRED · CANCEL_PENDING · FAILED ·
 *   RECONCILIATION_REQUIRED ≈ UNKNOWN.
 * Every transition is validated and recorded with timestamp, reason, actor. */
export const ORDER_STATES = [
  "PENDING_APPROVAL", "PENDING_FILL", "OPEN", "PARTIAL", "FILLED", "REJECTED", "CANCELLED",
  "EXPIRED", "CANCEL_PENDING", "FAILED", "RECONCILIATION_REQUIRED",
] as const;
export type OrderState = (typeof ORDER_STATES)[number];

const ORDER_TRANSITIONS: Record<string, OrderState[]> = {
  PENDING_APPROVAL: ["OPEN", "REJECTED", "CANCELLED", "EXPIRED", "FAILED"],
  // MARKET order accepted, awaiting simulated execution confirmation: it fills,
  // partially fills, is rejected/cancelled before confirmation, fails, or needs
  // reconciliation — it never sits here silently (worker + expiry sweep it).
  PENDING_FILL: ["PARTIAL", "FILLED", "REJECTED", "CANCELLED", "EXPIRED", "FAILED", "RECONCILIATION_REQUIRED"],
  OPEN: ["PARTIAL", "FILLED", "REJECTED", "CANCEL_PENDING", "EXPIRED", "FAILED", "RECONCILIATION_REQUIRED"],
  PARTIAL: ["FILLED", "CANCEL_PENDING", "CANCELLED", "RECONCILIATION_REQUIRED", "FAILED"],
  CANCEL_PENDING: ["CANCELLED", "FILLED", "PARTIAL", "RECONCILIATION_REQUIRED"],
  FILLED: ["RECONCILIATION_REQUIRED"],
  REJECTED: ["RECONCILIATION_REQUIRED"],
  CANCELLED: ["RECONCILIATION_REQUIRED"],
  EXPIRED: ["RECONCILIATION_REQUIRED"],
  FAILED: ["RECONCILIATION_REQUIRED"],
  RECONCILIATION_REQUIRED: ["OPEN", "FILLED", "CANCELLED", "FAILED"],
};

export function canTransition(from: string, to: string): boolean {
  return (ORDER_TRANSITIONS[from] ?? []).includes(to as OrderState);
}

export class OrderTransitionError extends Error {
  constructor(public from: string, public to: string) {
    super(`illegal order transition ${from} → ${to}`);
  }
}

export function assertTransition(from: string, to: string): void {
  if (!canTransition(from, to)) throw new OrderTransitionError(from, to);
}

/** Next NSE-equity close (15:30 IST) at or after now, weekdays only. */
export function nextCloseIST(from = new Date()): Date {
  const ist = new Date(from.getTime() + 5.5 * 3600 * 1000);
  for (let i = 0; i < 7; i++) {
    const d = new Date(ist);
    d.setUTCDate(ist.getUTCDate() + i);
    const dow = d.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    d.setUTCHours(10, 0, 0, 0); // 15:30 IST = 10:00 UTC
    if (d.getTime() > from.getTime()) return new Date(d.getTime() - 5.5 * 3600 * 1000);
  }
  return new Date(from.getTime() + 24 * 3600 * 1000);
}

async function notify(kind: string, text: string) {
  try { await sendTelegram(kind, text); } catch { /* delivery failures are logged by the telegram lib */ }
}

async function chargesFor(side: string, qty: number, price: number, product: string, tradeDate: string) {
  return runEngine<any>("paper.charges", {
    side, qty, price, product, segment: "EQ", trade_date: tradeDate,
  }, 20_000);
}

/** ATR% of the most recent daily bars (volatility gate input). */
async function atrPct(instrumentId: string): Promise<number | null> {
  const bars = await getBars(instrumentId, "1d", 30);
  if (bars.length < 15) return null;
  try {
    const snap = await runEngine<any>("indicators", { bars: bars.slice(-30), timeframe: "1d" }, 20_000);
    return snap?.snapshot?.atr_pct ?? null;
  } catch { return null; }
}

async function nearestEventHours(sector: string): Promise<number | null> {
  const events = await db.economicEvent.findMany({
    where: { eventDate: { gte: new Date(Date.now() - 24 * 3600 * 1000) } },
    orderBy: { eventDate: "asc" }, take: 40,
  });
  const res = await runEngine<any>("events.proximity", {
    events: events.map((e) => ({
      title: e.title, category: e.category, impact: e.impact,
      eventDate: e.eventDate.toISOString(),
      affectedSectors: JSON.parse(e.affectedSectorsJson || "[]"),
      gapRiskNote: e.gapRiskNote,
    })),
    now_iso: new Date().toISOString(), sector, horizon_days: 7,
  }, 20_000).catch(() => null);
  return res?.nearest_high_impact_hours ?? null;
}

/* ─────────────────────────── place order ─────────────────────────── */

export async function placeOrder(input: PlaceOrderInput) {
  const cfg = await getRiskConfig();
  if (cfg.killSwitch) {
    return { ok: false as const, error: "KILL_SWITCH_ENGAGED", detail: cfg.killSwitchReason ?? "" };
  }
  const inst = await db.instrument.findUnique({ where: { symbol: input.symbol } });
  if (!inst) return { ok: false as const, error: "INSTRUMENT_NOT_FOUND" };
  const qty = Math.floor(input.qty);
  if (!(qty > 0)) return { ok: false as const, error: "INVALID_QTY" };
  // numeric honesty: a NaN/negative price must never enter the risk geometry,
  // the budget gate or the order book (garbage in → fabricated risk out)
  for (const [name, v] of [["limitPrice", input.limitPrice], ["triggerPrice", input.triggerPrice], ["stopLossPrice", input.stopLossPrice], ["targetPrice", input.targetPrice]] as const) {
    if (v != null && (!Number.isFinite(v) || v <= 0 || v > 1e9)) {
      return { ok: false as const, error: "INVALID_PRICE", detail: `${name} must be a positive finite number (got ${v})` };
    }
  }
  const orderType = (input.orderType || "MARKET").toUpperCase() as OrderType;
  if (!["MARKET", "LIMIT", "SL", "SL_M", "TARGET"].includes(orderType)) {
    return { ok: false as const, error: "UNSUPPORTED_ORDER_TYPE", detail: orderType };
  }
  const product = input.product ?? "INTRADAY";
  const validity = input.validity ?? "DAY";
  const account = await getActiveAccount();
  // idempotency: a recommendation (or retry) must never place two orders
  if (input.recommendationId) {
    const dupe = await db.paperOrder.findUnique({ where: { idemKey: `rec:${input.recommendationId}` } });
    if (dupe) {
      return { ok: false as const, error: "DUPLICATE_ORDER", detail: `order ${dupe.id} already exists for this recommendation` };
    }
  }

  const lp = await getLastLabeledPrice(inst.id);
  if (!lp) return { ok: false as const, error: "PRICE_UNAVAILABLE", detail: "no labeled price (MOCK/real EOD) for this instrument" };
  if (lp.stale) {
    return {
      ok: false as const, error: "PRICE_STALE",
      detail: `labeled price is ${Math.round((lp.ageMinutes ?? 0) / 60)}h old — new paper entries are disabled until reliable data returns (NO_TRADE)`,
    };
  }

  const pos = await db.paperPosition.findUnique({ where: positionKey(account.id, inst.id) });
  const isExit = !!pos && ((pos.netQty > 0 && input.side === "SELL") || (pos.netQty < 0 && input.side === "BUY"));
  if (pos && !isExit && pos.accountId && pos.accountId !== account.id) {
    return { ok: false as const, error: "ACCOUNT_CONFLICT", detail: `this instrument's position belongs to another paper account` };
  }
  if (isExit && input.qty > Math.abs(pos!.netQty)) {
    return { ok: false as const, error: "QTY_EXCEEDS_POSITION", detail: `position has ${Math.abs(pos!.netQty)} units` };
  }

  // ── BOSS CONTROLS: owner pause switches block NEW entries only. Exits are
  // never blocked (closing reduces risk). The risk gateway and capital
  // constitution still run after this gate and remain authoritative. ──
  if (!isExit && ENTRY_TYPES.has(orderType)) {
    let bossStrategy: string | null = null;
    const bossAgents: Array<string | null> = [];
    if (input.recommendationId) {
      const recRow = await db.recommendation.findUnique({ where: { id: input.recommendationId }, select: { strategy: true, payloadJson: true } });
      if (recRow) {
        bossStrategy = recRow.strategy;
        try {
          const pl = JSON.parse(recRow.payloadJson || "{}");
          if (Array.isArray(pl.agents_participated)) for (const a of pl.agents_participated) bossAgents.push(String(a));
        } catch { /* payload is advisory for attribution only */ }
      }
    }
    if (input.requestedBy === "CEO") bossAgents.push("CHIEF_TRADING_AGENT");
    const { checkBossTradingGate } = await import("@/lib/boss/controls");
    const gate = await checkBossTradingGate({ strategy: bossStrategy, agents: bossAgents });
    if (!gate.allowed) {
      await audit("SYSTEM", "PAPER_ORDER_BOSS_PAUSED", "Instrument", inst.id,
        `${orderType} ${input.side} ${qty} × ${inst.symbol} blocked by owner control: ${gate.code}`,
        { code: gate.code, detail: gate.detail });
      return { ok: false as const, error: "BOSS_PAUSED", code: gate.code, detail: gate.detail };
    }
  }

  const refPrice = orderType === "LIMIT" && input.limitPrice ? input.limitPrice : lp.price;
  let sizedQty = qty;
  let risk: any = null;
  let budget: any = null;

  if (!isExit && ENTRY_TYPES.has(orderType)) {
    // ── deterministic risk gate (never bypassable, even for CEO proposals) ──
    // geometry uses the ACTUAL entry price (the limit when limit-priced),
    // so the protective stop is always on the losing side of that entry
    const geometryEntry = orderType === "LIMIT" ? (input.limitPrice ?? lp.price) : lp.price;
    const stop = input.stopLossPrice ?? (input.side === "BUY" ? geometryEntry * 0.97 : geometryEntry * 1.03);
    const target1 = input.targetPrice ?? (input.side === "BUY" ? geometryEntry * 1.04 : geometryEntry * 0.96);
    const eventHours = await nearestEventHours(inst.sector);
    const aPct = await atrPct(inst.id);
    risk = await evaluateProposal({
      symbol: inst.symbol, sector: inst.sector,
      side: input.side, entry: geometryEntry, stop, target1,
      lot: inst.lotSize, event_within_hours: eventHours, ref_price: lp.price,
      correlation_group: inst.sector,
      atr_pct: aPct,
      gap_risk_flag: eventHours != null && eventHours <= 0,
    });
    if (risk.verdict !== "ALLOWED") {
      // auto-engage the kill switch for account-level halts (deterministic)
      if (risk.halts?.length && !cfg.killSwitch) {
        await db.riskConfig.update({
          where: { id: "default" },
          data: { killSwitch: true, killSwitchReason: risk.halts.join(" | "), killSwitchAt: new Date() },
        });
        await db.riskEvent.create({
          data: { type: "AUTO_HALT", severity: "CRITICAL", message: `Kill switch auto-engaged: ${risk.halts.join(", ")}`, detailsJson: JSON.stringify({ reasons: risk.halts }) },
        });
        await audit("SYSTEM", "KILL_SWITCH_AUTO", "RiskConfig", "default", risk.halts.join(", "), { reasons: risk.halts });
        await notify("KILL", `🚨 KILL SWITCH AUTO-ENGAGED: ${risk.halts.join(", ")}\nAll trading actions are blocked until the owner lifts it.`);
      }
      await audit("SYSTEM", "PAPER_ORDER_RISK_BLOCKED", "Instrument", inst.id,
        `${orderType} ${input.side} ${qty} × ${inst.symbol} blocked by the risk engine`,
        { checks: risk.checks.filter((c: any) => !c.passed) });
      await decisionEvent({ accountId: account.id, instrumentId: inst.id, symbol: inst.symbol,
        event: "RISK_BLOCKED", actor: input.requestedBy === "CEO" ? "AGENT:CEO" : "USER",
        oldValue: null, newValue: null,
        reason: `risk gate refused: ${risk.checks.filter((c: any) => !c.passed).map((c: any) => c.name).join(", ")}`,
        metadata: { failed_checks: risk.checks.filter((c: any) => !c.passed) } });
      await notify("RISK", `🛑 PAPER order blocked (risk engine): ${inst.symbol} ${input.side} ${qty} @ ~₹${refPrice}\n${risk.checks.filter((c: any) => !c.passed).map((c: any) => `• ${c.name}: ${c.detail}`).join("\n")}`);
      return { ok: false as const, error: "RISK_BLOCKED", detail: risk.checks.filter((c: any) => !c.passed).map((c: any) => `${c.name}: ${c.detail}`), risk };
    }
    // sizing is capped (never increased): requested qty may be reduced
    if (risk.position_size > 0 && risk.position_size < sizedQty) sizedQty = risk.position_size;
    if (sizedQty <= 0) return { ok: false as const, error: "SIZED_TO_ZERO", detail: "risk engine sized the order to zero (check stop distance/caps)" };

    await decisionEvent({ accountId: account.id, instrumentId: inst.id, symbol: inst.symbol,
      event: "RISK_APPROVED", actor: input.requestedBy === "CEO" ? "AGENT:CEO" : "USER",
      oldValue: qty, newValue: sizedQty,
      reason: `risk gate approved ${input.side} ${inst.symbol}: sized ${qty}→${sizedQty}, R:R ${risk.risk_reward_ratio}`,
      metadata: { verdict: risk.verdict, max_loss_estimate: risk.max_loss_estimate,
                  failed_checks: risk.checks.filter((c: any) => !c.passed).length } });

    // ── owner budget gate (Alpha 3.0) — entries only ──
    const { checkBudget } = await import("@/lib/budget");
    budget = await checkBudget({ symbol: inst.symbol, qty: sizedQty, price: lp.price, stop, sector: inst.sector });
    if (!budget.ok) {
      await audit("SYSTEM", "PAPER_ORDER_BUDGET_BLOCKED", "Instrument", inst.id,
        `Order blocked by the Owner budget gate: ${budget.reason}`, { budget });
      return { ok: false as const, error: "BUDGET_BLOCKED", detail: [budget.reason ?? "budget limit"], budget };
    }
    input.stopLossPrice = stop;
  }

  const history = pushHistory(null, {
    status: "CAPITAL_CHECK",
    detail: `${orderType} ${input.side} ${sizedQty} × ${inst.symbol} (${product}, ${validity}) ref ${lp.source} ₹${lp.price} — awaiting capital enforcement`,
  });
  const isEntry = !isExit;
  const order = await db.paperOrder.create({
    data: {
      instrumentId: inst.id,
      accountId: account.id,
      recommendationId: input.recommendationId ?? null,
      side: input.side,
      qty: sizedQty,
      orderType,
      limitPrice: input.limitPrice ?? null,
      triggerPrice: input.triggerPrice ?? null,
      stopLossPrice: input.stopLossPrice ?? null,
      targetPrice: input.targetPrice ?? null,
      trailConfigJson: input.trailConfig ? JSON.stringify({ ...input.trailConfig, side: input.side === "BUY" ? "LONG" : "SHORT" }) : null,
      product,
      validity,
      expiresAt: validity === "DAY" ? nextCloseIST() : null,
      status: "PENDING_APPROVAL",
      statusHistoryJson: history,
      source: input.source ?? "MANUAL",
      requestedBy: input.requestedBy ?? "USER",
      idemKey: input.recommendationId ? `rec:${input.recommendationId}` : `manual:${inst.symbol}:${input.side}:${Date.now()}:${Math.floor(Math.random() * 1e6)}`,
      refPrice: lp.price,
      refPriceSource: lp.label,
      riskPlanJson: risk ? JSON.stringify({
        verdict: risk.verdict, position_size: risk.position_size,
        max_loss_estimate: risk.max_loss_estimate, risk_reward_ratio: risk.risk_reward_ratio,
        checks: risk.checks, budget: budget ? { plannedDeploy: budget.plannedDeploy, plannedRisk: budget.plannedRisk } : null,
        data_labels: { ref_price: lp.label, ref_source: lp.source, ref_ts: lp.ts?.toISOString?.() ?? null },
        timestamp: new Date().toISOString(),
      }) : JSON.stringify({ exit_order: isExit, note: "closing order — no entry gates required" }),
      notes: input.note?.slice(0, 500),
      approvedAt: new Date(),
    } as any,
  });

  // ── CAPITAL CONSTITUTION (sections 14–18): mandatory backend capital gate ──
  // Every entry order must reserve its full requirement (exposure + charges +
  // slippage) atomically before it can become live. Exits release capital and
  // are never blocked by the budget (they reduce exposure).
  let capitalResult: any = null;
  if (isEntry) {
    const priceBasis = orderType === "LIMIT" && input.limitPrice ? input.limitPrice
      : (orderType === "SL" || orderType === "SL_M") && input.triggerPrice ? input.triggerPrice
      : lp.price;
    capitalResult = await reserveForOrder(order.id, {
      instrumentClass: "EQUITY",
      symbol: inst.symbol,
      side: input.side,
      qty: sizedQty,
      price: priceBasis,
      product,
      stopLossPrice: input.stopLossPrice,
      isExit: false,
    }, {
      actor: input.requestedBy === "CEO" ? "AGENT:CEO" : "USER",
      source: input.source ?? "MANUAL",
      paperAccountId: account.id,
    });
    if (!capitalResult.ok) {
      await db.paperOrder.update({
        where: { id: order.id },
        data: {
          status: "REJECTED",
          statusHistoryJson: pushHistory(order.statusHistoryJson, {
            status: "CAPITAL_REJECTED",
            detail: `${capitalResult.code}: ${capitalResult.detail}`,
          }),
        },
      });
      await audit("SYSTEM", "PAPER_ORDER_CAPITAL_BLOCKED", "PaperOrder", order.id,
        `Capital enforcement rejected order: ${capitalResult.code} — ${capitalResult.detail}`,
        { code: capitalResult.code, detail: capitalResult.detail, checks: capitalResult.checks });
      await decisionEvent({ orderId: order.id, accountId: account.id, instrumentId: inst.id, symbol: inst.symbol,
        event: "CAPITAL_REJECTED", actor: input.requestedBy === "CEO" ? "AGENT:CEO" : "USER",
        reason: `${capitalResult.code}: ${capitalResult.detail}`,
        metadata: { checks: capitalResult.checks } });
      await notify("RISK", `🛑 CAPITAL LIMIT: ${inst.symbol} ${input.side} ${sizedQty} blocked\n${capitalResult.code}: ${capitalResult.detail}`);
      return {
        ok: false as const, error: "CAPITAL_BLOCKED", code: capitalResult.code,
        detail: capitalResult.detail, capital: capitalResult.state, checks: capitalResult.checks,
      };
    }
  }

  const initialStatus = orderType === "MARKET" ? "PENDING_FILL" : "OPEN";
  const activated = await db.paperOrder.update({
    where: { id: order.id },
    data: {
      status: initialStatus,
      statusHistoryJson: pushHistory(order.statusHistoryJson, {
        status: orderType === "MARKET" ? "PLACED_MARKET" : "OPEN",
        detail: `${orderType} ${input.side} ${sizedQty} × ${inst.symbol} (${product}, ${validity}) ref ${lp.source} ₹${lp.price}${isEntry ? " — capital approved" : " — exit order"}`,
      }),
    },
  });
  await audit(input.requestedBy === "CEO" ? "AGENT:CEO" : "USER", "PAPER_ORDER_PLACED", "PaperOrder", order.id,
    `SIMULATED ${orderType} ${input.side} ${sizedQty} × ${inst.symbol} @ ref ₹${lp.price} (${lp.label}) — ${activated.status}`,
    { orderType, validity, product, capitalReservationId: capitalResult?.reservation?.id ?? null });
  await decisionEvent({ orderId: order.id, accountId: account.id, instrumentId: inst.id, symbol: inst.symbol,
    event: "TRADE_CREATED", actor: input.requestedBy === "CEO" ? "AGENT:CEO" : "USER",
    newValue: { side: input.side, qty: sizedQty, orderType, product, validity,
                stop: input.stopLossPrice ?? null, target: input.targetPrice ?? null },
    reason: `${isExit ? "exit" : "entry"} order placed (${lp.label} ref ₹${lp.price})`,
    metadata: { ref_price_source: lp.source } });

  if (orderType === "MARKET") {
    const filled = await fillOrderNow(order.id);
    if (!filled.ok) {
      return { ok: false as const, error: filled.error, detail: (filled as any).detail ?? "" };
    }
    return { ok: true as const, order: filled.order, fill: filled.fill, risk };
  }

  await notify("PAPER", `📋 PAPER ${orderType} order OPEN: ${input.side} ${sizedQty} × ${inst.symbol}\n${orderType === "LIMIT" ? `Limit ₹${input.limitPrice}` : `Trigger ₹${input.triggerPrice}`}${input.stopLossPrice ? `\nSL ₹${input.stopLossPrice.toFixed(2)}` : ""}${input.targetPrice ? `\nTarget ₹${input.targetPrice.toFixed(2)}` : ""}\nRef ${lp.label} ₹${lp.price} · ${validity} · SIMULATED`);
  return { ok: true as const, order: activated };
}

/* ─────────────────────────── fills ─────────────────────────── */

export async function fillOrderNow(orderId: string, forcedFill?: { fill_price: number; reason: string; slippage_bps?: number }) {
  const order = await db.paperOrder.findUnique({ where: { id: orderId }, include: { instrument: true } });
  if (!order) return { ok: false as const, error: "ORDER_NOT_FOUND" } as const;
  if (["FILLED", "CANCELLED", "EXPIRED", "REJECTED"].includes(order.status)) {
    return { ok: false as const, error: "ORDER_NOT_OPEN", detail: order.status } as const;
  }
  const lp = await getLastLabeledPrice(order.instrumentId);
  if (!lp) return { ok: false as const, error: "PRICE_UNAVAILABLE" } as const;

  let fill: any;
  if (forcedFill) {
    const ch = await chargesFor(order.side, order.qty, forcedFill.fill_price, order.product, new Date().toISOString());
    fill = { filled: true, fill_price: forcedFill.fill_price, slippage_rs: Math.abs(forcedFill.fill_price - (order.refPrice ?? lp.price)) * order.qty, slippage_bps: forcedFill.slippage_bps ?? 0, ref_price: lp.price, qty: order.qty, charges: ch, simulated: true, reason: forcedFill.reason };
  } else {
    const bars = await getBars(order.instrumentId, "1d", 1);
    fill = await runEngine<any>("order.market_fill", {
      side: order.side, qty: order.qty, ref_price: lp.price,
      spread_bps: 6.0, seed: Math.floor(Math.abs(hashCode(order.id)) % 1e9),
      bar_volume: bars[0]?.v ?? null,
    }, 30_000);
    if (!fill.filled) return { ok: false as const, error: "FILL_FAILED", detail: fill.reason } as const;
    fill.charges = await chargesFor(order.side, fill.filled_qty ?? order.qty, fill.fill_price, order.product, new Date().toISOString());
  }

  const filledQty = fill.filled_qty ?? order.qty;
  const partial = filledQty < order.qty;

  /* ── ATOMIC FILL (audit §7.1) ─────────────────────────────────────────────
   * One database transaction covers: order-state validation + idempotency,
   * cumulative-fill update, account-scoped position update, realized-P&L trade
   * row, audit event and outbox notification row. Nothing here may leave a
   * FILLED order without its position — a failure rolls the whole fill back.
   * External side effects (Telegram, snapshots, budget) run AFTER commit. */
  const priceMap = await buildPriceMapForPaper(order.accountId).catch(() => new Map<string, number | null>());
  let txResult: any;
  try {
  txResult = await db.$transaction(async (tx) => {
    const fresh = await tx.paperOrder.findUnique({ where: { id: order.id } });
    if (!fresh) return { ok: false as const, error: "ORDER_NOT_FOUND" } as const;
    // idempotency: a retried callback for an already-(partially-)filled order
    // must never apply the same fill twice
    if (["FILLED", "CANCELLED", "EXPIRED", "REJECTED"].includes(fresh.status)) {
      return { ok: false as const, error: "ORDER_NOT_OPEN", detail: fresh.status } as const;
    }
    const toState = partial ? "PARTIAL" : "FILLED";
    assertTransition(fresh.status, toState);
    const posBefore = await tx.paperPosition.findUnique({
      where: positionKey(fresh.accountId, fresh.instrumentId),
    });
    const updated = await tx.paperOrder.update({
      where: { id: fresh.id },
      data: {
        status: toState,
        fillPrice: fill.fill_price,
        filledQty,
        slippageRs: fill.slippage_rs ?? 0,
        chargesJson: JSON.stringify(fill.charges),
        filledAt: new Date(),
        statusHistoryJson: pushHistory(fresh.statusHistoryJson, {
          status: partial ? "PARTIAL_FILL" : "FILLED",
          detail: `${filledQty}/${fresh.qty} @ ₹${fill.fill_price} (${fill.reason ?? "MARKET"}) charges ₹${fill.charges?.total ?? 0}`,
          by: "SYSTEM",
        }),
      },
    });
    const posInfo = await applyFillToPosition(fresh.instrumentId, fresh.side, filledQty, fill.fill_price, {
      accountId: fresh.accountId,
      stopLossPrice: fresh.stopLossPrice,
      targetPrice: fresh.targetPrice,
      trailConfigJson: fresh.trailConfigJson,
      riskPlanJson: fresh.riskPlanJson,
      entryOrderId: fresh.id,
    }, tx);
    // CAPITAL CONSTITUTION: settle the reservation / book realized P&L and
    // charges inside the same financial transaction. A missing reservation
    // throws and rolls the whole fill back (fail closed).
    await settleCapitalFill(tx, {
      orderId: fresh.id,
      paperAccountId: fresh.accountId,
      side: fresh.side,
      orderQty: fresh.qty,
      filledQty,
      fillPrice: fill.fill_price,
      chargesTotal: Number(fill.charges?.total ?? 0),
      action: posInfo.action as "OPENED" | "INCREASED" | "REDUCED" | "CLOSED" | "UNCHANGED",
      realizedGross: Number((posInfo as any).realizedPnl ?? 0),
      priceMap,
      actor: "SYSTEM",
    });
    await tx.auditLog.create({
      data: {
        actor: "SYSTEM",
        action: partial ? "PAPER_ORDER_PARTIAL_FILL" : "PAPER_ORDER_FILLED",
        entity: "PaperOrder",
        entityId: fresh.id,
        summary: `SIMULATED ${fresh.side} ${filledQty}/${fresh.qty} × ${order.instrument.symbol} @ ₹${fill.fill_price} (ref ${lp.label} ₹${lp.price})`,
        detailsJson: JSON.stringify({ fill, charges: fill.charges, simulated: true }),
      },
    });
    // outbox row: the notification is published only after this commit
    await tx.outboxEvent.create({
      data: {
        kind: "PAPER_FILL",
        dedupeKey: `paper-fill:${fresh.id}:${filledQty}:${fill.fill_price}`,
        payloadJson: JSON.stringify({
          orderId: fresh.id, symbol: order.instrument.symbol, side: fresh.side,
          filledQty, qty: fresh.qty, fillPrice: fill.fill_price,
          partial, simulated: true,
        }),
      },
    }).catch(async () => {
      // outbox row could not be written (e.g. dedupe collision on a retry):
      // record the attempt in the audit log, never fail the financial commit
      await tx.auditLog.create({
        data: {
          actor: "SYSTEM", action: "PAPER_FILL_OUTBOX_FALLBACK",
          entity: "PaperOrder", entityId: fresh.id,
          summary: `fill outbox row skipped (dedupe or unavailable): ${filledQty}@₹${fill.fill_price}`,
        },
      }).catch(() => {});
    });
    const exitInfo = posInfo.action === "CLOSED" || posInfo.action === "REDUCED"
      ? { realized: posInfo.realizedPnl, closingQty: (posInfo as any).closingQty ?? filledQty }
      : null;
    if (exitInfo) {
      const longEntry = fresh.side === "SELL";
      const entryOrder = await tx.paperOrder.findFirst({
        where: { instrumentId: fresh.instrumentId, status: "FILLED", side: longEntry ? "BUY" : "SELL", source: { in: ["MANUAL", "RECOMMENDATION"] } },
        orderBy: { filledAt: "desc" },
      });
      const net = exitInfo.realized - (fill.charges?.total ?? 0);
      const closedTrade = await tx.paperTrade.create({
        data: {
          orderId: entryOrder?.id ?? null,
          accountId: fresh.accountId,
          instrumentId: fresh.instrumentId,
          side: longEntry ? "LONG" : "SHORT",
          qty: exitInfo.closingQty,
          entryPrice: posBefore?.avgPrice ?? fill.ref_price,
          exitPrice: fill.fill_price,
          pnl: Math.round(net * 100) / 100,
          charges: Math.round((fill.charges?.total ?? 0) * 100) / 100,
          slippageRs: Math.round((fill.slippage_rs ?? 0) * 100) / 100,
          entryAt: posBefore?.openedAt ?? entryOrder?.filledAt ?? fresh.placedAt,
          exitAt: new Date(),
          exitReason: "MANUAL",
          partialNo: 1,
          strategy: "Paper office trade",
          recommendationId: entryOrder?.recommendationId ?? null,
        } as any,
      });
      await tx.auditLog.create({
        data: {
          actor: "SYSTEM", action: "PAPER_EXIT_JOURNALED",
          entity: "PaperTrade", entityId: closedTrade.id,
          summary: `SIMULATED manual exit: net ₹${net.toFixed(2)} (MANUAL)`,
          detailsJson: JSON.stringify({ charges: fill.charges?.total ?? 0 }),
        },
      });
      (exitInfo as any).closedTrade = closedTrade;
    }
    return { ok: true as const, updated, posInfo, posBefore,
             closedTradeId: (exitInfo as any)?.closedTrade?.id ?? null } as const;
  });
  } catch (e) {
    return { ok: false as const, error: "CAPITAL_SETTLEMENT_FAILED", detail: (e as Error).message } as const;
  }

  if (!txResult.ok) return txResult;
  const { updated, posInfo, closedTradeId } = txResult;

  // ── post-commit side effects (never inside the financial transaction) ──
  await notify("PAPER", `⚡ PAPER FILL: ${order.side} ${filledQty}${partial ? `/${order.qty}` : ""} × ${order.instrument.symbol} @ ₹${fill.fill_price}\nRef ${lp.label} ₹${lp.price} · slip ₹${(fill.slippage_rs ?? 0).toFixed(2)} · charges ₹${(fill.charges?.total ?? 0).toFixed(2)}\nSIMULATED — position ${posInfo.action}`);
  await recordBudgetIfNeeded(order, fill);
  // exit-aware timeline: a reducing/closing fill is a PARTIAL_EXIT / FINAL_EXIT
  // lifecycle event (master prompt §15), not a generic ENTRY
  const exitAction = posInfo.action === "CLOSED" ? "FINAL_EXIT" : posInfo.action === "REDUCED" ? "PARTIAL_EXIT" : "ENTRY";
  await decisionEvent({ orderId: order.id, accountId: order.accountId, instrumentId: order.instrumentId,
    symbol: order.instrument.symbol, positionRef: posInfo.position?.id ?? null,
    event: exitAction, actor: "SYSTEM",
    oldValue: exitAction === "ENTRY" ? null : { qty: (posInfo as any).closingQty ?? filledQty },
    newValue: exitAction === "ENTRY"
      ? { qty: filledQty, price: fill.fill_price, action: posInfo.action }
      : { booked: (posInfo as any).closingQty ?? filledQty, price: fill.fill_price,
          realized: (posInfo as any).realizedPnl ?? null, remaining: posInfo.position?.netQty ?? 0 },
    reason: exitAction === "ENTRY"
      ? `simulated fill ${filledQty} @ ₹${fill.fill_price} (ref ${lp.label})`
      : `${posInfo.action === "CLOSED" ? "position closed" : "partial exit"} @ ₹${fill.fill_price} — net ₹${((posInfo as any).realizedPnl ?? 0).toFixed(2)}`,
    metadata: { slippage_rs: fill.slippage_rs ?? 0, charges: fill.charges?.total ?? 0, partial, tradeId: closedTradeId } });
  // independent post-trade review fires automatically on every full close
  if (closedTradeId) {
    await import("@/lib/decision").then((m) => m.reviewTrade(closedTradeId))
      .catch(() => { /* review is advisory — never blocks the financial path */ });
    // Self-learning pipeline: durable workflow, queued AFTER the financial
    // transaction committed, never awaited on the order path. Exact-once is
    // enforced by the workflow idemKey + TradeExperience.tradeId uniqueness; a
    // crash between commit and enqueue is recovered by the scheduler sweep.
    void import("@/lib/learning/pipeline")
      .then((m) => m.queueTradeLearning(closedTradeId, { wait: false, trigger: "TRADE_CLOSED" }))
      .catch(() => { /* learning is asynchronous — never blocks execution */ });
  }
  await import("@/lib/paper").then((m) => m.createSnapshot()).catch(() => {});
  return { ok: true as const, order: updated, fill } as const;
}

async function recordBudgetIfNeeded(order: { source: string; side: string; instrumentId: string }, fill: any) {
  try {
    const inst = await db.instrument.findUnique({ where: { id: order.instrumentId } });
    if (!inst) return;
    const pos = await db.paperPosition.findUnique({ where: positionKey((order as any).accountId, order.instrumentId) });
    const opening = pos && ((order.side === "BUY" && pos.netQty > 0) || (order.side === "SELL" && pos.netQty < 0));
    if (!opening) return; // budget is an entry-side gate only
    const { recordBudgetOrder } = await import("@/lib/budget");
    await recordBudgetOrder({ symbol: inst.symbol, deploy: fill.filled_qty * fill.fill_price, risk: Math.abs(fill.fill_price - ((order as any).stopLossPrice ?? 0)) * fill.filled_qty });
  } catch { /* budget bookkeeping is best-effort; the gate itself is not */ }
}

/** Extended position application: averages entries, realizes partial exits,
 * maintains stops/targets/trailing state, and creates PaperTrade rows for
 * closes. Returns what happened (opened | increased | reduced | closed). */
export async function applyFillToPosition(
  instrumentId: string, side: string, qty: number, price: number,
  opts: {
    accountId?: string | null;
    stopLossPrice?: number | null;
    targetPrice?: number | null;
    trailConfigJson?: string | null;
    riskPlanJson?: string | null;
    entryOrderId?: string;
    exitReason?: string;
    partialNo?: number;
  } = {},
  tx?: Prisma.TransactionClient,
) {
  // Position identity is ACCOUNT-SCOPED (audit §7.2): two accounts trading the
  // same instrument hold independent positions. `tx` lets the caller include
  // this mutation in one atomic financial transaction.
  const q = tx ?? db;
  const key = positionKey(opts.accountId, instrumentId);
  const existing = await q.paperPosition.findUnique({ where: key });
  const signed = side === "BUY" ? qty : -qty;
  const inst = await q.instrument.findUnique({ where: { id: instrumentId } });

  if (!existing) {
    const sl = opts.stopLossPrice ?? (side === "BUY" ? price * 0.97 : price * 1.03);
    const targets = opts.targetPrice
      ? JSON.stringify([{ no: 1, price: opts.targetPrice, qtyPct: 100, hitAt: null }])
      : null;
    const pos = await q.paperPosition.create({
      data: {
        instrumentId,
        accountKey: accountKeyOf(opts.accountId),
        accountId: opts.accountId ?? null,
        netQty: signed,
        avgPrice: price,
        stopLoss: sl,
        stopLossKind: "FIXED",
        trailConfigJson: opts.trailConfigJson ?? null,
        trailStateJson: JSON.stringify({ current_stop: sl, highest: price, lowest: price, be_armed: false }),
        targetsJson: targets,
        riskPlanJson: opts.riskPlanJson ?? null,
      } as any,
    });
    return { action: "OPENED" as const, position: pos, realizedPnl: 0 };
  }

  const newQty = existing.netQty + signed;
  const dir = existing.netQty;
  // reduction / close: realize P&L
  if (Math.sign(newQty) !== Math.sign(dir) || newQty === 0) {
    const closingQty = Math.min(qty, Math.abs(existing.netQty));
    const realized = (price - existing.avgPrice) * closingQty * (dir > 0 ? 1 : -1);
    if (newQty === 0) {
      await q.paperPosition.delete({ where: { id: existing.id } });
      return { action: "CLOSED" as const, realizedPnl: realized, closingQty };
    }
    await q.paperPosition.update({
      where: { id: existing.id },
      data: { netQty: newQty, avgPrice: price, realizedPnl: existing.realizedPnl + realized },
    });
    return { action: "REDUCED" as const, realizedPnl: realized, closingQty };
  }
  // partial reduce WITHOUT flipping sign (e.g. long 14 → 10): realize P&L on
  // the closed quantity and shrink the position — never silently ignore it
  if (Math.abs(newQty) < Math.abs(existing.netQty)) {
    const closingQty = Math.abs(newQty - existing.netQty);
    const realized = (price - existing.avgPrice) * closingQty * (dir > 0 ? 1 : -1);
    const updatedPos = await q.paperPosition.update({
      where: { id: existing.id },
      data: { netQty: newQty, realizedPnl: existing.realizedPnl + realized },
    });
    return { action: "REDUCED" as const, realizedPnl: realized, closingQty, position: updatedPos };
  }
  // increase (same direction): weighted average
  if (Math.abs(newQty) > Math.abs(existing.netQty)) {
    const avg = (existing.avgPrice * existing.netQty + price * signed) / newQty;
    const trail = existing.trailStateJson ? JSON.parse(existing.trailStateJson) : {};
    const updatedPos = await q.paperPosition.update({
      where: { id: existing.id },
      data: {
        netQty: newQty, avgPrice: avg,
        trailStateJson: JSON.stringify({ ...trail, highest: Math.max(trail.highest ?? price, price), lowest: Math.min(trail.lowest ?? price, price) }),
      } as any,
    });
    return { action: "INCREASED" as const, position: updatedPos };
  }
  return { action: "UNCHANGED" as const, position: existing };
}

/* ─────────────────────────── pending order processing ─────────────────────────── */

export async function expireDayOrders(): Promise<number> {
  const now = new Date();
  const stale = await db.paperOrder.findMany({
    where: { status: { in: ["OPEN", "PARTIAL", "PENDING_FILL"] }, validity: "DAY", expiresAt: { lt: now } },
  });
  for (const o of stale) {
    await db.paperOrder.update({
      where: { id: o.id },
      data: {
        status: "EXPIRED",
        statusHistoryJson: pushHistory(o.statusHistoryJson, { status: "EXPIRED", detail: `DAY validity elapsed at ${o.expiresAt?.toISOString()}` }),
      },
    });
    await audit("SYSTEM", "PAPER_ORDER_EXPIRED", "PaperOrder", o.id, `DAY order expired unfilled`, {});
    await releaseReservation(o.id, "DAY order expired unfilled", "SYSTEM").catch(() => {});
  }
  return stale.length;
}

export interface ProcessResult {
  checked: number;
  filled: string[];
  partial: string[];
  expired: number;
  skippedStale: string[];
  trailingMoved: string[];
  exits: string[];
}

/** The paper market tick: process pending orders + trailing stops + exits.
 * Called by the scheduler during market hours and on demand from the UI/API. */
export async function processPendingOrders(): Promise<ProcessResult> {
  const res: ProcessResult = { checked: 0, filled: [], partial: [], expired: 0, skippedStale: [], trailingMoved: [], exits: [] };
  res.expired = await expireDayOrders();
  const scope = await activeScope();
  const orders = await db.paperOrder.findMany({
    where: { status: { in: ["OPEN", "PARTIAL", "PENDING_FILL"] }, ...scopeWhere(scope) },
    include: { instrument: true },
    orderBy: { placedAt: "asc" }, take: 200,
  });
  for (const order of orders) {
    res.checked++;
    const lp = await getLastLabeledPrice(order.instrumentId);
    if (!lp) { res.skippedStale.push(`${order.instrument.symbol}: no labeled price`); continue; }
    if (lp.stale) {
      res.skippedStale.push(`${order.instrument.symbol}: price ${Math.round((lp.ageMinutes ?? 0) / 60)}h old`);
      await db.paperOrder.update({
        where: { id: order.id },
        data: { statusHistoryJson: pushHistory(order.statusHistoryJson, { status: "SKIP_STALE", detail: `labeled price stale (${lp.ageMinutes}min) — order intact, processing resumes with fresh data` }) },
      }).catch(() => {});
      continue;
    }
    // ownership: an order may only fill against a position of its own account
    const pos = await db.paperPosition.findUnique({ where: positionKey((order as any).accountId, order.instrumentId) });
    if (pos && pos.accountId && order.accountId && pos.accountId !== order.accountId && pos.netQty !== 0) {
      continue; // conflicting position on the same instrument from another account
    }
    const bars = await getBars(order.instrumentId, "1d", 1);
    const bar = bars[bars.length - 1];
    const ref = {
      ltp: lp.price,
      open: bar?.o, high: bar?.h, low: bar?.l, close: bar?.c, volume: bar?.v,
      // gap attribution only for orders that rested across the bar open
      gap_eligible: !!bar && order.placedAt < new Date(bar.ts),
    };
    const check = await runEngine<any>("order.check_pending", {
      order: {
        side: order.side, order_type: order.orderType, qty: order.qty - order.filledQty,
        limit_price: order.limitPrice, trigger_price: order.triggerPrice,
      },
      ref, seed: Math.floor(Math.abs(hashCode(order.id + order.filledQty)) % 1e9),
    }, 20_000);
    if (!check.triggered) continue;
    if (!check.filled) {
      if (check.reason === "SL_LIMIT_NOT_FILLABLE") {
        await db.paperOrder.update({
          where: { id: order.id },
          data: { statusHistoryJson: pushHistory(order.statusHistoryJson, { status: "TRIGGERED_NO_FILL", detail: check.detail ?? "protective band not fillable — order stays open (no fictitious fill)" }) },
        });
      }
      continue;
    }
    const remaining = order.qty - order.filledQty;
    // liquidity-constrained partial: only when the bar carries real volume
    let fillQty = remaining;
    if (ref.volume && check.reason !== "GAP_THROUGH_STOP") {
      const plan = await runEngine<any>("order.partial_plan", { qty: remaining, bar_volume: ref.volume }, 20_000);
      if (plan.status === "CONSTRAINED" && plan.fillable_qty < remaining) fillQty = plan.fillable_qty;
    }
    const ch = await chargesFor(order.side, fillQty, check.fill_price, order.product, new Date().toISOString());
    const isExitOrder = !!pos && ((pos.netQty > 0 && order.side === "SELL") || (pos.netQty < 0 && order.side === "BUY"));
    // CAPITAL CONSTITUTION: revalidate the reservation against the actual fill
    // price and charges before the pending order is allowed to fill.
    if (!isExitOrder) {
      const reval = await revalidatePendingFill(order, fillQty, check.fill_price, Number(ch.total ?? 0));
      if (!reval.ok) {
        await db.paperOrder.update({
          where: { id: order.id },
          data: {
            status: "REJECTED",
            statusHistoryJson: pushHistory(order.statusHistoryJson, { status: "CAPITAL_REJECTED", detail: `${reval.code}: ${reval.detail}` }),
          },
        });
        await releaseReservation(order.id, `Pending fill blocked: ${reval.code}`, "SYSTEM").catch(() => {});
        await audit("SYSTEM", "PAPER_ORDER_CAPITAL_BLOCKED", "PaperOrder", order.id,
          `Pending fill blocked by capital enforcement: ${reval.code} — ${reval.detail}`, { code: reval.code });
        res.skippedStale.push(`${order.instrument.symbol}: capital blocked (${reval.code})`);
        continue;
      }
    }
    const nowFilled = order.filledQty + fillQty;
    // Optimistic claim: only fill if the order is STILL open with exactly the
    // filledQty we snapshotted — the scheduler tick and the /process endpoint
    // can race, and SQLite serialises writes but not the read-check-write
    // sequence. Losing the claim means another tick already applied this fill.
    const claim = await db.paperOrder.updateMany({
      where: { id: order.id, status: { in: ["OPEN", "PARTIAL", "PENDING_FILL"] }, filledQty: order.filledQty },
      data: {
        status: nowFilled >= order.qty ? "FILLED" : "PARTIAL",
        fillPrice: check.fill_price,
        filledQty: nowFilled,
        slippageRs: (order.slippageRs ?? 0) + (Math.abs(check.fill_price - (order.refPrice ?? lp.price)) * fillQty),
        chargesJson: JSON.stringify(ch),
        filledAt: nowFilled >= order.qty ? new Date() : order.filledAt,
        statusHistoryJson: pushHistory(order.statusHistoryJson, {
          status: nowFilled >= order.qty ? "FILLED" : "PARTIAL_FILL",
          detail: `${check.reason}: ${fillQty} @ ₹${check.fill_price} (${nowFilled}/${order.qty}) charges ₹${ch.total}`,
        }),
      },
    });
    if (claim.count === 0) { res.skippedStale.push(`${order.instrument.symbol}: order already processed by a concurrent tick`); continue; }
    await applyFillToPosition(order.instrumentId, order.side, fillQty, check.fill_price, {
      accountId: order.accountId,
      stopLossPrice: order.stopLossPrice,
      targetPrice: order.targetPrice,
      trailConfigJson: order.trailConfigJson,
      riskPlanJson: order.riskPlanJson,
      entryOrderId: order.id,
    });
    // journal: exits (reducing fills) must produce a PaperTrade row exactly
    // like the risk-monitor exit path — no silent position closes
    const posAfter = await db.paperPosition.findUnique({ where: positionKey(order.accountId, order.instrumentId) });
    const wasExit = !posAfter || ((order.side === "SELL" && (posAfter.netQty < (pos?.netQty ?? 0))) || (order.side === "BUY" && (posAfter.netQty > (pos?.netQty ?? 0))));
    let realizedGross = 0;
    if (wasExit) {
      const longEntry = order.side === "SELL";
      const exitReason = order.orderType === "TARGET" ? "TARGET"
        : (order.orderType === "SL" || order.orderType === "SL_M") ? (check.reason === "GAP_THROUGH_STOP" ? "GAP_STOP" : "STOP")
        : "MANUAL";
      const gross = (check.fill_price - (pos?.avgPrice ?? order.refPrice ?? check.fill_price)) * fillQty * (longEntry ? 1 : -1);
      realizedGross = gross;
      const net = gross - ch.total;
      const entryOrder = await db.paperOrder.findFirst({
        where: { instrumentId: order.instrumentId, status: "FILLED", side: longEntry ? "BUY" : "SELL", source: { in: ["MANUAL", "RECOMMENDATION"] } },
        orderBy: { filledAt: "desc" },
      });
      const closedTrade = await db.paperTrade.create({
        data: {
          orderId: entryOrder?.id ?? null,
          accountId: order.accountId,
          instrumentId: order.instrumentId,
          side: longEntry ? "LONG" : "SHORT",
          qty: fillQty,
          entryPrice: pos?.avgPrice ?? order.refPrice ?? check.fill_price,
          exitPrice: check.fill_price,
          pnl: Math.round(net * 100) / 100,
          charges: Math.round(ch.total * 100) / 100,
          slippageRs: Math.abs(check.fill_price - (order.refPrice ?? check.fill_price)) * fillQty,
          entryAt: entryOrder?.filledAt ?? order.placedAt,
          exitAt: new Date(),
          exitReason,
          partialNo: 1,
          strategy: "Paper office trade",
          recommendationId: entryOrder?.recommendationId ?? null,
        } as any,
      });
      await audit("SYSTEM", "PAPER_EXIT_JOURNALED", "PaperTrade", order.id,
        `SIMULATED exit via pending ${order.orderType}: net ₹${net.toFixed(2)} (${exitReason})`, { reason: exitReason });
      // Every completed close feeds the learning pipeline exactly once.
      void import("@/lib/learning/pipeline")
        .then((m) => m.queueTradeLearning(closedTrade.id, { wait: false, trigger: "TRADE_CLOSED" }))
        .catch(() => {});
      if (posAfter && order.targetPrice) {
        // keep the remaining position's trailing/targets coherent after a
        // partial exit booked via a pending order
        const state = posAfter.trailStateJson ? JSON.parse(posAfter.trailStateJson) : {};
        await db.paperPosition.update({
          where: { id: posAfter.id },
          data: { realizedPnl: posAfter.realizedPnl + net, trailStateJson: JSON.stringify(state) },
        }).catch(() => {});
      }
    }
    // CAPITAL CONSTITUTION: settle the fill against the capital ledger.
    try {
      await settleCapitalFill(db as any, {
        orderId: order.id,
        paperAccountId: order.accountId,
        side: order.side,
        orderQty: order.qty,
        filledQty: fillQty,
        fillPrice: check.fill_price,
        chargesTotal: Number(ch.total ?? 0),
        action: wasExit ? (posAfter ? "REDUCED" : "CLOSED") : (pos ? "INCREASED" : "OPENED"),
        realizedGross,
        actor: "SYSTEM",
      });
    } catch (e) {
      await db.paperOrder.update({
        where: { id: order.id },
        data: {
          status: "RECONCILIATION_REQUIRED",
          statusHistoryJson: pushHistory(order.statusHistoryJson, { status: "CAPITAL_SETTLEMENT_FAILED", detail: (e as Error).message }),
        },
      }).catch(() => {});
      await audit("SYSTEM", "CAPITAL_SETTLEMENT_FAILED", "PaperOrder", order.id,
        `Fill capital settlement failed: ${(e as Error).message}`, {}).catch(() => {});
    }
    await audit("SYSTEM", `PAPER_ORDER_FILLED_${check.reason}`, "PaperOrder", order.id,
      `SIMULATED ${order.side} ${fillQty} × ${order.instrument.symbol} @ ₹${check.fill_price} — ${check.reason}${check.gap_bps ? ` (gap ${check.gap_bps}bps)` : ""}`,
      { check, charges: ch });
    if (check.reason === "GAP_THROUGH_STOP") {
      await notify("PAPER", `📉 PAPER GAP-THROUGH-STOP fill: ${order.side} ${fillQty} × ${order.instrument.symbol}\nTrigger ₹${order.triggerPrice} but bar OPENED beyond it — filled honestly at open ₹${check.fill_price} (gap ${check.gap_bps}bps)\nSIMULATED`);
    } else {
      await notify("PAPER", `⚡ PAPER FILL: ${order.side} ${fillQty} × ${order.instrument.symbol} @ ₹${check.fill_price} (${check.reason}, ${nowFilled}/${order.qty})\nRef ${lp.label} ₹${lp.price} · SIMULATED`);
    }
    (nowFilled >= order.qty ? res.filled : res.partial).push(`${order.instrument.symbol} ${fillQty} @ ₹${check.fill_price} (${check.reason})`);
  }
  await updateTrailingStops();
  const exits = await checkPositionExits();
  res.exits = exits.triggers;
  return res;
}

/* ─────────────────────────── trailing stops ─────────────────────────── */

export async function updateTrailingStops(): Promise<string[]> {
  const scope = await activeScope();
  const positions = await db.paperPosition.findMany({
    where: { trailConfigJson: { not: null }, ...scopeWhere(scope) },
    include: { instrument: true },
  });
  const moved: string[] = [];
  for (const p of positions) {
    const cfg = JSON.parse(p.trailConfigJson || "{}");
    const state = JSON.parse(p.trailStateJson || "{}");
    const bars = await getBars(p.instrumentId, "1d", 30);
    if (bars.length < 5) continue;
    const upd = await runEngine<any>("order.trailing_update", {
      config: { kind: cfg.kind ?? "FIXED_PCT", value: cfg.value, side: p.netQty > 0 ? "LONG" : "SHORT" },
      state: {
        entry: p.avgPrice, current_stop: state.current_stop ?? p.stopLoss,
        highest_since_entry: state.highest ?? p.avgPrice, lowest_since_entry: state.lowest ?? p.avgPrice,
        be_armed: state.be_armed ?? false,
      },
      bars: bars.slice(-25),
    }, 20_000);
    await db.paperPosition.update({
      where: { id: p.id },
      data: {
        trailStateJson: JSON.stringify({
          current_stop: upd.new_stop, highest: upd.highest ?? state.highest, lowest: upd.lowest ?? state.lowest,
          be_armed: upd.be_armed ?? false, rule: upd.rule, detail: upd.detail, updated_at: new Date().toISOString(),
        }),
        stopLoss: upd.new_stop,
        stopLossKind: cfg.kind ?? "FIXED_PCT",
        lastTriggerCheckAt: new Date(),
      } as any,
    });
    if (upd.moved) {
      moved.push(`${p.instrument.symbol}: stop → ₹${upd.new_stop} (${upd.rule})`);
      await decisionEvent({ positionRef: p.id, accountId: p.accountId, instrumentId: p.instrumentId,
        symbol: p.instrument.symbol, event: "TRAILING", actor: "SYSTEM",
        oldValue: state.current_stop ?? p.stopLoss, newValue: upd.new_stop,
        reason: upd.detail, metadata: { rule: upd.rule, kind: cfg.kind } });
    }
  }
  return moved;
}

/* ─────────────────────────── position exit monitoring ─────────────────────────── */

export async function checkPositionExits(): Promise<{ triggers: string[] }> {
  const scope = await activeScope();
  const positions = await db.paperPosition.findMany({ where: scopeWhere(scope), include: { instrument: true } });
  const triggers: string[] = [];
  for (const p of positions) {
    const lp = await getLastLabeledPrice(p.instrumentId);
    if (!lp || lp.stale) continue;
    const bar = (await getBars(p.instrumentId, "1d", 1))[0];
    const state = p.trailStateJson ? JSON.parse(p.trailStateJson) : {};
    const stop = state.current_stop ?? p.stopLoss;
    const long = p.netQty > 0;
    const exitSide = long ? "SELL" : "BUY";
    // 1. protective stop (gap-aware via the bar OPEN, only when the position
    //    existed before that bar opened — a mid-session position has no gap)
    if (stop && stop > 0) {
      const gapEligible = !!bar && p.openedAt < new Date(bar.ts);
      const gapHit = gapEligible && bar && ((long && bar.o <= stop) || (!long && bar.o >= stop));
      const ltpHit = long ? lp.price <= stop : lp.price >= stop;
      if (gapHit || ltpHit) {
        // the WORST honest price: a gap fill at the open can only be worse
        // than the current market (lower for a long exit, higher for a short cover)
        // A non-gap stop exit is a MARKET order into the book — it pays the
        // same spread/impact the pending-order path charges market fills
        // (6 bps, matching fillOrderNow). Target exits stay at the limit price.
        let fillPrice = gapHit ? (long ? Math.min(bar.o, lp.price) : Math.max(bar.o, lp.price)) : lp.price;
        let exitSlippageRs = 0;
        if (!gapHit) {
          fillPrice = long ? fillPrice * (1 + 6.0 / 10_000) : fillPrice * (1 - 6.0 / 10_000);
          exitSlippageRs = Math.abs(fillPrice - lp.price) * Math.abs(p.netQty);
        }
        const closed = await exitPositionPartial(p.instrumentId, Math.abs(p.netQty), fillPrice,
          gapHit ? "GAP_STOP" : (p.stopLossKind && p.stopLossKind !== "FIXED" ? "TRAILING_STOP" : "STOP"),
          undefined, { slippageRs: exitSlippageRs, refLabel: lp.label, positionId: p.id });
        if (closed.ok) {
          triggers.push(`${p.instrument.symbol}: ${gapHit ? "GAP_STOP" : "STOP"} @ ₹${fillPrice}`);
          await notify("PAPER", `🛑 PAPER STOP ${gapHit ? "(gap-through)" : ""}: ${p.instrument.symbol} exited ${Math.abs(p.netQty)} @ ₹${fillPrice}${closed.netPnl != null ? `\nNet P&L ₹${closed.netPnl.toFixed(2)} (charges ₹${closed.charges?.toFixed(2)})` : ""}\nSIMULATED`);
        }
        continue;
      }
    }
    // 2. profit targets with partial booking
    const targets = p.targetsJson ? JSON.parse(p.targetsJson) as any[] : [];
    for (const t of targets.filter((t) => !t.hitAt)) {
      const hit = long ? lp.price >= t.price : lp.price <= t.price;
      if (!hit) continue;
      const qty = Math.max(1, Math.floor(Math.abs(p.netQty) * (t.qtyPct ?? 100) / 100));
      const closed = await exitPositionPartial(p.instrumentId, Math.min(qty, Math.abs(p.netQty)), t.price, "TARGET", t.no,
        { refLabel: lp.label, positionId: p.id });
      if (closed.ok) {
        triggers.push(`${p.instrument.symbol}: TARGET${t.no} @ ₹${t.price} (${qty} units)`);
        await notify("PAPER", `🎯 PAPER TARGET${t.no}: ${p.instrument.symbol} booked ${qty} @ ₹${t.price}${closed.netPnl != null ? ` — net ₹${closed.netPnl.toFixed(2)}` : ""}\nRemaining position: ${Math.abs(p.netQty) - qty}\nSIMULATED`);
      }
      break; // one target per check cycle
    }
  }
  return { triggers };
}

/** Exit (fully or partially) a position at a given simulated price.
 * `slippageRs` carries the honest execution cost of a stop-market exit and
 * `refLabel` the real labeled-source of the reference price (never a
 * fabricated pseudo-source). */
export async function exitPositionPartial(
  instrumentId: string, qty: number, price: number,
  reason: string, targetNo?: number,
  opts?: { slippageRs?: number; refLabel?: string; positionId?: string },
) {
  // positionId pins the exact account-scoped row (two accounts may hold the
  // same instrument); without it we fall back to the first matching row.
  const pos = opts?.positionId
    ? await db.paperPosition.findUnique({ where: { id: opts.positionId }, include: { instrument: true } })
    : await db.paperPosition.findFirst({ where: { instrumentId }, include: { instrument: true } });
  if (!pos) return { ok: false as const, error: "NO_POSITION" } as const;
  const exitQty = Math.min(Math.floor(qty), Math.abs(pos.netQty));
  if (!(exitQty > 0)) return { ok: false as const, error: "INVALID_QTY" } as const;
  const long = pos.netQty > 0;
  const side = long ? "SELL" : "BUY";
  const ch = await chargesFor(side, exitQty, price, "INTRADAY", new Date().toISOString());
  const gross = (price - pos.avgPrice) * exitQty * (long ? 1 : -1);
  const net = gross - ch.total;

  const exitOrder = await db.paperOrder.create({
    data: {
      instrumentId, accountId: pos.accountId, side, qty: exitQty,
      orderType: reason === "TARGET" ? "TARGET" : "SL_M",
      triggerPrice: price, status: "FILLED", source: "RISK_EXIT", requestedBy: "SYSTEM",
      idemKey: `exit:${instrumentId}:${reason}:${targetNo ?? "all"}:${Date.now()}`,
      refPrice: price, refPriceSource: opts?.refLabel ?? "MOCK",
      fillPrice: price, filledQty: exitQty, slippageRs: Math.round((opts?.slippageRs ?? 0) * 100) / 100,
      chargesJson: JSON.stringify(ch),
      approvedAt: new Date(), filledAt: new Date(),
      notes: `Simulated ${reason} exit ${exitQty} of ${Math.abs(pos.netQty)} — realized ₹${net.toFixed(2)}`,
      statusHistoryJson: pushHistory(null, { status: "FILLED", detail: `${reason} exit at ₹${price}` }),
    } as any,
  });
  // find the originating entry order for journal linkage
  const entryOrder = await db.paperOrder.findFirst({
    where: { instrumentId, status: "FILLED", side: long ? "BUY" : "SELL", source: { in: ["MANUAL", "RECOMMENDATION"] } },
    orderBy: { filledAt: "desc" },
  });
  const trade = await db.paperTrade.create({
    data: {
      orderId: entryOrder?.id ?? null,
      accountId: pos.accountId,
      instrumentId,
      side: long ? "LONG" : "SHORT",
      qty: exitQty,
      entryPrice: pos.avgPrice, exitPrice: price,
      pnl: Math.round(net * 100) / 100, charges: Math.round(ch.total * 100) / 100,
      slippageRs: Math.round((opts?.slippageRs ?? 0) * 100) / 100,
      entryAt: entryOrder?.filledAt ?? pos.openedAt, exitAt: new Date(),
      exitReason: reason,
      partialNo: targetNo ?? 1,
      strategy: "Paper office trade",
      recommendationId: entryOrder?.recommendationId ?? null,
    } as any,
  });
  const remaining = Math.abs(pos.netQty) - exitQty;
  if (remaining <= 0) {
    await db.paperPosition.delete({ where: { id: pos.id } });
  } else {
    const targets = pos.targetsJson ? JSON.parse(pos.targetsJson) : [];
    if (targetNo) {
      const t = targets.find((x: any) => x.no === targetNo);
      if (t) t.hitAt = new Date().toISOString();
    }
    const state = pos.trailStateJson ? JSON.parse(pos.trailStateJson) : {};
    await db.paperPosition.update({
      where: { id: pos.id },
      data: {
        netQty: long ? remaining : -remaining,
        realizedPnl: pos.realizedPnl + net,
        targetsJson: JSON.stringify(targets),
        trailStateJson: JSON.stringify(state),
      } as any,
    });
  }
  // CAPITAL CONSTITUTION: exits book realized P&L and charges in the ledger.
  try {
    await settleCapitalFill(db as any, {
      orderId: exitOrder.id,
      paperAccountId: pos.accountId,
      side,
      orderQty: exitQty,
      filledQty: exitQty,
      fillPrice: price,
      chargesTotal: Number(ch.total ?? 0),
      action: remaining > 0 ? "REDUCED" : "CLOSED",
      realizedGross: gross,
      actor: "SYSTEM",
    });
  } catch (e) {
    await audit("SYSTEM", "CAPITAL_SETTLEMENT_FAILED", "PaperOrder", exitOrder.id,
      `Exit capital settlement failed: ${(e as Error).message}`, {}).catch(() => {});
  }
  await audit("SYSTEM", "PAPER_POSITION_EXIT", "PaperTrade", trade.id,
    `SIMULATED ${reason} exit ${exitQty} × ${pos.instrument.symbol} @ ₹${price} — net ₹${net.toFixed(2)}`,
    { reason, charges: ch, partial: remaining > 0 });
  await decisionEvent({ orderId: exitOrder.id, accountId: pos.accountId, instrumentId,
    symbol: pos.instrument.symbol, positionRef: pos.id,
    event: remaining > 0 ? "PARTIAL_EXIT" : "FINAL_EXIT", actor: "SYSTEM",
    oldValue: { qty: Math.abs(pos.netQty) }, newValue: { booked: exitQty, price, remaining },
    reason: `${reason} exit${targetNo ? ` T${targetNo}` : ""}: net ₹${net.toFixed(2)}`,
    metadata: { charges: ch.total, slippage_rs: opts?.slippageRs ?? 0 } });
  // independent post-trade review (never blocks the financial path)
  try {
    const { reviewTrade } = await import("@/lib/decision");
    await reviewTrade(trade.id);
  } catch { /* review is advisory */ }
  await import("@/lib/paper").then((m) => m.createSnapshot()).catch(() => {});
  return { ok: true as const, trade, exitOrder, netPnl: net, charges: ch.total, remaining } as const;
}

/* ─────────────────────────── modify / cancel ─────────────────────────── */

export async function modifyOrder(orderId: string, patch: { qty?: number; limitPrice?: number; triggerPrice?: number; validity?: "DAY" | "GTC" }) {
  const order = await db.paperOrder.findUnique({ where: { id: orderId } });
  if (!order) return { ok: false as const, error: "NOT_FOUND" };
  if (!["OPEN", "PARTIAL"].includes(order.status)) {
    return { ok: false as const, error: "NOT_MODIFIABLE", detail: `status=${order.status}` };
  }
  const data: any = { modifiedAt: new Date() };
  if (patch.qty && patch.qty > order.filledQty) data.qty = Math.floor(patch.qty);
  if (patch.limitPrice != null) data.limitPrice = patch.limitPrice;
  if (patch.triggerPrice != null) data.triggerPrice = patch.triggerPrice;
  if (patch.validity) {
    data.validity = patch.validity;
    data.expiresAt = patch.validity === "DAY" ? nextCloseIST() : null;
  }
  data.statusHistoryJson = pushHistory(order.statusHistoryJson, {
    status: "MODIFIED", detail: `qty ${order.qty}→${data.qty ?? order.qty}, limit ${order.limitPrice}→${data.limitPrice ?? order.limitPrice}, trigger ${order.triggerPrice}→${data.triggerPrice ?? order.triggerPrice}`,
  });
  // CAPITAL CONSTITUTION: a modified entry order must re-reserve at the new
  // size/price. If the new requirement does not fit, the modification is refused.
  const existingRes = await db.capitalReservation.findUnique({ where: { orderId } });
  if (existingRes && existingRes.status === "ACTIVE") {
    const inst = await db.instrument.findUnique({ where: { id: order.instrumentId } });
    const newQty = data.qty ?? order.qty;
    const newPrice = data.limitPrice ?? order.limitPrice ?? data.triggerPrice ?? order.triggerPrice ?? order.refPrice ?? 0;
    const oldPrice = order.limitPrice ?? order.triggerPrice ?? order.refPrice ?? 0;
    const oldQty = order.qty;
    if (inst && (newQty !== oldQty || newPrice !== oldPrice)) {
      await releaseReservation(orderId, "order modified — re-reserving", "USER").catch(() => {});
      const remainingQty = newQty - order.filledQty;
      const reRes = await reserveForOrder(orderId, {
        instrumentClass: "EQUITY", symbol: inst.symbol, side: order.side as "BUY" | "SELL",
        qty: remainingQty, price: newPrice, product: order.product as "INTRADAY" | "DELIVERY",
        stopLossPrice: order.stopLossPrice ?? undefined, isExit: false,
      }, {
        actor: "USER", source: "MODIFY", paperAccountId: order.accountId ?? undefined,
        reservationOrderQty: newQty, alreadyFilledQty: order.filledQty,
      });
      if (!reRes.ok) {
        // restore the original reservation so the untouched order stays valid
        await reserveForOrder(orderId, {
          instrumentClass: "EQUITY", symbol: inst.symbol, side: order.side as "BUY" | "SELL",
          qty: oldQty - order.filledQty, price: oldPrice, product: order.product as "INTRADAY" | "DELIVERY",
          stopLossPrice: order.stopLossPrice ?? undefined, isExit: false,
        }, {
          actor: "USER", source: "MODIFY_RESTORE", paperAccountId: order.accountId ?? undefined,
          reservationOrderQty: oldQty, alreadyFilledQty: order.filledQty,
        }).catch(() => {});
        return { ok: false as const, error: "CAPITAL_BLOCKED", code: reRes.code, detail: reRes.detail };
      }
    }
  }
  const updated = await db.paperOrder.update({ where: { id: orderId }, data });
  await audit("USER", "PAPER_ORDER_MODIFIED", "PaperOrder", orderId, "Pending order modified (lifecycle recorded)", { patch });
  return { ok: true as const, order: updated };
}

/** EMERGENCY CANCEL-ALL (master-prompt §6): engage alongside the kill switch.
 * Cancels every still-open order through the validated state machine and
 * reports each outcome — never silently. */
export async function cancelAllOpenOrders(reason: string): Promise<{
  cancelled: Array<{ orderId: string; symbol: string | null }>;
  failed: Array<{ orderId: string; error: string }>;
}> {
  const open = await db.paperOrder.findMany({
    where: { status: { in: ["OPEN", "PARTIAL", "PENDING_FILL", "PENDING_APPROVAL", "CANCEL_PENDING"] } },
    select: { id: true, instrumentId: true },
  });
  const cancelled: Array<{ orderId: string; symbol: string | null }> = [];
  const failed: Array<{ orderId: string; error: string }> = [];
  for (const o of open) {
    try {
      const res = await cancelOrder(o.id, `EMERGENCY_CANCEL_ALL: ${reason}`);
      if (res.ok) {
        const inst = await db.instrument.findUnique({ where: { id: o.instrumentId }, select: { symbol: true } });
        cancelled.push({ orderId: o.id, symbol: inst?.symbol ?? null });
      } else {
        failed.push({ orderId: o.id, error: String((res as any).error ?? "unknown") });
      }
    } catch (e) {
      failed.push({ orderId: o.id, error: String((e as Error).message).slice(0, 160) });
    }
  }
  await audit("SYSTEM", "EMERGENCY_CANCEL_ALL", "PaperOrder", null,
    `${reason}: cancelled ${cancelled.length}, failed ${failed.length}`, {}).catch(() => {});
  return { cancelled, failed };
}

export async function cancelOrder(orderId: string, note?: string) {
  const order = await db.paperOrder.findUnique({ where: { id: orderId } });
  if (!order) return { ok: false as const, error: "NOT_FOUND" };
  if (!["OPEN", "PARTIAL", "PENDING_FILL"].includes(order.status)) {
    return { ok: false as const, error: "NOT_CANCELLABLE", detail: `status=${order.status}` };
  }
  await db.paperOrder.update({
    where: { id: orderId },
    data: {
      status: "CANCELLED",
      statusHistoryJson: pushHistory(order.statusHistoryJson, { status: "CANCELLED", detail: note ?? "cancelled by operator" }),
    },
  });
  await audit("USER", "PAPER_ORDER_CANCELLED", "PaperOrder", orderId, note || "Cancelled by operator", {});
  await releaseReservation(orderId, note || "order cancelled by operator", "USER").catch(() => {});
  await notify("PAPER", `🚫 PAPER order cancelled: ${order.side} ${order.qty} × order ${order.id.slice(-6)} (${order.orderType}) — SIMULATED`);
  return { ok: true as const };
}

/* ─────────────────────────── risk monitor ─────────────────────────── */

export async function riskMonitor() {
  const cfg = await getRiskConfig();
  const acct = await computeAccountState();
  const scope = await activeScope();
  const positions = await db.paperPosition.findMany({
    where: scopeWhere(scope), include: { instrument: true }, orderBy: { openedAt: "desc" },
  });
  const rows: Array<Record<string, unknown>> = [];
  for (const p of positions) {
    const lp = await getLastLabeledPrice(p.instrumentId);
    const state = p.trailStateJson ? JSON.parse(p.trailStateJson) : {};
    const stop = state.current_stop ?? p.stopLoss;
    const targets = (p.targetsJson ? JSON.parse(p.targetsJson) : []) as any[];
    const long = p.netQty > 0;
    const price = lp?.price ?? null;
    let stopDistPct: number | null = null;
    if (price && stop) stopDistPct = Math.round(Math.abs(price - stop) / price * 10000) / 100;
    const nextTarget = targets.find((t: any) => !t.hitAt) ?? null;
    rows.push({
      symbol: p.instrument.symbol, sector: p.instrument.sector,
      netQty: p.netQty, avgPrice: p.avgPrice, last: price,
      priceLabel: lp?.label ?? "UNAVAILABLE", priceStale: lp?.stale ?? true,
      stop, stopKind: p.stopLossKind, stopDistPct,
      trail: p.trailConfigJson ? { config: JSON.parse(p.trailConfigJson), state } : null,
      targets, nextTarget: nextTarget ? { no: nextTarget.no, price: nextTarget.price, distPct: price ? Math.round(Math.abs(nextTarget.price - price) / price * 10000) / 100 : null } : null,
      riskAmount: stop ? Math.abs(p.avgPrice - stop) * Math.abs(p.netQty) : null,
      unrealized: price ? (price - p.avgPrice) * p.netQty : null,
    });
  }
  return {
    account: { id: acct.accountId, name: acct.accountName, capital: acct.capital, equity: acct.equity, cash: acct.cash },
    limits: {
      dailyLossLimitPct: cfg.dailyLossLimitPct, dailyLossUsed: acct.todayPnl,
      weeklyDdLimitPct: cfg.weeklyDdLimitPct, weekPnl: acct.weekPnl,
      consecutiveLossDays: acct.consecutiveLossDays, consecutiveLossTrades: acct.consecutiveLossTrades,
      maxOpenPositions: cfg.maxOpenPositions, openPositions: rows.length,
      maxSectorPct: cfg.maxSectorPct,
      killSwitch: cfg.killSwitch, tradingEnabled: cfg.tradingEnabled,
    },
    positions: rows,
    staleBlocked: acct.priceUnavailable,
    note: "If labeled prices go stale, NEW paper entries and pending-order processing freeze until reliable data returns (NO_TRADE rule).",
  };
}

function hashCode(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) { h = (h << 5) - h + s.charCodeAt(i); h |= 0; }
  return h;
}

/* ─────────────────── reconciliation (audit §7.4) ───────────────────
 * Internal orders ↔ fills ↔ positions ↔ trades. Broker/exchange confirms are
 * the external source of truth in live mode; here the paper ledger must be
 * internally consistent at all times. This function REPORTS mismatches — it
 * never silently repairs financial history (repairs are append-only
 * corrections requiring an owner decision). */
export async function reconcilePaperLedger(): Promise<{
  ok: boolean;
  checkedAt: string;
  checks: Array<{ name: string; ok: boolean; detail: string; severity: "INFO" | "WARN" | "ERROR" }>;
  mismatches: Array<{ kind: string; accountId: string | null; instrumentId: string; expected: number; actual: number; orderId?: string }>;
}> {
  const checkedAt = new Date().toISOString();
  const checks: Array<{ name: string; ok: boolean; detail: string; severity: "INFO" | "WARN" | "ERROR" }> = [];
  const mismatches: Array<{ kind: string; accountId: string | null; instrumentId: string; expected: number; actual: number; orderId?: string }> = [];

  const orders = await db.paperOrder.findMany({});
  const positions = await db.paperPosition.findMany({});
  const trades = await db.paperTrade.findMany({});

  // 1. per (account, instrument): Σ signed FILLED order quantities == netQty
  const expected = new Map<string, { accountId: string | null; instrumentId: string; qty: number }>();
  for (const o of orders) {
    if (o.status !== "FILLED" && o.status !== "PARTIAL") continue;
    const filled = o.filledQty ?? 0;
    if (filled <= 0) continue;
    const k = `${accountKeyOf(o.accountId)}|${o.instrumentId}`;
    const cur = expected.get(k) ?? { accountId: o.accountId, instrumentId: o.instrumentId, qty: 0 };
    cur.qty += o.side === "BUY" ? filled : -filled;
    expected.set(k, cur);
  }
  const actual = new Map<string, number>();
  for (const p of positions) actual.set(`${p.accountKey}|${p.instrumentId}`, p.netQty);
  for (const [k, exp] of expected) {
    const act = actual.get(k) ?? 0;
    if (act !== exp.qty) {
      mismatches.push({ kind: "POSITION_FILL_MISMATCH", accountId: exp.accountId, instrumentId: exp.instrumentId, expected: exp.qty, actual: act });
    }
  }
  for (const [k, qty] of actual) {
    if (!expected.has(k) && qty !== 0) {
      const [accountKey, instrumentId] = k.split("|");
      mismatches.push({ kind: "ORPHAN_POSITION", accountId: accountKey, instrumentId, expected: 0, actual: qty });
    }
  }
  checks.push({
    name: "positions_match_filled_orders", ok: mismatches.length === 0,
    detail: mismatches.length ? `${mismatches.length} position/fill mismatch(es)` : `${expected.size} account-instrument pair(s) consistent`,
    severity: mismatches.length ? "ERROR" : "INFO",
  });

  // 2. filled orders carry coherent cumulative quantities
  const badQty = orders.filter((o) => (o.status === "FILLED" || o.status === "PARTIAL") &&
    (!(o.filledQty! > 0) || o.filledQty! > o.qty));
  checks.push({
    name: "filled_qty_within_order_qty", ok: badQty.length === 0,
    detail: badQty.length ? `${badQty.length} order(s) with incoherent filledQty` : "all filled quantities within order size",
    severity: badQty.length ? "ERROR" : "INFO",
  });
  for (const o of badQty) {
    mismatches.push({ kind: "FILLED_QTY_INCOHERENT", accountId: o.accountId, instrumentId: o.instrumentId, expected: o.qty, actual: o.filledQty ?? 0, orderId: o.id });
  }

  // 3. every closed trade references a real instrument and coherent prices
  const instIds = new Set((await db.instrument.findMany({ select: { id: true } })).map((i) => i.id));
  const badTrades = trades.filter((t) => !instIds.has(t.instrumentId) || !(t.qty > 0));
  checks.push({
    name: "trades_reference_valid_instruments", ok: badTrades.length === 0,
    detail: badTrades.length ? `${badTrades.length} trade row(s) invalid` : `${trades.length} trade rows valid`,
    severity: badTrades.length ? "ERROR" : "INFO",
  });

  // 4. orders parked in uncertain states need owner attention
  const uncertain = orders.filter((o) => o.status === "RECONCILIATION_REQUIRED" || o.status === "CANCEL_PENDING");
  checks.push({
    name: "no_uncertain_orders", ok: uncertain.length === 0,
    detail: uncertain.length ? `${uncertain.length} order(s) in RECONCILIATION_REQUIRED/CANCEL_PENDING` : "no orders awaiting reconciliation",
    severity: uncertain.length ? "WARN" : "INFO",
  });

  const ok = checks.every((c) => c.severity !== "ERROR");
  return { ok, checkedAt, checks, mismatches };
}
