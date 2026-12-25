/**
 * BOSS FINANCIAL EVENT LEDGER — immutable, idempotent financial event log.
 *
 * The authoritative financial records remain the existing ledgers:
 *   - CapitalLedgerEntry (per capital account, sequential, with balances-after)
 *   - PaperOrder / PaperTrade (fills, charges, closed trades)
 * This module derives a single normalized, append-only FinancialEvent history
 * from those records. Every event has a unique deterministic idemKey, so a
 * repeated sync never duplicates an event (database unique constraint + catch).
 *
 * No function in this module updates or deletes a FinancialEvent.
 *
 * Replay rules (documented formulas, used by replayFinancialLedger):
 *   capitalAllocated = Σ CAPITAL_ALLOCATION + Σ CAPITAL_INCREASE − Σ CAPITAL_DECREASE
 *   realizedGross    = Σ REALIZED_PNL
 *   charges          = Σ TRADING_CHARGES
 *   netRealized      = realizedGross − charges
 *   available        = capitalAllocated + realizedGross − charges − invested − reserved
 * TRADE_CLOSED events carry the per-trade net P&L for the trade ledger; they are
 * excluded from cash replay because REALIZED_PNL / TRADING_CHARGES (from the
 * capital ledger) are the cash movements. Encumbrance events (reserve/release)
 * change `reserved`, not cash, and are also excluded from cash replay.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { dec, toNum } from "@/lib/capital";
import { getActiveAccount } from "@/lib/paper-accounts";

export type FinancialEnv = "PAPER" | "LIVE" | "HISTORICAL" | "SIMULATED";

export const CAPITAL_ENTRY_EVENT: Record<string, string> = {
  ALLOCATION: "CAPITAL_ALLOCATION",
  INCREASE: "CAPITAL_INCREASE",
  DECREASE: "CAPITAL_DECREASE",
  RESERVE: "CAPITAL_RESERVED",
  RELEASE: "CAPITAL_RELEASED",
  FILL: "ORDER_FILL",
  CHARGE: "TRADING_CHARGES",
  REALIZE: "REALIZED_PNL",
  REJECTION: "CAPITAL_REJECTED",
  LOCK: "CAPITAL_LOCK",
  UNLOCK: "CAPITAL_UNLOCK",
  RECONCILE: "POSITION_RECONCILIATION",
  APPROVAL: "CAPITAL_APPROVAL",
  BROKER_VERIFY: "CAPITAL_BROKER_VERIFY",
  LIVE_ENABLE: "CAPITAL_LIVE_ENABLE",
  LIVE_DISABLE: "CAPITAL_LIVE_DISABLE",
};

export const REPLAY_FORMULA =
  "allocated = ΣCAPITAL_ALLOCATION + ΣCAPITAL_INCREASE − ΣCAPITAL_DECREASE; realizedGross = ΣREALIZED_PNL; charges = ΣTRADING_CHARGES; netRealized = realizedGross − charges; available = allocated + realizedGross − charges − invested − reserved";

function safeJson(s: string | null | undefined): any {
  try { return JSON.parse(s || "{}"); } catch { return {}; }
}

/** Append one event idempotently by idemKey. Never updates an existing row. */
export async function appendFinancialEvent(input: {
  idemKey: string;
  env?: FinancialEnv;
  eventType: string;
  amount?: number;
  symbol?: string | null;
  instrumentId?: string | null;
  accountId?: string | null;
  orderId?: string | null;
  tradeId?: string | null;
  strategy?: string | null;
  agent?: string | null;
  actor?: string;
  refType?: string | null;
  refId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown>;
  occurredAt?: Date;
}): Promise<{ event: any; duplicate: boolean }> {
  try {
    const event = await db.financialEvent.create({
      data: {
        idemKey: input.idemKey.slice(0, 200),
        env: input.env ?? "PAPER",
        eventType: input.eventType,
        amount: Number.isFinite(Number(input.amount)) ? Math.round(Number(input.amount ?? 0) * 10000) / 10000 : 0,
        symbol: input.symbol ?? null,
        instrumentId: input.instrumentId ?? null,
        accountId: input.accountId ?? null,
        orderId: input.orderId ?? null,
        tradeId: input.tradeId ?? null,
        strategy: input.strategy ?? null,
        agent: input.agent ?? null,
        actor: input.actor ?? "SYSTEM",
        refType: input.refType ?? null,
        refId: input.refId ?? null,
        reason: input.reason?.slice(0, 500) ?? null,
        metadataJson: JSON.stringify(input.metadata ?? {}).slice(0, 8000),
        occurredAt: input.occurredAt ?? new Date(),
      },
    });
    return { event, duplicate: false };
  } catch (e: any) {
    if (e?.code === "P2002") {
      const existing = await db.financialEvent.findUnique({ where: { idemKey: input.idemKey.slice(0, 200) } });
      return { event: existing, duplicate: true };
    }
    throw e;
  }
}

