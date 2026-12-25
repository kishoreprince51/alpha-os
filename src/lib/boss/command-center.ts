/**
 * BOSS COMMAND CENTER — owner financial intelligence service.
 *
 * Every number comes from authoritative records:
 *   CapitalAccount / CapitalLedgerEntry (balances, realized, charges)
 *   PaperPosition / PaperOrder / PaperTrade (live paper book)
 *   BossPortfolioSnapshot / PortfolioSnapshot (historical equity curve)
 *   Recommendation / DecisionLedger / TradePlan / TradeEvent / OwnerApproval (decision trail)
 *   AgentPrediction (research accuracy / calibration)
 *   BacktestRun (historical research, kept separate from the portfolio)
 *
 * Environments are never combined into one total: PAPER, HISTORICAL, SIMULATED
 * and LIVE_AUTHORIZED are reported as separate blocks.
 */
import "server-only";
import { db } from "@/lib/db";
import { getActiveAccount, scopeWhere, type AccountScope } from "@/lib/paper-accounts";
import { computeAccountState } from "@/lib/risklib";
import { ensurePaperCapitalAccount, ensureLiveCapitalAccount, computeState, dec, toNum } from "@/lib/capital";
import { getLastLabeledPrice } from "@/lib/prices";
import { appendFinancialEvent } from "@/lib/boss/financial-ledger";
import { ORG_NODES } from "@/lib/org/hierarchy";

const IST_OFFSET = 5.5 * 3600 * 1000;
const PRICE_SOURCES = ["MOCK", "KITE", "ANGEL", "UPSTOX", "TEJHQ"];