/**
 * Derive FinancialEvent rows from the authoritative records. Idempotent:
 * running it twice creates no duplicates. Returns counts.
 */
export async function syncFinancialEvents(opts: { limit?: number } = {}) {
  const limit = Math.max(1, Math.min(opts.limit ?? 5000, 20000));
  let created = 0, duplicates = 0, scanned = 0;

  // ── 1. Capital ledger entries ──
  const accounts = await db.capitalAccount.findMany({ select: { id: true, scope: true, paperAccountId: true } });
  const accMap = new Map(accounts.map((a) => [a.id, a]));
  const entries = await db.capitalLedgerEntry.findMany({ orderBy: [{ createdAt: "asc" }, { seq: "asc" }], take: limit });
  for (const e of entries) {
    scanned++;
    const acc = accMap.get(e.capitalAccountId);
    const eventType = CAPITAL_ENTRY_EVENT[e.type] ?? `CAPITAL_${e.type}`;
    let symbol: string | null = null;
    let orderId: string | null = null;
    if (e.refType === "PaperOrder" && e.refId) {
      orderId = e.refId;
      const o = await db.paperOrder.findUnique({ where: { id: e.refId }, select: { instrumentId: true, side: true, qty: true, orderType: true, product: true } });
      if (o) {
        const inst = await db.instrument.findUnique({ where: { id: o.instrumentId }, select: { symbol: true } });
        symbol = inst?.symbol ?? null;
      }
    }
    const res = await appendFinancialEvent({
      idemKey: `cap:${e.id}`,
      env: (acc?.scope === "LIVE" ? "LIVE" : "PAPER") as FinancialEnv,
      eventType,
      amount: toNum(dec(e.amount)),
      symbol,
      accountId: e.capitalAccountId,
      orderId,
      actor: e.actor,
      refType: e.refType,
      refId: e.refId,
      reason: e.reason,
      metadata: {
        seq: e.seq, capitalEntryType: e.type,
        assignedAfter: e.assignedAfter, reservedAfter: e.reservedAfter, investedAfter: e.investedAfter,
        chargesAfter: e.chargesAfter, realizedAfter: e.realizedAfter, availableAfter: e.availableAfter,
        ...safeJson(e.metadataJson),
      },
      occurredAt: e.createdAt,
    });
    if (res.duplicate) duplicates++; else created++;
  }

  // ── 2. Paper order lifecycle (submitted / rejected / cancelled / failed) ──
  const orders = await db.paperOrder.findMany({
    orderBy: { placedAt: "asc" }, take: limit,
    include: { instrument: { select: { symbol: true } } },
  });
  for (const o of orders) {
    const rec = o.recommendationId
      ? await db.recommendation.findUnique({ where: { id: o.recommendationId }, select: { strategy: true } })
      : null;
    const common = {
      env: "PAPER" as FinancialEnv, symbol: o.instrument.symbol, instrumentId: o.instrumentId,
      accountId: o.accountId, orderId: o.id, strategy: rec?.strategy ?? null,
      actor: o.requestedBy === "CEO" ? "AGENT:CEO" : o.requestedBy,
      refType: "PaperOrder", refId: o.id,
      metadata: { side: o.side, qty: o.qty, filledQty: o.filledQty, orderType: o.orderType, product: o.product, validity: o.validity, source: o.source, status: o.status },
    };
    scanned++;
    const sub = await appendFinancialEvent({
      ...common, idemKey: `order-submitted:${o.id}`, eventType: "ORDER_SUBMITTED", amount: 0,
      reason: `${o.orderType} ${o.side} ${o.qty} order placed`,
      metadata: { ...common.metadata, refPrice: o.refPrice, refPriceSource: o.refPriceSource, stopLoss: o.stopLossPrice, target: o.targetPrice },
      occurredAt: o.placedAt,
    });
    if (sub.duplicate) duplicates++; else created++;

    const terminal = ["REJECTED", "CANCELLED", "FAILED"].includes(o.status)
      ? { REJECTED: ["ORDER_REJECTED", "order-rejected"], CANCELLED: ["ORDER_CANCELLED", "order-cancelled"], FAILED: ["ORDER_FAILED", "order-failed"] }[o.status]!
      : null;
    if (terminal) {
      scanned++;
      const t = await appendFinancialEvent({
        ...common, idemKey: `${terminal[1]}:${o.id}`, eventType: terminal[0], amount: 0,
        reason: `order ${o.status}${o.notes ? `: ${o.notes}` : ""}`,
        metadata: { ...common.metadata, fillPrice: o.fillPrice, slippageRs: o.slippageRs },
        occurredAt: o.filledAt ?? o.placedAt,
      });
      if (t.duplicate) duplicates++; else created++;
    }
  }

  // ── 3. Closed trades ──
  const trades = await db.paperTrade.findMany({ orderBy: { exitAt: "asc" }, take: limit });
  for (const t of trades) {
    scanned++;
    const inst = await db.instrument.findUnique({ where: { id: t.instrumentId }, select: { symbol: true, exchange: true, segment: true, sector: true } });
    const entryOrder = t.orderId ? await db.paperOrder.findUnique({ where: { id: t.orderId }, select: { recommendationId: true, chargesJson: true } }) : null;
    const recId = t.recommendationId ?? entryOrder?.recommendationId ?? null;
    const rec = recId ? await db.recommendation.findUnique({ where: { id: recId }, select: { strategy: true } }) : null;
    const res = await appendFinancialEvent({
      idemKey: `trade:${t.id}`,
      env: "PAPER",
      eventType: "TRADE_CLOSED",
      amount: t.pnl,
      symbol: inst?.symbol ?? null,
      instrumentId: t.instrumentId,
      accountId: t.accountId,
      orderId: t.orderId,
      tradeId: t.id,
      strategy: t.strategy ?? rec?.strategy ?? null,
      agent: null,
      actor: "SYSTEM",
      refType: "PaperTrade",
      refId: t.id,
      reason: `${t.side} ${t.qty} × ${inst?.symbol ?? "?"} closed (${t.exitReason})`,
      metadata: {
        side: t.side, qty: t.qty, entryPrice: t.entryPrice, exitPrice: t.exitPrice,
        netPnl: t.pnl, exitCharges: t.charges, grossPnl: Math.round((t.pnl + t.charges) * 100) / 100,
        entryCharges: entryOrder?.chargesJson ? safeJson(entryOrder.chargesJson).total ?? null : null,
        slippageRs: t.slippageRs, partialNo: t.partialNo, recommendationId: recId,
        exchange: inst?.exchange ?? null, sector: inst?.sector ?? null, segment: inst?.segment ?? null,
        entryAt: t.entryAt.toISOString(), exitAt: t.exitAt.toISOString(),
      },
      occurredAt: t.exitAt,
    });
    if (res.duplicate) duplicates++; else created++;
  }

  return { ok: true, scanned, created, duplicates, at: new Date().toISOString() };
}

/** Replay the event log. Cash totals use only ledger-derived money events. */
export async function replayFinancialLedger(env: FinancialEnv = "PAPER", opts: { capitalAccountId?: string } = {}) {
  const where: any = { env };
  if (opts.capitalAccountId) where.accountId = opts.capitalAccountId;
  const events = await db.financialEvent.findMany({ where, orderBy: { occurredAt: "asc" } });
  let allocated = 0, increased = 0, decreased = 0, realizedGross = 0, charges = 0, fillsValue = 0;
  let closedTradePnl = 0, closedTrades = 0;
  const byType: Record<string, { count: number; amount: number }> = {};
  for (const e of events) {
    const b = byType[e.eventType] ?? { count: 0, amount: 0 };
    b.count++; b.amount = Math.round((b.amount + e.amount) * 10000) / 10000;
    byType[e.eventType] = b;
    switch (e.eventType) {
      case "CAPITAL_ALLOCATION": allocated += e.amount; break;
      case "CAPITAL_INCREASE": increased += e.amount; break;
      case "CAPITAL_DECREASE": decreased += e.amount; break;
      case "REALIZED_PNL": realizedGross += e.amount; break;
      case "TRADING_CHARGES": charges += e.amount; break;
      case "ORDER_FILL": fillsValue += e.amount; break;
      case "TRADE_CLOSED": closedTrades++; closedTradePnl += e.amount; break;
      default: break;
    }
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  const capitalNet = r(allocated + increased + decreased); // DECREASE/RELEASE amounts are stored signed by the capital ledger
  return {
    env,
    capitalAccountId: opts.capitalAccountId ?? null,
    eventCount: events.length,
    firstEventAt: events[0]?.occurredAt?.toISOString() ?? null,
    lastEventAt: events[events.length - 1]?.occurredAt?.toISOString() ?? null,
    capitalAllocated: capitalNet,
    capitalAllocationReplay: { allocated: r(allocated), increased: r(increased), decreased: r(decreased), net: capitalNet },
    realizedGross: r(realizedGross),
    charges: r(charges),
    netRealized: r(realizedGross - charges),
    fillsValue: r(fillsValue),
    closedTrades,
    closedTradeNetPnl: r(closedTradePnl),
    byType,
    formula: REPLAY_FORMULA,
  };
}

/**
 * Reconcile the authoritative records, the event log and the replayed balances.
 * Reports mismatches; never rewrites financial history.
 */
export async function reconcileFinancialLedger() {
  const checkedAt = new Date().toISOString();
  const sync = await syncFinancialEvents();
  const checks: Array<{ name: string; ok: boolean; detail: string }> = [];
  const mismatches: Array<{ accountId: string; kind: string; detail: string }> = [];

  const pa = await getActiveAccount();
  const { computeState } = await import("@/lib/capital");
  const capitalAccounts = await db.capitalAccount.findMany({ where: { scope: "PAPER" } });
  const paperAccounts: Array<{ capitalAccount: (typeof capitalAccounts)[number]; paperAccountName: string; isDefault: boolean; paperAccountId: string | null }> = [];
  for (const acc of capitalAccounts) {
    const row = acc.paperAccountId ? await db.paperAccount.findUnique({ where: { id: acc.paperAccountId } }) : null;
    paperAccounts.push({ capitalAccount: acc, paperAccountName: row?.name ?? acc.id, isDefault: !!row?.isDefault, paperAccountId: acc.paperAccountId });
  }

  for (const info of paperAccounts) {
    const acc = info.capitalAccount;
    const state = await computeState(db, acc);
    const replay = await replayFinancialLedger("PAPER", { capitalAccountId: acc.id });
    const tol = 0.02;
    const add = (name: string, ok: boolean, detail: string) => {
      checks.push({ name: `${info.paperAccountName}:${name}`, ok, detail });
      if (!ok) mismatches.push({ accountId: acc.id, kind: name, detail });
    };
    add("ASSIGNED_MATCHES_REPLAY", Math.abs(toNum(state.assigned) - replay.capitalAllocationReplay.net) <= tol,
      `state assigned ₹${toNum(state.assigned).toFixed(2)} vs replayed ₹${replay.capitalAllocationReplay.net.toFixed(2)}`);
    add("REALIZED_MATCHES_REPLAY", Math.abs(toNum(state.realized) - replay.realizedGross) <= tol,
      `state realized(gross) ₹${toNum(state.realized).toFixed(2)} vs replayed ₹${replay.realizedGross.toFixed(2)}`);
    add("CHARGES_MATCH_REPLAY", Math.abs(toNum(state.charges) - replay.charges) <= tol,
      `state charges ₹${toNum(state.charges).toFixed(2)} vs replayed ₹${replay.charges.toFixed(2)}`);
    const replayedAvailable = replay.capitalAllocationReplay.net + replay.realizedGross - replay.charges - toNum(state.invested) - toNum(state.reserved);
    add("AVAILABLE_MATCHES_REPLAY", Math.abs(toNum(state.available) - replayedAvailable) <= tol,
      `state available ₹${toNum(state.available).toFixed(2)} vs replayed ₹${replayedAvailable.toFixed(2)}`);

    // trade records vs ledger realized (gross): PaperTrade.pnl = gross − exit charges
    const scopeWhere = info.isDefault ? { OR: [{ accountId: info.paperAccountId }, { accountId: null }] } : { accountId: info.paperAccountId };
    const tradeAgg = await db.paperTrade.aggregate({ _sum: { pnl: true, charges: true }, _count: true, where: scopeWhere as any });
    const tradeGross = (tradeAgg._sum.pnl ?? 0) + (tradeAgg._sum.charges ?? 0);
    add("TRADES_GROSS_MATCHES_LEDGER_REALIZED", Math.abs(tradeGross - replay.realizedGross) <= 0.05,
      `Σ(trade pnl + exit charges) ₹${tradeGross.toFixed(2)} vs ledger REALIZED ₹${replay.realizedGross.toFixed(2)} (${tradeAgg._count} trades)`);
    add("TRADES_CHARGES_COVERED_BY_LEDGER", (tradeAgg._sum.charges ?? 0) <= replay.charges + 0.05,
      `Σ exit charges ₹${(tradeAgg._sum.charges ?? 0).toFixed(2)} ≤ ledger charges ₹${replay.charges.toFixed(2)} (ledger also carries entry charges)`);
  }

  // position reconciliation (orders ↔ fills ↔ positions ↔ trades)
  const { reconcilePaperLedger } = await import("@/lib/paper-orders");
  const pos = await reconcilePaperLedger();
  checks.push({ name: "PAPER_LEDGER_POSITIONS", ok: pos.ok, detail: `${pos.checks.length} check(s), ${pos.mismatches.length} mismatch(es)` });
  for (const m of pos.mismatches) mismatches.push({ accountId: m.accountId ?? "DEFAULT", kind: m.kind, detail: `expected ${m.expected} actual ${m.actual}` });

  const ok = mismatches.length === 0;
  const reconcileEvent = await appendFinancialEvent({
    idemKey: `reconcile:${randomUUID()}`,
    env: "PAPER",
    eventType: "POSITION_RECONCILIATION",
    amount: 0,
    actor: "SYSTEM",
    reason: `Financial reconciliation ${ok ? "passed" : `found ${mismatches.length} mismatch(es)`}`,
    metadata: { checks: checks.map((c) => ({ name: c.name, ok: c.ok })), mismatchCount: mismatches.length },
  });
  await audit("SYSTEM", "FINANCIAL_LEDGER_RECONCILED", "FinancialEvent", reconcileEvent.event?.id ?? null,
    `Financial reconciliation ${ok ? "passed" : `found ${mismatches.length} mismatch(es)`} (${checks.length} checks)`, { mismatches });
  return { ok, checkedAt, checks, mismatches, sync, reconciliationEventId: reconcileEvent.event?.id ?? null };
}

export async function listFinancialEvents(filters: {
  env?: string; eventType?: string; symbol?: string; orderId?: string; tradeId?: string;
  from?: string; to?: string; limit?: number;
} = {}) {
  const where: any = {};
  if (filters.env) where.env = filters.env;
  if (filters.eventType) where.eventType = filters.eventType;
  if (filters.symbol) where.symbol = filters.symbol.toUpperCase();
  if (filters.orderId) where.orderId = filters.orderId;
  if (filters.tradeId) where.tradeId = filters.tradeId;
  if (filters.from || filters.to) {
    where.occurredAt = {};
    if (filters.from) where.occurredAt.gte = new Date(filters.from);
    if (filters.to) where.occurredAt.lte = new Date(filters.to);
  }
  const limit = Math.max(1, Math.min(Number(filters.limit ?? 100), 500));
  const rows = await db.financialEvent.findMany({ where, orderBy: [{ occurredAt: "desc" }, { recordedAt: "desc" }], take: limit });
  return {
    events: rows.map((e) => ({
      id: e.id, idemKey: e.idemKey, env: e.env, eventType: e.eventType, amount: e.amount,
      symbol: e.symbol, accountId: e.accountId, orderId: e.orderId, tradeId: e.tradeId,
      strategy: e.strategy, agent: e.agent, actor: e.actor, refType: e.refType, refId: e.refId,
      reason: e.reason, metadata: safeJson(e.metadataJson),
      occurredAt: e.occurredAt.toISOString(), recordedAt: e.recordedAt.toISOString(),
    })),
    count: rows.length,
    immutable: true,
    note: "Append-only financial event log. Events are created idempotently by idemKey and are never updated or deleted by the application.",
  };
}