function round2(n: number) { return Math.round(n * 100) / 100; }
function safeJson(s: string | null | undefined, fb: any = null): any {
  try { return JSON.parse(s || ""); } catch { return fb; }
}
function istParts(d = new Date()) {
  const ist = new Date(d.getTime() + IST_OFFSET);
  return { y: ist.getUTCFullYear(), m: ist.getUTCMonth(), d: ist.getUTCDate(), dow: ist.getUTCDay(), h: ist.getUTCHours(), min: ist.getUTCMinutes() };
}
export function istDayKey(d = new Date()) {
  const p = istParts(d);
  return `${p.y}-${String(p.m + 1).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}
export function istStartOfDay(d = new Date()) { const p = istParts(d); return new Date(Date.UTC(p.y, p.m, p.d) - IST_OFFSET); }
export function istStartOfWeek(d = new Date()) { const p = istParts(d); return new Date(Date.UTC(p.y, p.m, p.d - ((p.dow + 6) % 7)) - IST_OFFSET); }
export function istStartOfMonth(d = new Date()) { const p = istParts(d); return new Date(Date.UTC(p.y, p.m, 1) - IST_OFFSET); }
export function istStartOfYear(d = new Date()) { const p = istParts(d); return new Date(Date.UTC(p.y, 0, 1) - IST_OFFSET); }
export function istHourBucket(d = new Date()) { return String(istParts(d).h).padStart(2, "0"); }
export function istMinutes(d = new Date()) { const p = istParts(d); return p.h * 60 + p.min; }

const CHARGE_KEYS = ["brokerage", "stt", "exchange_txn", "sebi_fees", "ipft", "gst", "stamp_duty"] as const;
type ChargeBucket = Record<string, number>;
function emptyChargeBucket(): ChargeBucket {
  return { brokerage: 0, stt: 0, exchange_txn: 0, sebi_fees: 0, ipft: 0, gst: 0, stamp_duty: 0, total: 0 };
}
function addCharges(bucket: ChargeBucket, raw: any) {
  if (!raw || typeof raw !== "object") return;
  for (const k of CHARGE_KEYS) bucket[k] = round2(bucket[k] + (Number.isFinite(Number(raw[k])) ? Number(raw[k]) : 0));
  const total = Number.isFinite(Number(raw.total)) ? Number(raw.total) : CHARGE_KEYS.reduce((s, k) => s + (Number(raw[k]) || 0), 0);
  bucket.total = round2(bucket.total + total);
}

function drawdown(values: number[]): { maxDrawdownAbs: number; maxDrawdownPct: number | null; peak: number | null; trough: number | null } {
  if (values.length < 2) return { maxDrawdownAbs: 0, maxDrawdownPct: null, peak: null, trough: null };
  let peak = values[0], maxAbs = 0, maxPct = 0, pPeak: number | null = null, pTrough: number | null = null;
  for (const v of values) {
    if (v > peak) peak = v;
    const abs = peak - v;
    const pct = peak > 0 ? (abs / peak) * 100 : 0;
    if (abs > maxAbs) { maxAbs = abs; pPeak = peak; pTrough = v; }
    if (pct > maxPct) maxPct = pct;
  }
  return { maxDrawdownAbs: round2(maxAbs), maxDrawdownPct: round2(maxPct), peak: pPeak, trough: pTrough };
}

function stdDev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

/* ─────────────────────────── equity curve ─────────────────────────── */

export async function loadEquityCurve(limit = 1000) {
  const boss = await db.bossPortfolioSnapshot.findMany({ where: { env: "PAPER" }, orderBy: { ts: "asc" }, take: limit });
  if (boss.length) {
    return {
      source: "BossPortfolioSnapshot",
      points: boss.map((s) => ({
        ts: s.ts.toISOString(), dayLabel: s.dayLabel, portfolioValue: s.portfolioValue, cash: s.cash,
        invested: s.invested, unrealizedPnl: s.unrealizedPnl, realizedGross: s.realizedGross === undefined ? null : (s as any).realizedGross,
        charges: s.charges === undefined ? null : (s as any).charges, dayPnl: null as number | null,
      })),
    };
  }
  const legacy = await db.portfolioSnapshot.findMany({ orderBy: { ts: "asc" }, take: limit });
  return {
    source: "PortfolioSnapshot",
    points: legacy.map((s) => ({
      ts: s.ts.toISOString(), dayLabel: s.dayLabel, portfolioValue: s.totalValue, cash: s.cash,
      invested: s.marketValue, unrealizedPnl: s.unrealizedPnl, realizedGross: s.realizedToDate,
      charges: null as number | null, dayPnl: s.dayPnl,
    })),
  };
}

/* ─────────────────────────── portfolio overview (PAPER) ─────────────────────────── */

async function periodPnl(scopeW: any, positions: Array<{ instrumentId: string; last: number; qty: number }>, start: Date) {
  const realized = await db.paperTrade.aggregate({ _sum: { pnl: true }, where: { exitAt: { gte: start }, ...scopeW } });
  let mark = 0;
  for (const p of positions) {
    const bar = await db.priceBar.findFirst({
      where: { instrumentId: p.instrumentId, timeframe: "1d", ts: { lte: start }, source: { in: PRICE_SOURCES } },
      orderBy: { ts: "desc" },
    });
    if (bar) mark += (p.last - bar.close) * p.qty;
  }
  return round2((realized._sum.pnl ?? 0) + mark);
}

export async function getPortfolioOverview() {
  const pa = await getActiveAccount();
  const scope: AccountScope = { accountId: pa.id, isDefault: pa.isDefault };
  const sw = scopeWhere(scope);
  const capAcc = await ensurePaperCapitalAccount(pa);
  const state = await computeState(db, capAcc);
  const acct = await computeAccountState(scope);

  const [posRows, orders, trades, realizeEntries, curve] = await Promise.all([
    db.paperPosition.findMany({ where: sw, include: { instrument: true }, orderBy: { openedAt: "desc" } }),
    db.paperOrder.findMany({ where: sw, orderBy: { placedAt: "desc" } }),
    db.paperTrade.findMany({ where: sw, orderBy: { exitAt: "asc" } }),
    db.capitalLedgerEntry.findMany({ where: { capitalAccountId: capAcc.id, type: "REALIZE" }, select: { amount: true } }),
    loadEquityCurve(),
  ]);

  // positions (marked with the same labeled prices the capital engine uses)
  const positionRows: any[] = [];
  let unrealizedProfit = 0, unrealizedLoss = 0;
  const markInputs: Array<{ instrumentId: string; last: number; qty: number }> = [];
  for (const p of posRows) {
    if (!p.netQty) continue;
    const lp = await getLastLabeledPrice(p.instrumentId);
    const last = lp?.price ?? p.avgPrice;
    const qtyAbs = Math.abs(p.netQty);
    const unrealized = round2((last - p.avgPrice) * p.netQty);
    if (unrealized >= 0) unrealizedProfit += unrealized; else unrealizedLoss += unrealized;
    markInputs.push({ instrumentId: p.instrumentId, last, qty: p.netQty });
    positionRows.push({
      positionId: p.id, instrumentId: p.instrumentId, symbol: p.instrument.symbol, name: p.instrument.name,
      exchange: p.instrument.exchange, segment: p.instrument.segment, sector: p.instrument.sector,
      lotSize: p.instrument.lotSize, qty: p.netQty, direction: p.netQty > 0 ? "LONG" : "SHORT",
      avgPrice: p.avgPrice, lastPrice: last, priceSource: lp?.source ?? null, priceLabel: lp?.label ?? "UNAVAILABLE",
      priceStale: lp?.stale ?? true, priceTs: lp?.ts ? new Date(lp.ts).toISOString() : null,
      positionValue: round2(p.avgPrice * qtyAbs), marketValue: round2(last * qtyAbs),
      unrealizedPnl: unrealized, unrealizedPct: p.avgPrice > 0 ? round2(((last - p.avgPrice) / p.avgPrice) * 100 * (p.netQty > 0 ? 1 : -1)) : null,
      stopLoss: p.stopLoss, stopLossKind: p.stopLossKind, realizedPnl: round2(p.realizedPnl), openedAt: p.openedAt.toISOString(),
    });
  }
  const positionsMarketValue = round2(positionRows.reduce((s, p) => s + p.marketValue, 0));

  const allocated = toNum(state.assigned);
  const available = toNum(state.available);
  const reserved = toNum(state.reserved);
  const invested = toNum(state.invested);
  const realizedGross = toNum(state.realized);
  const charges = toNum(state.charges);
  const unrealizedPnl = toNum(state.unrealizedPnl);
  const marketValue = round2(invested + unrealizedPnl);
  const portfolioValue = round2(available + reserved + invested + unrealizedPnl);
  const realizedProfit = round2(realizeEntries.filter((e) => toNum(dec(e.amount)) > 0).reduce((s, e) => s + toNum(dec(e.amount)), 0));
  const realizedLoss = round2(realizeEntries.filter((e) => toNum(dec(e.amount)) < 0).reduce((s, e) => s + toNum(dec(e.amount)), 0));
  const netRealized = round2(realizedGross - charges);
  const netPnl = round2(netRealized + unrealizedPnl);

  // charges breakdown from order charge snapshots (brokerage, STT, exchange, GST, stamp duty)
  const chargesBreakdown = emptyChargeBucket();
  let slOrders = 0;
  for (const o of orders) {
    if (o.slippageRs) slOrders += o.slippageRs;
    if (o.chargesJson) addCharges(chargesBreakdown, safeJson(o.chargesJson, null));
  }
  slOrders = round2(slOrders);

  // period P&L
  const now = new Date();
  const monthPnl = await periodPnl(sw, markInputs, istStartOfMonth(now));
  const yearPnl = await periodPnl(sw, markInputs, istStartOfYear(now));

  // drawdowns
  const curveValues = curve.points.map((p) => p.portfolioValue);
  const dd = drawdown(curveValues);
  let cum = 0; const realizedCurve = [0];
  for (const t of trades) { cum += t.pnl; realizedCurve.push(cum); }
  const realizedDd = drawdown(realizedCurve);

  const pendingStatuses = ["PENDING_APPROVAL", "PENDING_FILL", "OPEN", "PARTIAL", "CANCEL_PENDING"];
  const pendingOrders = orders.filter((o) => pendingStatuses.includes(o.status)).length;
  const openOrders = orders.filter((o) => ["OPEN", "PARTIAL", "PENDING_FILL"].includes(o.status)).length;
  const strategySet = new Set<string>();
  for (const t of trades) if (t.strategy) strategySet.add(t.strategy);
  for (const p of posRows) {
    const plan = p.riskPlanJson ? safeJson(p.riskPlanJson, null) : null;
    const s = plan?.trade_plan?.strategy ?? plan?.strategy;
    if (s) strategySet.add(String(s));
  }
  for (const o of orders) {
    if (pendingStatuses.includes(o.status) && o.recommendationId) {
      const rec = await db.recommendation.findUnique({ where: { id: o.recommendationId }, select: { strategy: true } });
      if (rec?.strategy) strategySet.add(rec.strategy);
    }
  }

  return {
    environment: "PAPER",
    dataLabel: "SIMULATED — paper trading only, no real money",
    account: { id: pa.id, name: pa.name, isDefault: pa.isDefault, currency: "INR" },
    currency: "INR",
    capital: {
      initialAllocatedCapital: round2(pa.initialCapital),
      allocatedCapital: round2(allocated),
      availableCash: round2(available),
      reservedCapital: round2(reserved),
      investedCapital: round2(invested),
      usedMargin: 0, // no F&O paper margin engine for positions
      releasedCapital: round2(0),
      capitalUtilizationPct: state.utilizationPct,
      grossExposure: round2(toNum(state.grossExposure)),
      committedCapital: round2(toNum(state.committed)),
      exposureUnverifiable: state.exposureUnverifiable,
      unverifiedSymbols: state.unverifiedSymbols,
      emergencyLocked: state.emergencyLocked,
    },
    totals: {
      portfolioValue,
      positionsMarketValue,
      investedCapital: round2(invested),
      currentAvailableCash: round2(available),
      reservedCapital: round2(reserved),
      realizedGross: round2(realizedGross),
      realizedProfit,
      realizedLoss,
      realizedNet: netRealized,
      unrealizedPnl: round2(unrealizedPnl),
      unrealizedProfit: round2(unrealizedProfit),
      unrealizedLoss: round2(unrealizedLoss),
      netPnl,
      netReturnPct: allocated > 0 ? round2((netPnl / allocated) * 100) : null,
      overallReturnPct: allocated > 0 ? round2((netPnl / allocated) * 100) : null,
      todayPnl: round2(acct.todayPnl),
      weekPnl: round2(acct.weekPnl),
      monthPnl,
      yearPnl,
      todayReturnPct: allocated > 0 ? round2((acct.todayPnl / allocated) * 100) : null,
      weekReturnPct: allocated > 0 ? round2((acct.weekPnl / allocated) * 100) : null,
      monthReturnPct: allocated > 0 ? round2((monthPnl / allocated) * 100) : null,
      yearReturnPct: allocated > 0 ? round2((yearPnl / allocated) * 100) : null,
      totalCharges: round2(charges),
      maxDrawdownPct: dd.maxDrawdownPct,
      maxDrawdownAbs: dd.maxDrawdownAbs,
      maxDrawdownSource: curve.points.length >= 2 ? curve.source : "INSUFFICIENT_SNAPSHOTS",
      realizedMaxDrawdownPct: realizedDd.maxDrawdownPct,
      realizedMaxDrawdownAbs: realizedDd.maxDrawdownAbs,
      recoveryFactor: dd.maxDrawdownAbs > 0 ? round2(netPnl / dd.maxDrawdownAbs) : null,
    },
    costs: {
      chargesLedger: round2(charges),
      chargesFromOrderSnapshots: chargesBreakdown.total,
      chargesUnattributed: round2(charges - chargesBreakdown.total),
      brokerage: chargesBreakdown.brokerage,
      stt: chargesBreakdown.stt,
      exchangeCharges: chargesBreakdown.exchange_txn,
      sebiFees: chargesBreakdown.sebi_fees,
      ipft: chargesBreakdown.ipft,
      gst: chargesBreakdown.gst,
      stampDuty: chargesBreakdown.stamp_duty,
      slippageOrdersTotal: slOrders,
      note: "Charges are the sum of capital-ledger CHARGE entries (entry and exit fills, from the deterministic engine charge schedule). The split by head sums each order's stored charge snapshot (chargesJson) and may differ from the ledger by rounding or orders without a snapshot.",
    },
    counts: {
      openPositions: positionRows.length,
      closedPositions: trades.length,
      closedTrades: trades.length,
      pendingOrders,
      openOrders,
      totalOrders: orders.length,
      activeStrategies: strategySet.size,
    },
    activeStrategies: [...strategySet].sort(),
    positions: positionRows,
    equityCurveSource: curve.source,
    formulas: {
      availableCash: "Assigned + Realized(gross) − Charges − Reserved − Invested",
      portfolioValue: "Available cash + Reserved capital + Invested capital + Unrealized P&L",
      netPnl: "Realized(gross) − Charges + Unrealized",
      returnPct: "Net P&L ÷ Allocated capital × 100",
      todayPnl: "Today's realized P&L + mark-to-market move of open positions versus the previous daily close",
      weekPnl: "Week-to-date realized P&L + mark-to-market move versus the week-start close",
      monthPnl: "Month-to-date realized P&L + mark-to-market move versus the month-start close",
      yearPnl: "Year-to-date realized P&L + mark-to-market move versus the year-start close",
      maxDrawdown: "Largest peak-to-trough fall of portfolio value across stored portfolio snapshots",
    },
  };
}

/* ─────────────────────────── environment separation ─────────────────────────── */

export async function getEnvironmentBlocks() {
  const pa = await getActiveAccount();
  const paperOverview = await getPortfolioOverview();
  const liveAcc = await ensureLiveCapitalAccount();
  const liveState = await computeState(db, liveAcc);
  const [backtests, btLatest, signals] = await Promise.all([
    db.backtestRun.count(),
    db.backtestRun.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true, strategy: true, symbol: true, verdict: true, dataSource: true } }),
    db.scanSignal.count(),
  ]);
  return {
    notice: "Environments are shown separately and are never added into one combined financial total.",
    environments: [
      {
        env: "PAPER", label: "Paper trading", active: true, dataLabel: "SIMULATED — virtual capital only",
        currency: "INR", accountName: pa.name,
        totals: {
          allocatedCapital: paperOverview.capital.allocatedCapital,
          availableCash: paperOverview.capital.availableCash,
          investedCapital: paperOverview.capital.investedCapital,
          portfolioValue: paperOverview.totals.portfolioValue,
          unrealizedPnl: paperOverview.totals.unrealizedPnl,
          realizedNet: paperOverview.totals.realizedNet,
          netPnl: paperOverview.totals.netPnl,
          todayPnl: paperOverview.totals.todayPnl,
          charges: paperOverview.totals.totalCharges,
        },
        counts: paperOverview.counts,
        note: "The only environment with live paper positions, orders and ledger balances.",
      },
      {
        env: "HISTORICAL", label: "Historical backtests (research output)", active: false, dataLabel: "RESEARCH — not a portfolio balance",
        runs: backtests, latestRun: btLatest ? { ...btLatest, createdAt: btLatest.createdAt.toISOString() } : null,
        note: "Backtest profit and loss is research output. It is never added to the paper portfolio value.",
      },
      {
        env: "SIMULATED", label: "Simulated F&O research data", active: false, dataLabel: "SIMULATED — mock option chains",
        scanSignals: signals, positions: 0,
        note: "Option chains are simulated research data. No simulated F&O positions or balances are held; the paper order engine executes equity only.",
      },
      {
        env: "LIVE_AUTHORIZED", label: "Live trading (authorised broker)", active: liveState.liveEnabled, dataLabel: "LIVE — disabled by default",
        liveEnabled: liveState.liveEnabled, brokerVerified: liveState.brokerFresh,
        brokerAvailableCapital: liveState.brokerAvailable != null ? toNum(liveState.brokerAvailable) : null,
        allocatedCapital: toNum(liveState.assigned), availableCapital: toNum(liveState.available),
        emergencyLocked: liveState.emergencyLocked,
        note: "Live trading is disabled by default and needs explicit owner enablement plus verified broker capital. No live order route exists in this build.",
      },
    ],
  };
}

/* ─────────────────────────── trade attribution helpers ─────────────────────────── */

function deptForRole(role: string): string | null {
  const r = role.toUpperCase().replace(/^AGENT:/, "");
  for (const n of ORG_NODES as any[]) {
    if (Array.isArray(n.rosterRoles) && n.rosterRoles.map((x: string) => String(x).toUpperCase()).includes(r)) return n.deptKeys?.[0] ?? null;
  }
  return null;
}

type AttributionCtx = {
  instruments: Map<string, any>;
  orders: Map<string, any>;
  recs: Map<string, any>;
  plansByOrder: Map<string, any>;
  plansByRec: Map<string, any>;
  ledgersByRec: Map<string, any>;
};

async function loadAttributionCtx(trades: Array<{ orderId: string | null; recommendationId: string | null; instrumentId: string }>): Promise<AttributionCtx> {
  const instrumentIds = [...new Set(trades.map((t) => t.instrumentId))];
  const orderIds = [...new Set(trades.map((t) => t.orderId).filter(Boolean) as string[])];
  const [instruments, orders, allRecOrders] = await Promise.all([
    db.instrument.findMany({ where: { id: { in: instrumentIds } } }),
    orderIds.length ? db.paperOrder.findMany({ where: { id: { in: orderIds } } }) : Promise.resolve([]),
    orderIds.length ? db.paperOrder.findMany({ where: { id: { in: orderIds } }, select: { id: true, recommendationId: true } }) : Promise.resolve([]),
  ]);
  const recIds = [...new Set([
    ...trades.map((t) => t.recommendationId).filter(Boolean),
    ...allRecOrders.map((o: any) => o.recommendationId).filter(Boolean),
  ])] as string[];
  const [recs, plans, ledgers] = await Promise.all([
    recIds.length ? db.recommendation.findMany({ where: { id: { in: recIds } } }) : Promise.resolve([]),
    (recIds.length || orderIds.length) ? db.tradePlan.findMany({ where: { OR: [{ orderId: { in: orderIds } }, { recommendationId: { in: recIds } }] } }) : Promise.resolve([]),
    recIds.length ? db.decisionLedger.findMany({ where: { recommendationId: { in: recIds } }, orderBy: { decidedAt: "desc" } }) : Promise.resolve([]),
  ]);
  const plansByOrder = new Map<string, any>();
  const plansByRec = new Map<string, any>();
  for (const p of plans as any[]) {
    if (p.orderId && !plansByOrder.has(p.orderId)) plansByOrder.set(p.orderId, p);
    if (p.recommendationId && !plansByRec.has(p.recommendationId)) plansByRec.set(p.recommendationId, p);
  }
  const ledgersByRec = new Map<string, any>();
  for (const l of ledgers as any[]) if (l.recommendationId && !ledgersByRec.has(l.recommendationId)) ledgersByRec.set(l.recommendationId, l);
  return {
    instruments: new Map((instruments as any[]).map((i) => [i.id, i])),
    orders: new Map((orders as any[]).map((o) => [o.id, o])),
    recs: new Map((recs as any[]).map((r) => [r.id, r])),
    plansByOrder, plansByRec, ledgersByRec,
  };
}

function attributeTrade(t: any, ctx: AttributionCtx) {
  const inst = ctx.instruments.get(t.instrumentId);
  const entryOrder = t.orderId ? ctx.orders.get(t.orderId) : null;
  const recId = t.recommendationId ?? entryOrder?.recommendationId ?? null;
  const rec = recId ? ctx.recs.get(recId) : null;
  const plan = (entryOrder && ctx.plansByOrder.get(entryOrder.id)) || (recId && ctx.plansByRec.get(recId)) || null;
  const ledger = recId ? ctx.ledgersByRec.get(recId) : null;
  const payload = rec ? safeJson(rec.payloadJson, {} as any) : {};
  const participants: string[] = Array.isArray(payload.agents_participated) ? payload.agents_participated.map(String) : [];
  let tradingAgent: string;
  if (plan?.decidedBy && String(plan.decidedBy).startsWith("AGENT:")) tradingAgent = String(plan.decidedBy).slice(6);
  else if (entryOrder?.requestedBy === "CEO") tradingAgent = "CHIEF_TRADING_AGENT";
  else if (rec) tradingAgent = "COMMITTEE";
  else tradingAgent = "UNATTRIBUTED";
  const contributingDepts: string[] = safeJson(ledger?.contributingDeptsJson, [] as string[]);
  const researchDepartment = contributingDepts[0] ?? (tradingAgent !== "UNATTRIBUTED" ? deptForRole(tradingAgent) : null) ?? null;
  return {
    symbol: inst?.symbol ?? "?", instrument: inst, entryOrder, rec, recId, plan, ledger, payload,
    participants, tradingAgent, researchDepartment, contributingDepts,
    strategy: t.strategy ?? rec?.strategy ?? plan?.strategy ?? null,
    traceable: tradingAgent !== "UNATTRIBUTED",
  };
}

/* ─────────────────────────── trade ledger ─────────────────────────── */

export type TradeLedgerFilters = {
  status?: string; symbol?: string; strategy?: string; agent?: string; exchange?: string;
  side?: string; result?: string; from?: string; to?: string; env?: string; id?: string; limit?: number;
};

export async function getTradeLedger(filters: TradeLedgerFilters = {}) {
  const pa = await getActiveAccount();
  const scope: AccountScope = { accountId: pa.id, isDefault: pa.isDefault };
  const sw = scopeWhere(scope);
  const status = (filters.status || "ALL").toUpperCase();
  const env = (filters.env || "PAPER").toUpperCase();
  const limit = Math.max(1, Math.min(Number(filters.limit ?? 200), 500));
  const empty = {
    trades: [] as any[], counts: { closed: 0, open: 0, pending: 0, total: 0, returned: 0 },
    filters: { ...filters, status, env }, supportedEnvironments: ["PAPER"],
    formulas: {
      grossPnl: "Recorded net P&L + exit charges stored on the trade",
      netPnl: "PaperTrade.pnl as recorded (gross P&L minus exit charges; entry charges are booked in the capital ledger at entry fill)",
      roundTripNetPnl: "Gross P&L − entry charges − exit charges",
      netReturnPct: "Net P&L ÷ (entry price × quantity) × 100",
      holdingDuration: "Exit time − entry time",
    },
    note: "Trade ledger rows come from PaperTrade (closed), PaperPosition (open) and PaperOrder (pending). Environments are never mixed.",
  };
  if (env !== "PAPER") return { ...empty, note: `No ${env} trades exist. Only PAPER trades are recorded; historical backtests and simulated F&O chains are not trades.` };

  const tradeWhere: any = { ...sw };
  if (filters.id) tradeWhere.id = filters.id;
  if (filters.symbol) tradeWhere.instrumentId = { in: (await db.instrument.findMany({ where: { symbol: filters.symbol.toUpperCase() }, select: { id: true } })).map((i) => i.id) };
  if (filters.from || filters.to) {
    tradeWhere.exitAt = {};
    if (filters.from) tradeWhere.exitAt.gte = new Date(filters.from);
    if (filters.to) tradeWhere.exitAt.lte = new Date(filters.to);
  }
  const rawTrades = status === "OPEN" || status === "PENDING" ? [] : await db.paperTrade.findMany({ where: tradeWhere, orderBy: { exitAt: "desc" }, take: filters.id ? 1 : limit });

  const posWhere: any = { ...sw };
  if (filters.symbol) posWhere.instrumentId = tradeWhere.instrumentId;
  const rawPositions = status === "CLOSED" || status === "PENDING" ? [] : await db.paperPosition.findMany({ where: posWhere, include: { instrument: true }, take: 200 });
  const rawOrders = status === "CLOSED" || status === "OPEN" ? [] : await db.paperOrder.findMany({
    where: { ...sw, status: { in: ["PENDING_APPROVAL", "PENDING_FILL", "OPEN", "PARTIAL", "CANCEL_PENDING"] }, ...(filters.symbol ? { instrumentId: tradeWhere.instrumentId } : {}) },
    orderBy: { placedAt: "desc" }, take: 200, include: { instrument: true },
  });

  const ctx = await loadAttributionCtx(rawTrades as any[]);
  // additional maps for open positions / pending orders
  const extraInstrumentIds = [...new Set([...rawOrders.map((o) => o.instrumentId), ...rawPositions.map((p) => p.instrumentId)])].filter((id) => !ctx.instruments.has(id));
  if (extraInstrumentIds.length) {
    const more = await db.instrument.findMany({ where: { id: { in: extraInstrumentIds } } });
    for (const i of more) ctx.instruments.set(i.id, i);
  }
  const extraRecIds = [...new Set(rawOrders.map((o) => o.recommendationId).filter(Boolean))] as string[];
  if (extraRecIds.length) {
    const moreRecs = await db.recommendation.findMany({ where: { id: { in: extraRecIds } } });
    for (const r of moreRecs) if (!ctx.recs.has(r.id)) ctx.recs.set(r.id, r);
  }

  // decision trail for the closed trades
  const orderIds = rawTrades.map((t) => t.orderId).filter(Boolean) as string[];
  const planIds = rawTrades.map((t) => ctx.plansByOrder.get(t.orderId ?? "")?.id ?? ctx.plansByRec.get(t.recommendationId ?? "")?.id).filter(Boolean) as string[];
  const events = (orderIds.length || planIds.length)
    ? await db.tradeEvent.findMany({ where: { OR: [{ orderId: { in: orderIds } }, { planId: { in: planIds } }] }, orderBy: { ts: "asc" }, take: 3000 })
    : [];
  const eventsByOrder = new Map<string, any[]>();
  const eventsByPlan = new Map<string, any[]>();
  for (const e of events) {
    if (e.orderId) { const a = eventsByOrder.get(e.orderId) ?? []; a.push(e); eventsByOrder.set(e.orderId, a); }
    if (e.planId) { const a = eventsByPlan.get(e.planId) ?? []; a.push(e); eventsByPlan.set(e.planId, a); }
  }
  const approvalByRec = new Map<string, any>();
  const approvalRefs = rawTrades.map((t) => t.recommendationId).filter(Boolean) as string[];
  if (approvalRefs.length) {
    const approvals = await db.ownerApproval.findMany({ where: { refId: { in: approvalRefs } }, orderBy: { createdAt: "desc" } });
    for (const a of approvals) if (!approvalByRec.has(a.refId)) approvalByRec.set(a.refId, a);
  }

  const closedRows = rawTrades.map((t) => {
    const a = attributeTrade(t, ctx);
    const inst = a.instrument;
    const entryOrder = a.entryOrder;
    const entryChargesRaw = entryOrder?.chargesJson ? safeJson(entryOrder.chargesJson, null) : null;
    const entryChargesBucket = emptyChargeBucket();
    addCharges(entryChargesBucket, entryChargesRaw);
    const exitCharges = round2(t.charges);
    const grossPnl = round2(t.pnl + t.charges);
    const entryChargesTotal = round2(entryChargesBucket.total);
    const riskPlan = entryOrder?.riskPlanJson ? safeJson(entryOrder.riskPlanJson, null) : null;
    const riskReward = riskPlan?.risk_reward_ratio ?? (entryOrder && entryOrder.stopLossPrice && entryOrder.targetPrice && entryOrder.refPrice
      ? round2(Math.abs(entryOrder.targetPrice - entryOrder.refPrice) / Math.max(1e-9, Math.abs(entryOrder.refPrice - entryOrder.stopLossPrice))) : null);
    const holdingMin = Math.max(0, Math.round((t.exitAt.getTime() - t.entryAt.getTime()) / 60000));
    const approval = a.recId ? approvalByRec.get(a.recId) : null;
    const trail = [
      ...(a.plan?.id ? eventsByPlan.get(a.plan.id) ?? [] : []),
      ...(entryOrder ? eventsByOrder.get(entryOrder.id) ?? [] : []),
    ];
    const seen = new Set<string>();
    const decisionTrail = trail.filter((e) => (seen.has(e.id) ? false : (seen.add(e.id), true))).map((e) => ({
      id: e.id, ts: e.ts.toISOString(), event: e.event, actor: e.actor, symbol: e.symbol,
      reason: e.reason, oldValue: e.oldValue ? safeJson(e.oldValue, e.oldValue) : null,
      newValue: e.newValue ? safeJson(e.newValue, e.newValue) : null, metadata: e.metadataJson ? safeJson(e.metadataJson, {}) : {},
    }));
    const investedAmount = round2(t.entryPrice * t.qty);
    return {
      id: t.id, displayId: `TRD-${t.id.slice(-8).toUpperCase()}`, status: "CLOSED", env: "PAPER",
      environment: "Paper (SIMULATED)", symbol: inst?.symbol ?? "?",
      instrument: inst ? { name: inst.name, symbol: inst.symbol, exchange: inst.exchange, segment: inst.segment, sector: inst.sector, lotSize: inst.lotSize } : null,
      exchange: inst?.exchange ?? null, tradeType: inst?.segment === "EQ" ? "EQUITY" : (inst?.segment ? "FNO" : null),
      strategy: a.strategy ?? "UNSPECIFIED", tradingAgent: a.tradingAgent, researchDepartment: a.researchDepartment,
      direction: t.side === "LONG" ? "BUY" : "SELL", positionSide: t.side,
      entryAt: t.entryAt.toISOString(), entryPrice: t.entryPrice, exitAt: t.exitAt.toISOString(), exitPrice: t.exitPrice,
      qty: t.qty, lotSize: inst?.lotSize ?? 1, investedAmount,
      grossPnl, exitCharges, entryCharges: entryChargesBucket.total > 0 ? entryChargesBucket : null,
      totalCharges: round2(entryChargesTotal + exitCharges),
      charges: { ...entryChargesBucket, total: round2(entryChargesTotal + exitCharges) },
      slippage: round2(t.slippageRs),
      netPnl: round2(t.pnl), netReturnPct: investedAmount ? round2((t.pnl / investedAmount) * 100) : null,
      roundTripNetPnl: round2(grossPnl - entryChargesTotal - exitCharges),
      stopLoss: entryOrder?.stopLossPrice ?? null, target: entryOrder?.targetPrice ?? null,
      exitReason: t.exitReason, holdingMinutes: holdingMin,
      holdingDuration: holdingMin >= 1440 ? `${Math.floor(holdingMin / 1440)}d ${Math.floor((holdingMin % 1440) / 60)}h` : holdingMin >= 60 ? `${Math.floor(holdingMin / 60)}h ${holdingMin % 60}m` : `${holdingMin}m`,
      riskReward, partialNo: t.partialNo,
      orderId: t.orderId, exitOrderNote: "Exit orders are stored as RISK_EXIT orders with their own charge snapshot",
      recommendationId: a.recId,
      recommendation: a.rec ? {
        id: a.rec.id, decision: a.rec.recommendation, strategy: a.rec.strategy, status: a.rec.status,
        confidence: a.rec.confidenceScore, createdAt: a.rec.createdAt.toISOString(),
        agentsParticipated: a.participants, supportingEvidence: a.payload.supporting_evidence ?? null,
        finalDecisionReason: a.payload.final_decision_reason ?? null, riskWarnings: a.payload.risk_warnings ?? [],
      } : null,
      ceoApproval: approval ? {
        approvalId: approval.approvalId, status: approval.status, decidedBy: approval.decidedBy,
        decidedAt: approval.decidedAt?.toISOString() ?? null, title: approval.title,
      } : entryOrder?.requestedBy === "CEO" ? { approvalId: null, status: "REQUESTED_BY_CEO", decidedBy: "AGENT:CEO" } : null,
      riskGatewayDecision: riskPlan ? {
        verdict: riskPlan.verdict ?? null, positionSize: riskPlan.position_size ?? null,
        maxLossEstimate: riskPlan.max_loss_estimate ?? null, riskRewardRatio: riskPlan.risk_reward_ratio ?? null,
        failedChecks: (Array.isArray(riskPlan.checks) ? riskPlan.checks : []).filter((c: any) => !c.passed).map((c: any) => `${c.name}: ${c.detail}`),
        timestamp: riskPlan.timestamp ?? null,
      } : null,
      evidenceTrail: { decisionLedgerId: a.ledger?.id ?? null, expectedOutcome: a.ledger?.expectedOutcome ?? null, actualOutcome: a.ledger?.actualOutcome ?? null, tradePlanId: a.plan?.id ?? null, decidedBy: a.plan?.decidedBy ?? null },
      decisionTrail,
      entryOrderStatusHistory: entryOrder?.statusHistoryJson ? safeJson(entryOrder.statusHistoryJson, []) : [],
      attributionTraceable: a.traceable,
    };
  });

  const openRows = rawPositions.map((p) => {
    const inst = ctx.instruments.get(p.instrumentId) ?? p.instrument;
    const recId = null as string | null;
    const plan = p.riskPlanJson ? safeJson(p.riskPlanJson, null) : null;
    const strategy = plan?.trade_plan?.strategy ?? plan?.strategy ?? null;
    return {
      id: p.id, displayId: `POS-${p.id.slice(-8).toUpperCase()}`, status: "OPEN", env: "PAPER",
      environment: "Paper (SIMULATED)", symbol: inst?.symbol ?? "?",
      instrument: inst ? { name: inst.name, symbol: inst.symbol, exchange: inst.exchange, segment: inst.segment, sector: inst.sector, lotSize: inst.lotSize } : null,
      exchange: inst?.exchange ?? null, tradeType: inst?.segment === "EQ" ? "EQUITY" : (inst?.segment ? "FNO" : null),
      strategy: strategy ?? "UNSPECIFIED", tradingAgent: p.riskPlanJson ? (safeJson(p.riskPlanJson, {}).decidedBy ?? "SYSTEM") : "UNATTRIBUTED",
      researchDepartment: null, direction: p.netQty > 0 ? "BUY" : "SELL", positionSide: p.netQty > 0 ? "LONG" : "SHORT",
      entryAt: p.openedAt.toISOString(), entryPrice: p.avgPrice, exitAt: null, exitPrice: null,
      qty: Math.abs(p.netQty), investedAmount: round2(p.avgPrice * Math.abs(p.netQty)),
      stopLoss: p.stopLoss, target: (safeJson(p.targetsJson, [] as any[])[0]?.price) ?? null,
      exitReason: null, openedAt: p.openedAt.toISOString(), realizedPnlSoFar: round2(p.realizedPnl),
      recommendationId: recId, decisionTrail: [], note: "Open position — P&L is unrealized and marked at the last labeled price.",
    };
  });

  const pendingRows = rawOrders.map((o) => {
    const inst = ctx.instruments.get(o.instrumentId) ?? o.instrument;
    const rec = o.recommendationId ? ctx.recs.get(o.recommendationId) : null;
    return {
      id: o.id, displayId: `ORD-${o.id.slice(-8).toUpperCase()}`, status: "PENDING", env: "PAPER",
      environment: "Paper (SIMULATED)", symbol: inst?.symbol ?? "?",
      instrument: inst ? { name: inst.name, symbol: inst.symbol, exchange: inst.exchange, segment: inst.segment, sector: inst.sector, lotSize: inst.lotSize } : null,
      exchange: inst?.exchange ?? null, tradeType: inst?.segment === "EQ" ? "EQUITY" : "FNO",
      strategy: rec?.strategy ?? "UNSPECIFIED", tradingAgent: o.requestedBy === "CEO" ? "CHIEF_TRADING_AGENT" : (rec ? "COMMITTEE" : "MANUAL"),
      researchDepartment: null, direction: o.side, orderType: o.orderType, orderStatus: o.status,
      entryAt: o.placedAt.toISOString(), entryPrice: o.limitPrice ?? o.triggerPrice ?? o.refPrice ?? null,
      qty: o.qty, filledQty: o.filledQty, limitPrice: o.limitPrice, triggerPrice: o.triggerPrice,
      stopLoss: o.stopLossPrice, target: o.targetPrice, validity: o.validity, product: o.product,
      statusHistory: safeJson(o.statusHistoryJson, []), riskGatewayDecision: o.riskPlanJson ? safeJson(o.riskPlanJson, null) : null,
      recommendationId: o.recommendationId, decisionTrail: [],
      note: "Pending paper order — not a position and not counted in portfolio value.",
    };
  });

  // filters applied across the union
  const matchCommon = (r: any) => {
    if (filters.symbol && String(r.symbol).toUpperCase() !== filters.symbol.toUpperCase()) return false;
    if (filters.strategy && String(r.strategy).toUpperCase() !== filters.strategy.toUpperCase()) return false;
    if (filters.agent && String(r.tradingAgent ?? "").toUpperCase() !== filters.agent.toUpperCase()) return false;
    if (filters.exchange && String(r.exchange ?? "").toUpperCase() !== filters.exchange.toUpperCase()) return false;
    if (filters.side) {
      const want = filters.side.toUpperCase();
      const dir = String(r.direction ?? r.positionSide ?? "").toUpperCase();
      if (dir !== want && r.positionSide?.toUpperCase() !== want) return false;
    }
    if (filters.from && new Date(r.entryAt).getTime() < new Date(filters.from).getTime() && new Date(r.exitAt ?? r.entryAt).getTime() < new Date(filters.from).getTime()) return false;
    if (filters.to && new Date(r.exitAt ?? r.entryAt).getTime() > new Date(filters.to).getTime()) return false;
    return true;
  };
  const matchClosed = (r: any) => {
    if (!matchCommon(r)) return false;
    if (filters.result === "WIN" && !(r.netPnl > 0)) return false;
    if (filters.result === "LOSS" && !(r.netPnl < 0)) return false;
    return true;
  };
  const closed = closedRows.filter(matchClosed);
  const open = openRows.filter(matchCommon);
  const pending = pendingRows.filter(matchCommon);
  const all = [...closed, ...open, ...pending].slice(0, limit);

  return {
    trades: all,
    counts: { closed: closed.length, open: open.length, pending: pending.length, total: closed.length + open.length + pending.length, returned: all.length },
    filters: { ...filters, status, env },
    supportedEnvironments: ["PAPER"],
    formulas: empty.formulas,
    note: "Closed rows are PaperTrade records; open rows are PaperPosition records; pending rows are PaperOrder records. Each closed trade carries its decision trail (TradeEvent), risk-gateway decision, approval reference and recommendation evidence.",
  };
}

/* ─────────────────────────── asset inventory ─────────────────────────── */

export async function getAssetInventory() {
  const overview = await getPortfolioOverview();
  const pa = await getActiveAccount();
  const sw = scopeWhere({ accountId: pa.id, isDefault: pa.isDefault });
  const pending = await db.paperOrder.findMany({
    where: { ...sw, status: { in: ["PENDING_APPROVAL", "PENDING_FILL", "OPEN", "PARTIAL", "CANCEL_PENDING"] } },
    include: { instrument: { select: { symbol: true, name: true } } }, orderBy: { placedAt: "desc" }, take: 100,
  });
  const releaseEntries = await db.capitalLedgerEntry.findMany({ where: { type: "RELEASE" }, select: { amount: true } });
  const released = round2(releaseEntries.reduce((s, e) => s + Math.abs(toNum(dec(e.amount))), 0));
  const equityAssets = overview.positions.map((p) => ({
    ...p,
    portfolioAllocationPct: overview.totals.portfolioValue > 0 ? round2((p.marketValue / overview.totals.portfolioValue) * 100) : null,
  }));
  return {
    environment: "PAPER", dataLabel: overview.dataLabel,
    equityAssets,
    fnoAssets: {
      available: false, rows: [],
      note: "The paper order engine executes equity instruments only. F&O paper positions, option Greeks exposure and margin utilisation are not implemented — nothing is estimated or invented.",
      greeksExposure: null, marginUtilizationPct: null,
    },
    cashAndCapital: {
      initialAllocatedCapital: overview.capital.initialAllocatedCapital,
      allocatedCapital: overview.capital.allocatedCapital,
      availableBalance: overview.capital.availableCash,
      reservedCapital: overview.capital.reservedCapital,
      investedCapital: overview.capital.investedCapital,
      usedMargin: 0,
      releasedCapital: released,
      capitalUtilizationPct: overview.capital.capitalUtilizationPct,
      grossExposure: overview.capital.grossExposure,
      committedCapital: overview.capital.committedCapital,
      emergencyLocked: overview.capital.emergencyLocked,
    },
    pendingOrders: pending.map((o) => ({
      id: o.id, symbol: o.instrument.symbol, name: o.instrument.name, side: o.side, qty: o.qty, filledQty: o.filledQty,
      orderType: o.orderType, status: o.status, limitPrice: o.limitPrice, triggerPrice: o.triggerPrice,
      refPrice: o.refPrice, placedAt: o.placedAt.toISOString(),
    })),
    summary: {
      holdingsCount: equityAssets.length, openPositionsCount: equityAssets.length,
      pendingOrdersCount: pending.length, closedTradesCount: overview.counts.closedTrades,
      portfolioValue: overview.totals.portfolioValue,
    },
    noDoubleCounting: "Holdings/open positions are marked once at the last labeled price. Pending orders are not positions and are not counted in portfolio value; the capital reserved for them is shown separately in cash and capital. Portfolio value = available cash + reserved capital + invested capital + unrealized P&L.",
  };
}

/* ─────────────────────────── P&L intelligence ─────────────────────────── */

function summaryBlock(rows: any[]) {
  const wins = rows.filter((r) => r.netPnl > 0);
  const losses = rows.filter((r) => r.netPnl < 0);
  const netPnl = round2(rows.reduce((s, r) => s + r.netPnl, 0));
  const grossPnl = round2(rows.reduce((s, r) => s + r.grossPnl, 0));
  const charges = round2(rows.reduce((s, r) => s + r.exitCharges, 0));
  return {
    trades: rows.length, wins: wins.length, losses: losses.length,
    winRatePct: rows.length ? round2((wins.length / rows.length) * 100) : null,
    grossPnl, netPnl, charges, avgPnl: rows.length ? round2(netPnl / rows.length) : null,
  };
}

function groupBreakdown(rows: any[], keyFn: (r: any) => string, keyName: string, labelName: string) {
  const groups = new Map<string, any[]>();
  for (const r of rows) {
    const k = keyFn(r) || "UNSPECIFIED";
    const g = groups.get(k) ?? [];
    g.push(r); groups.set(k, g);
  }
  return [...groups.entries()].map(([k, g]) => ({ [keyName]: k, [labelName]: k, ...summaryBlock(g) }))
    .sort((a: any, b: any) => Math.abs(b.netPnl) - Math.abs(a.netPnl));
}

export async function getPnlIntelligence() {
  const pa = await getActiveAccount();
  const sw = scopeWhere({ accountId: pa.id, isDefault: pa.isDefault });
  const overview = await getPortfolioOverview();
  const rawTrades = await db.paperTrade.findMany({ where: sw, orderBy: { exitAt: "asc" } });
  const ctx = await loadAttributionCtx(rawTrades as any[]);
  const rows = rawTrades.map((t) => {
    const a = attributeTrade(t, ctx);
    const inst = a.instrument;
    const entryOrder = a.entryOrder;
    const entryChargesTotal = entryOrder?.chargesJson ? Number(safeJson(entryOrder.chargesJson, {}).total ?? 0) : 0;
    const exitDay = istDayKey(t.exitAt);
    return {
      id: t.id, exitAt: t.exitAt, exitDay, exitMonth: exitDay.slice(0, 7), exitYear: exitDay.slice(0, 4),
      strategy: a.strategy ?? "UNSPECIFIED", agent: a.tradingAgent, department: a.researchDepartment ?? "UNSPECIFIED",
      symbol: inst?.symbol ?? "?", sector: inst?.sector ?? "UNSPECIFIED", exchange: inst?.exchange ?? "UNSPECIFIED",
      segment: inst?.segment === "EQ" ? "EQUITY" : (inst?.segment ?? "UNSPECIFIED"),
      side: t.side === "LONG" ? "LONG" : "SHORT",
      entryPrice: t.entryPrice, exitPrice: t.exitPrice, qty: t.qty,
      grossPnl: round2(t.pnl + t.charges), netPnl: round2(t.pnl), exitCharges: round2(t.charges),
      entryCharges: round2(entryChargesTotal), slippage: round2(t.slippageRs),
      pnlPct: t.entryPrice ? round2(((t.exitPrice - t.entryPrice) / t.entryPrice) * 100 * (t.side === "LONG" ? 1 : -1)) : null,
      exitReason: t.exitReason,
    };
  });

  // date series
  const daily = groupBreakdown(rows, (r) => r.exitDay, "date", "date").sort((a: any, b: any) => a.date.localeCompare(b.date));
  let c = 0;
  for (const d of daily as any[]) { c = round2(c + d.netPnl); d.cumulativeNetPnl = c; }
  const byPeriod = (key: (r: any) => string) => {
    const m = new Map<string, any[]>();
    for (const r of rows) { const k = key(r); const g = m.get(k) ?? []; g.push(r); m.set(k, g); }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, g]) => ({ period: k, ...summaryBlock(g) }));
  };

  const curve = await loadEquityCurve();
  // daily equity series from the curve (last portfolio value per day)
  const dayEq = new Map<string, number>();
  for (const p of curve.points) dayEq.set(p.dayLabel, p.portfolioValue);
  const dayLabels = [...dayEq.keys()].sort();
  const dailyReturns: number[] = [];
  for (let i = 1; i < dayLabels.length; i++) {
    const prev = dayEq.get(dayLabels[i - 1]) ?? 0, cur = dayEq.get(dayLabels[i]) ?? 0;
    if (prev > 0) dailyReturns.push((cur - prev) / prev);
  }
  let sharpe: number | null = null, sortino: number | null = null;
  if (dailyReturns.length >= 20) {
    const mean = dailyReturns.reduce((a, b) => a + b, 0) / dailyReturns.length;
    const sd = stdDev(dailyReturns);
    if (sd > 0) sharpe = round2((mean / sd) * Math.sqrt(252));
    const downside = dailyReturns.filter((r) => r < 0);
    const dd2 = downside.length >= 1 ? Math.sqrt(downside.reduce((a, b) => a + b * b, 0) / dailyReturns.length) : 0;
    if (dd2 > 0) sortino = round2((mean / dd2) * Math.sqrt(252));
  }
  const curveValues = curve.points.map((p) => p.portfolioValue);
  const curveDd = drawdown(curveValues);
  let cum = 0; const tradeCurve = [0];
  for (const r of rows) { cum = round2(cum + r.netPnl); tradeCurve.push(cum); }
  const tradeDd = drawdown(tradeCurve);

  const wins = rows.filter((r) => r.netPnl > 0), losses = rows.filter((r) => r.netPnl < 0);
  const grossWin = round2(wins.reduce((s, r) => s + r.netPnl, 0));
  const grossLoss = round2(Math.abs(losses.reduce((s, r) => s + r.netPnl, 0)));
  const netPnl = round2(rows.reduce((s, r) => s + r.netPnl, 0));
  const totalChargesExit = round2(rows.reduce((s, r) => s + r.exitCharges, 0));
  let maxWinStreak = 0, maxLossStreak = 0, curW = 0, curL = 0, currentStreak = 0;
  for (const r of rows) {
    if (r.netPnl > 0) { curW++; curL = 0; maxWinStreak = Math.max(maxWinStreak, curW); currentStreak = curW; }
    else if (r.netPnl < 0) { curL++; curW = 0; maxLossStreak = Math.max(maxLossStreak, curL); currentStreak = -curL; }
  }
  const allocated = overview.capital.allocatedCapital;
  const netReturnPct = allocated > 0 ? round2((overview.totals.netPnl / allocated) * 100) : null;

  return {
    environment: "PAPER", dataLabel: overview.dataLabel,
    series: {
      daily: daily,
      weekly: byPeriod((r) => {
        const d = r.exitAt as Date; const p = istParts(d); const monday = new Date(Date.UTC(p.y, p.m, p.d - ((p.dow + 6) % 7))); return `W-${monday.toISOString().slice(0, 10)}`;
      }),
      monthly: byPeriod((r) => r.exitMonth),
      yearly: byPeriod((r) => r.exitYear),
    },
    equityCurve: {
      source: curve.source,
      points: curve.points.map((p) => ({ ts: p.ts, dayLabel: p.dayLabel, portfolioValue: p.portfolioValue, cash: p.cash, invested: p.invested, unrealizedPnl: p.unrealizedPnl, dayPnl: p.dayPnl })),
    },
    realizedVsUnrealized: {
      realizedGross: overview.totals.realizedGross, realizedProfit: overview.totals.realizedProfit, realizedLoss: overview.totals.realizedLoss,
      charges: overview.totals.totalCharges, realizedNet: overview.totals.realizedNet,
      unrealizedPnl: overview.totals.unrealizedPnl, unrealizedProfit: overview.totals.unrealizedProfit, unrealizedLoss: overview.totals.unrealizedLoss,
      netPnl: overview.totals.netPnl,
    },
    breakdowns: {
      byStrategy: groupBreakdown(rows, (r) => r.strategy, "strategy", "strategy"),
      byAgent: groupBreakdown(rows, (r) => r.agent, "agent", "agent"),
      byInstrument: groupBreakdown(rows, (r) => r.symbol, "symbol", "symbol"),
      bySector: groupBreakdown(rows, (r) => r.sector, "sector", "sector"),
      byExchange: groupBreakdown(rows, (r) => r.exchange, "exchange", "exchange"),
      bySide: groupBreakdown(rows, (r) => r.side, "side", "side"),
      bySegment: groupBreakdown(rows, (r) => r.segment, "segment", "segment"),
    },
    costs: {
      ledgerCharges: overview.totals.totalCharges,
      breakdown: {
        brokerage: overview.costs.brokerage, stt: overview.costs.stt, exchangeCharges: overview.costs.exchangeCharges,
        sebiFees: overview.costs.sebiFees, ipft: overview.costs.ipft, gst: overview.costs.gst, stampDuty: overview.costs.stampDuty,
        totalFromOrderSnapshots: overview.costs.chargesFromOrderSnapshots, unattributed: overview.costs.chargesUnattributed,
      },
      exitChargesOnClosedTrades: totalChargesExit,
      entryChargesOnClosedTrades: round2(rows.reduce((s, r) => s + r.entryCharges, 0)),
      slippageClosedTrades: round2(rows.reduce((s, r) => s + r.slippage, 0)),
      avgChargesPerTrade: rows.length ? round2(overview.totals.totalCharges / rows.length) : null,
      chargesAsPctOfGrossProfit: grossWin > 0 ? round2((overview.totals.totalCharges / grossWin) * 100) : null,
    },
    winsVsLosses: {
      winningTrades: wins.length, losingTrades: losses.length,
      grossProfitFromWinners: grossWin, grossLossFromLosers: grossLoss,
      largestWin: wins.length ? round2(Math.max(...wins.map((r) => r.netPnl))) : null,
      largestLoss: losses.length ? round2(Math.min(...losses.map((r) => r.netPnl))) : null,
      exitReasonCounts: rows.reduce((m: Record<string, number>, r) => { m[r.exitReason] = (m[r.exitReason] ?? 0) + 1; return m; }, {}),
    },
    metrics: {
      closedTrades: rows.length,
      winRatePct: rows.length ? round2((wins.length / rows.length) * 100) : null,
      avgWinningTrade: wins.length ? round2(grossWin / wins.length) : null,
      avgLosingTrade: losses.length ? round2(-grossLoss / losses.length) : null,
      profitFactor: grossLoss > 0 ? round2(grossWin / grossLoss) : null,
      expectancy: rows.length ? round2(netPnl / rows.length) : null,
      payoffRatio: losses.length && wins.length ? round2((grossWin / wins.length) / (grossLoss / losses.length)) : null,
      netPnl, netReturnPct,
      maxDrawdownPct: curveDd.maxDrawdownPct, maxDrawdownAbs: curveDd.maxDrawdownAbs,
      maxDrawdownSource: curveValues.length >= 2 ? curve.source : "INSUFFICIENT_SNAPSHOTS",
      realizedMaxDrawdownPct: tradeDd.maxDrawdownPct, realizedMaxDrawdownAbs: tradeDd.maxDrawdownAbs,
      recoveryFactor: curveDd.maxDrawdownAbs > 0 ? round2(overview.totals.netPnl / curveDd.maxDrawdownAbs) : null,
      sharpe, sortino,
      sharpeReason: sharpe == null ? `Needs at least 20 daily equity points (have ${dailyReturns.length}); use the Backtest Lab for strategy-level ratios.` : null,
      sortinoReason: sortino == null ? `Needs at least 20 daily equity points (have ${dailyReturns.length}).` : null,
      maxConsecutiveWins: maxWinStreak, maxConsecutiveLosses: maxLossStreak, currentStreak,
      riskAdjustedReturn: curveDd.maxDrawdownPct != null && curveDd.maxDrawdownPct > 0 && netReturnPct != null ? round2(netReturnPct / curveDd.maxDrawdownPct) : null,
    },
    formulas: {
      winRatePct: "wins ÷ closed trades × 100 (win = recorded net P&L > 0)",
      avgWinningTrade: "Σ winning net P&L ÷ number of wins",
      avgLosingTrade: "Σ losing net P&L ÷ number of losses",
      profitFactor: "Σ winning net P&L ÷ |Σ losing net P&L|",
      expectancy: "Σ net P&L ÷ number of closed trades",
      sharpe: "annualised (√252) mean ÷ sample standard deviation of daily portfolio returns; needs ≥ 20 daily points; risk-free rate 0",
      sortino: "annualised (√252) mean ÷ downside deviation of daily portfolio returns; needs ≥ 20 daily points",
      maxDrawdown: "largest peak-to-trough fall of stored portfolio equity snapshots",
      recoveryFactor: "net P&L ÷ absolute max drawdown",
      riskAdjustedReturn: "net return % ÷ max drawdown %",
      tradeNetPnl: "PaperTrade.pnl (gross minus exit charges; entry charges are booked in the capital ledger)",
    },
    note: "Breakdowns use closed paper trades only. Entry charges are recorded in the capital ledger and are not allocated per partial trade, so trade-level net P&L uses the recorded PaperTrade.pnl.",
  };
}

/* ─────────────────────────── agent performance ─────────────────────────── */

export async function getAgentPerformance() {
  const pa = await getActiveAccount();
  const sw = scopeWhere({ accountId: pa.id, isDefault: pa.isDefault });
  const [profiles, recs, trades, predictions, rejections, riskEvents] = await Promise.all([
    db.agentProfile.findMany({ orderBy: { role: "asc" } }),
    db.recommendation.findMany({ orderBy: { createdAt: "desc" }, take: 2000 }),
    db.paperTrade.findMany({ where: sw, orderBy: { exitAt: "asc" } }),
    db.agentPrediction.findMany({ where: { resolvedAt: { not: null } }, take: 5000 }),
    db.capitalRejection.findMany({ select: { requestedBy: true, code: true, createdAt: true }, take: 2000 }),
    db.tradeEvent.findMany({ where: { event: "RISK_BLOCKED" }, select: { actor: true, reason: true, ts: true }, take: 2000 }),
  ]);
  const ctx = await loadAttributionCtx(trades as any[]);
  const recRows = recs.map((r) => {
    const payload = safeJson(r.payloadJson, {} as any);
    const agents: string[] = Array.isArray(payload.agents_participated) ? payload.agents_participated.map(String) : [];
    return { r, agents, strategy: r.strategy ?? null, decidedAt: r.createdAt, status: r.status };
  });
  const tradeRows = trades.map((t) => {
    const a = attributeTrade(t, ctx);
    return {
      id: t.id, exitAt: t.exitAt, netPnl: round2(t.pnl), grossPnl: round2(t.pnl + t.charges), charges: round2(t.charges),
      firstOrderAction: t.side === "LONG" ? "BUY" : "SELL",
      directionCorrect: t.pnl > 0, invested: round2(t.entryPrice * t.qty),
      returnPct: t.entryPrice ? round2((t.pnl / (t.entryPrice * t.qty)) * 100) : null,
      strategy: a.strategy ?? "UNSPECIFIED",
      tradingAgent: a.tradingAgent, participants: a.participants, recId: a.recId,
      techAgent: a.plan?.decidedBy && String(a.plan.decidedBy).startsWith("AGENT:") ? String(a.plan.decidedBy).slice(6) : null,
    };
  });

  const roleSet = new Set<string>();
  for (const p of profiles) roleSet.add(p.role);
  for (const rr of recRows) for (const a of rr.agents) roleSet.add(a);
  for (const t of tradeRows) { roleSet.add(t.tradingAgent); if (t.techAgent) roleSet.add(t.techAgent); }

  const roleName = (role: string) => profiles.find((p) => p.role === role)?.name ?? role.replace(/_/g, " ");
  const deptFor = (role: string) => {
    const m = deptForRole(role);
    if (m) return m;
    const ledgerDepts: string[] = [];
    for (const rr of recRows) if (rr.agents.includes(role)) {
      const l = ctx.ledgersByRec.get(rr.r.id);
      if (l) for (const d of safeJson(l.contributingDeptsJson, [] as string[])) ledgerDepts.push(d);
    }
    return ledgerDepts[0] ?? null;
  };

  const agents = [...roleSet].sort().map((role) => {
    // research / recommendation side
    const myRecs = recRows.filter((rr) => rr.agents.includes(role));
    const approvedRecs = myRecs.filter((rr) => rr.r.status === "APPROVED_PAPER");
    const rejectedRecs = myRecs.filter((rr) => ["REJECTED_BY_USER", "RISK_BLOCKED", "EXPIRED"].includes(rr.r.status));
    const proposedRecs = myRecs.filter((rr) => rr.r.status === "PROPOSED");
    // executed trades traceable to this agent: as trading agent, or via a recommendation it participated in
    const myExecutedAsTradingAgent = tradeRows.filter((t) => t.tradingAgent === role || t.techAgent === role);
    const myExecutedViaRecs = tradeRows.filter((t) => t.tradingAgent !== role && t.techAgent !== role && t.participants.includes(role));
    const executedAll = [...myExecutedAsTradingAgent, ...myExecutedViaRecs];
    const myRecIds = new Set(myRecs.map((rr) => rr.r.id));
    const executedTrades = executedAll;
    const winning = executedTrades.filter((t) => t.netPnl > 0), losing = executedTrades.filter((t) => t.netPnl < 0);
    const grossPnl = round2(executedTrades.reduce((s, t) => s + t.grossPnl, 0));
    const netPnl = round2(executedTrades.reduce((s, t) => s + t.netPnl, 0));
    // research accuracy from resolved agent predictions
    const myPreds = predictions.filter((p) => p.agentRole === role);
    const hits = myPreds.filter((p) => p.outcome === "HIT").length;
    const misses = myPreds.filter((p) => p.outcome === "MISS").length;
    const flatOk = myPreds.filter((p) => p.outcome === "FLAT_OK").length;
    const resolved = hits + misses + flatOk;
    const calib = myPreds.filter((p) => p.outcome === "HIT" || p.outcome === "MISS");
    const avgConfHits = calib.filter((p) => p.outcome === "HIT").length ? round2((calib.filter((p) => p.outcome === "HIT").reduce((s, p) => s + p.confidence, 0) / calib.filter((p) => p.outcome === "HIT").length) * 100) : null;
    const avgConfMisses = calib.filter((p) => p.outcome === "MISS").length ? round2((calib.filter((p) => p.outcome === "MISS").reduce((s, p) => s + p.confidence, 0) / calib.filter((p) => p.outcome === "MISS").length) * 100) : null;
    const brier = calib.length ? round2(calib.reduce((s, p) => s + (p.confidence - (p.outcome === "HIT" ? 1 : 0)) ** 2, 0) / calib.length) : null;
    // risk violations / gateway rejections linked to this agent
    const norm = role.toUpperCase();
    const myRejections = rejections.filter((r) => String(r.requestedBy ?? "").toUpperCase().replace(/^AGENT:/, "") === norm);
    const myRiskBlocks = riskEvents.filter((e) => String(e.actor ?? "").toUpperCase().replace(/^AGENT:/, "") === norm);
    // performance over time (monthly net P&L on attributed executed trades)
    const monthly = new Map<string, { month: string; netPnl: number; trades: number }>();
    for (const t of executedTrades) {
      const m = istDayKey(t.exitAt).slice(0, 7);
      const cur = monthly.get(m) ?? { month: m, netPnl: 0, trades: 0 };
      cur.netPnl = round2(cur.netPnl + t.netPnl); cur.trades += 1; monthly.set(m, cur);
    }
    const strategies = new Set<string>();
    for (const rr of myRecs) if (rr.strategy) strategies.add(rr.strategy);
    for (const t of executedTrades) if (t.strategy) strategies.add(t.strategy);

    return {
      role, name: roleName(role), department: deptFor(role),
      assignedStrategies: [...strategies].sort(),
      recommendations: {
        total: myRecs.length, proposed: proposedRecs.length, approved: approvedRecs.length, rejected: rejectedRecs.length,
        otherStatus: myRecs.length - proposedRecs.length - approvedRecs.length - rejectedRecs.length,
        approvalRatePct: myRecs.length ? round2((approvedRecs.length / myRecs.length) * 100) : null,
        executionRatePct: approvedRecs.length ? round2((approvedRecs.filter((rr) => tradeRows.some((t) => t.recId === rr.r.id)).length / approvedRecs.length) * 100) : null,
      },
      executedTrades: {
        asTradingAgent: myExecutedAsTradingAgent.length, viaRecommendations: myExecutedViaRecs.length, total: executedTrades.length,
        winning: winning.length, losing: losing.length,
        winRatePct: executedTrades.length ? round2((winning.length / executedTrades.length) * 100) : null,
        grossPnl, netPnl,
        avgReturnPct: executedTrades.length ? round2(executedTrades.reduce((s, t) => s + (t.returnPct ?? 0), 0) / executedTrades.length) : null,
        monthly: [...monthly.values()].sort((a, b) => a.month.localeCompare(b.month)),
      },
      risk: {
        rejectedRiskGatewayRequests: myRejections.length + myRiskBlocks.length,
        capitalRejections: myRejections.length, riskGatewayBlocks: myRiskBlocks.length,
        rejectionCodes: [...new Set([...myRejections.map((r) => r.code)])],
      },
      researchAccuracy: {
        resolvedPredictions: resolved, hits, misses, flatOk,
        accuracyPct: resolved ? round2(((hits + flatOk) / resolved) * 100) : null,
        directionAccuracyPct: hits + misses ? round2((hits / (hits + misses)) * 100) : null,
        note: resolved === 0 ? "No resolved predictions for this agent yet." : "Resolved AgentPrediction rows for this agent (HIT + FLAT_OK counted as accurate).",
      },
      confidenceCalibration: {
        scoredPredictions: calib.length, avgConfidenceOnHitsPct: avgConfHits, avgConfidenceOnMissesPct: avgConfMisses,
        brierScore: brier,
        note: brier == null ? "No resolved directional predictions to calibrate." : "Brier score = mean((confidence − outcome)²) over resolved directional predictions; lower is better; 0.25 is the base rate of an uninformed 50/50 forecaster.",
      },
      note: myRecs.length === 0 && executedTrades.length === 0 ? "No recommendations or traceable executed trades for this agent." : null,
    };
  });

  const attributableTrades = tradeRows.filter((t) => t.tradingAgent !== "UNATTRIBUTED").length;
  const unattributed = tradeRows.filter((t) => t.tradingAgent === "UNATTRIBUTED");
  return {
    agents,
    attribution: {
      rules: [
        "Executed-trade performance is credited to the trading agent only when a traceable link exists: TradePlan.decidedBy (AGENT:<role>) linked by orderId or recommendationId; or the paper order's recommendation; or CEO-requested orders (CHIEF_TRADING_AGENT).",
        "Research/recommendation performance is credited to agents listed in Recommendation.payloadJson.agents_participated and is reported separately from executed-trade performance.",
        "Trades with no recommendation and no TradePlan are labelled UNATTRIBUTED and are never credited to any agent.",
      ],
      totalClosedTrades: tradeRows.length, attributableTrades, unattributedTrades: unattributed.length,
      unattributedNetPnl: round2(unattributed.reduce((s, t) => s + t.netPnl, 0)),
    },
    note: "Recommendation performance and executed-trade performance are separate. No portfolio profit is attributed to an agent without a traceable record linking its recommendation or plan to the trade.",
  };
}

/* ─────────────────────────── overview + snapshots ─────────────────────────── */

export async function capturePortfolioSnapshot(opts: { key?: string; actor?: string } = {}) {
  const overview = await getPortfolioOverview();
  const now = new Date();
  const dayLabel = istDayKey(now);
  const idemKey = opts.key ? `snap:${opts.key}` : null;
  try {
    const row = await db.bossPortfolioSnapshot.create({
      data: {
        ts: now, dayLabel, env: "PAPER",
        allocated: overview.capital.allocatedCapital, cash: overview.capital.availableCash,
        reserved: overview.capital.reservedCapital, invested: overview.capital.investedCapital,
        marketValue: overview.totals.positionsMarketValue, portfolioValue: overview.totals.portfolioValue,
        realizedGross: overview.totals.realizedGross, charges: overview.totals.totalCharges,
        unrealizedPnl: overview.totals.unrealizedPnl, openPositions: overview.counts.openPositions,
        dataJson: JSON.stringify({
          accountId: overview.account.id, netPnl: overview.totals.netPnl, todayPnl: overview.totals.todayPnl,
          utilizationPct: overview.capital.capitalUtilizationPct, positions: overview.positions.map((p) => ({ symbol: p.symbol, qty: p.qty, last: p.lastPrice, unrealizedPnl: p.unrealizedPnl })),
        }),
        idemKey,
      },
    });
    const ev = await appendFinancialEvent({
      idemKey: `snapshot:${row.id}`, env: "PAPER", eventType: "UNREALIZED_SNAPSHOT",
      amount: overview.totals.unrealizedPnl, actor: opts.actor ?? "SYSTEM",
      refType: "BossPortfolioSnapshot", refId: row.id,
      reason: `Portfolio snapshot ${dayLabel}: value ₹${overview.totals.portfolioValue.toFixed(2)}, unrealized ₹${overview.totals.unrealizedPnl.toFixed(2)}`,
      metadata: { dayLabel, portfolioValue: overview.totals.portfolioValue, unrealizedPnl: overview.totals.unrealizedPnl, openPositions: overview.counts.openPositions },
    });
    return {
      snapshot: {
        id: row.id, ts: row.ts.toISOString(), dayLabel: row.dayLabel, env: row.env, allocated: row.allocated, cash: row.cash,
        reserved: row.reserved, invested: row.invested, marketValue: row.marketValue, portfolioValue: row.portfolioValue,
        realizedGross: row.realizedGross, charges: row.charges, unrealizedPnl: row.unrealizedPnl, openPositions: row.openPositions,
      },
      eventId: ev.event?.id ?? null, duplicate: false,
    };
  } catch (e: any) {
    if (e?.code === "P2002" && idemKey) {
      const existing = await db.bossPortfolioSnapshot.findUnique({ where: { idemKey } });
      return { snapshot: existing, eventId: null, duplicate: true };
    }
    throw e;
  }
}

export async function getCommandCenterOverview() {
  const [overview, env, controls, openAlerts, alertCount, reports, latestSnapshot] = await Promise.all([
    getPortfolioOverview(),
    getEnvironmentBlocks(),
    db.bossControl.findMany({ where: { paused: true }, orderBy: { updatedAt: "desc" } }),
    db.bossAlert.findMany({ where: { status: "OPEN" }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.bossAlert.count({ where: { status: "OPEN" } }),
    db.bossFinancialReport.findMany({ orderBy: { generatedAt: "desc" }, take: 10, select: { id: true, kind: true, dayKey: true, title: true, generatedAt: true, telegramStatus: true } }),
    db.bossPortfolioSnapshot.findFirst({ where: { env: "PAPER" }, orderBy: { ts: "desc" } }),
  ]);
  const riskCfg = await db.riskConfig.findUnique({ where: { id: "default" } });
  return {
    generatedAt: new Date().toISOString(),
    dataLabel: overview.dataLabel,
    overview,
    environments: env,
    risk: {
      killSwitch: riskCfg?.killSwitch ?? false, killSwitchReason: riskCfg?.killSwitchReason ?? null,
      tradingEnabled: riskCfg?.tradingEnabled ?? true,
      dailyLossLimitPct: riskCfg?.dailyLossLimitPct ?? null, weeklyDdLimitPct: riskCfg?.weeklyDdLimitPct ?? null,
      maxOpenPositions: riskCfg?.maxOpenPositions ?? null, maxDailyOrders: riskCfg?.maxDailyOrders ?? null,
      utilizationPct: overview.capital.capitalUtilizationPct,
      limitsBreached: [
        ...(overview.capital.availableCash < -0.01 ? ["AVAILABLE_CAPITAL_NEGATIVE"] : []),
        ...(overview.capital.grossExposure > overview.capital.allocatedCapital + 0.01 ? ["GROSS_EXPOSURE_ABOVE_ALLOCATED"] : []),
        ...(overview.capital.capitalUtilizationPct > 100 ? ["UTILIZATION_ABOVE_100PCT"] : []),
      ],
    },
    controls: {
      paused: controls.map((c) => ({ scope: c.scope, target: c.target, reason: c.reason, updatedAt: c.updatedAt.toISOString(), updatedBy: c.updatedBy })),
      tradingPaused: controls.some((c) => c.scope === "TRADING"),
    },
    alerts: { openCount: alertCount, recent: openAlerts.map((a) => ({ id: a.id, type: a.type, severity: a.severity, title: a.title, message: a.message, createdAt: a.createdAt.toISOString(), status: a.status })) },
    reports,
    latestSnapshot: latestSnapshot ? { id: latestSnapshot.id, ts: latestSnapshot.ts.toISOString(), dayLabel: latestSnapshot.dayLabel, portfolioValue: latestSnapshot.portfolioValue } : null,
    questions: {
      "How much capital does Alpha OS have?": overview.capital.allocatedCapital,
      "How much money is currently invested?": overview.capital.investedCapital,
      "What is the available balance?": overview.capital.availableCash,
      "What is today's profit or loss?": overview.totals.todayPnl,
      "What is the total realized profit?": overview.totals.realizedGross,
      "What is the current unrealized profit or loss?": overview.totals.unrealizedPnl,
      "Which assets are held?": overview.positions.map((p) => p.symbol),
      "Which positions are open?": overview.positions.map((p) => ({ symbol: p.symbol, qty: p.qty })),
      "Which trades made money?": "See P&L Intelligence → winning trades, or the trade ledger filter result=WIN",
      "Which trades lost money?": "See P&L Intelligence → losing trades, or the trade ledger filter result=LOSS",
      "Which strategies are profitable?": "See P&L Intelligence → breakdowns.byStrategy",
      "Which agents are performing well?": "See Agent Performance (traceable executed trades and recommendations)",
      "Which agents are producing losses?": "See Agent Performance (net P&L below zero with traceable trades)",
      "How much has been paid in trading charges?": overview.totals.totalCharges,
      "What is the current portfolio risk?": { utilizationPct: overview.capital.capitalUtilizationPct, grossExposure: overview.capital.grossExposure, allocated: overview.capital.allocatedCapital, openPositions: overview.counts.openPositions },
      "Has any capital or risk limit been violated?": "See risk.limitsBreached and Ledger reconciliation (POST reconcile)",
    },
    note: "All answers are derived from stored records (capital ledger, paper orders, positions, trades, snapshots). Paper trading only. Environments are never combined.",
  };
}
