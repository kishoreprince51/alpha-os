/**
 * TRADE EXPERIENCE MEMORY ENGINE — Layer A.
 *
 * Builds the permanent Trade Experience Record for one closed paper trade from
 * records that ALREADY exist in Project Alpha:
 *   PaperTrade (outcome), PaperOrder (execution), TradePlan (decision document
 *   and entry-time evidence), TradeEvent (management timeline), TradeReview
 *   (independent post-trade analysis), CommitteeMessage (agent reviews),
 *   PriceBar (point-in-time indicators + MAE/MFE window).
 *
 * Two invariants:
 *   1. EXACTLY ONCE — TradeExperience.tradeId is UNIQUE; a duplicate closure
 *      or a retried worker returns the existing experience, never a second one.
 *   2. IMMUTABILITY — the decision-time snapshot is written once. Later
 *      corrections are append-only TradeExperienceEvent rows; entry features
 *      are computed ONLY from bars timestamped at or before the entry, never
 *      from today's data.
 */
import "server-only";
import { db } from "@/lib/db";
import { runEngine } from "@/lib/engine";
import { getBars } from "@/lib/prices";
import { audit } from "@/lib/audit";
import { accountKeyOf } from "@/lib/paper-orders";
import {
  expectedShortfall, gradeOf, percentile, processScore, quadrantOf, rMultipleOf,
  type ProcessFlag,
} from "./labels";

export const EXPERIENCE_SCHEMA_VERSION = "1.0";
export type Eligibility =
  | { eligible: true }
  | { eligible: false; reason: string; detail?: string };

function jp<T>(s: string | null | undefined, fb: T): T {
  try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; }
}

function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
}

/**
 * Reconciliation guard (§3): a position that is still open, or a trade row
 * without a positive quantity/exit price, is NOT a fully reconciled trade.
 * A partial exit therefore never becomes a learned trade while the position
 * remains open.
 */
export async function checkEligibility(tradeId: string): Promise<Eligibility & { trade?: any }> {
  const trade = await db.paperTrade.findUnique({ where: { id: tradeId } });
  if (!trade) return { eligible: false, reason: "TRADE_NOT_FOUND" };
  if (!(trade.qty > 0)) return { eligible: false, reason: "INVALID_QTY" };
  if (!(trade.exitPrice > 0) || !(trade.entryPrice > 0)) return { eligible: false, reason: "INVALID_PRICE" };
  if (!trade.exitAt || !trade.entryAt) return { eligible: false, reason: "MISSING_TIMESTAMPS" };
  if (trade.exitAt < trade.entryAt) return { eligible: false, reason: "EXIT_BEFORE_ENTRY" };

  const pos = await db.paperPosition.findUnique({
    where: { accountKey_instrumentId: { accountKey: accountKeyOf(trade.accountId), instrumentId: trade.instrumentId } },
  }).catch(() => null);
  if (pos && pos.netQty !== 0) {
    return { eligible: false, reason: "POSITION_STILL_OPEN",
             detail: `position ${pos.id} still holds ${pos.netQty} units — partial/temporary close, not a completed trade` };
  }

  // The instrument must exist for a durable, attributed record.
  const inst = await db.instrument.findUnique({ where: { id: trade.instrumentId } });
  if (!inst) return { eligible: false, reason: "INSTRUMENT_MISSING" };
  return { eligible: true, trade };
}

async function marketBreadthAt(ts: Date): Promise<number | null> {
  // % of active equities whose last close (at or before ts) is above their
  // 50-bar SMA. Bounded work, point-in-time, and honest when unavailable.
  try {
    const instruments = await db.instrument.findMany({
      where: { segment: "EQ", isActive: true }, select: { id: true }, take: 60,
    });
    if (instruments.length < 10) return null;
    let above = 0, counted = 0;
    for (const inst of instruments) {
      const bars = await db.priceBar.findMany({
        where: { instrumentId: inst.id, timeframe: "1d", ts: { lte: ts }, source: "MOCK" },
        orderBy: { ts: "desc" }, take: 50,
      });
      if (bars.length < 50) continue;
      const closes = bars.map((b) => b.close);
      const last = closes[0];
      const sma = closes.reduce((a, b) => a + b, 0) / closes.length;
      counted++;
      if (last > sma) above++;
    }
    return counted >= 10 ? Math.round((above / counted) * 1000) / 1000 : null;
  } catch {
    return null;
  }
}

function deriveRegime(planDoc: any, regimeOut: any): string | null {
  return planDoc?.stages?.market_analysis?.regime?.regime
    ?? planDoc?.stages?.market_analysis?.context?.regime
    ?? planDoc?.regime?.regime
    ?? regimeOut?.regime
    ?? null;
}

export type BuildResult = {
  preTrade: Record<string, any>;
  execution: Record<string, any>;
  management: Record<string, any>;
  outcome: Record<string, any>;
  labels: Record<string, any>;
  completeness: number;
  strategy: string | null;
  setup: string | null;
  regime: string | null;
};

/** Compute the immutable experience payload. Never writes. */
export async function buildExperienceRecord(tradeId: string): Promise<BuildResult | { error: string; detail?: string }> {
  const trade = await db.paperTrade.findUnique({ where: { id: tradeId } });
  if (!trade) return { error: "TRADE_NOT_FOUND" };
  const inst = await db.instrument.findUnique({ where: { id: trade.instrumentId } });
  if (!inst) return { error: "INSTRUMENT_MISSING" };

  const entryOrder = trade.orderId
    ? await db.paperOrder.findUnique({ where: { id: trade.orderId } }).catch(() => null)
    : null;
  const plan = await db.tradePlan.findFirst({
    where: {
      OR: [
        ...(trade.orderId ? [{ orderId: trade.orderId }] : []),
        ...(trade.recommendationId ? [{ recommendationId: trade.recommendationId }] : []),
        { instrumentId: trade.instrumentId, decidedAt: { lte: trade.entryAt } },
      ],
    },
    orderBy: { decidedAt: "desc" },
  }).catch(() => null);
  const planDoc = jp<any>(plan?.planJson, {});
  const riskPlan = jp<any>(entryOrder?.riskPlanJson, {});
  const review = await db.tradeReview.findFirst({ where: { tradeId }, orderBy: { createdAt: "desc" } }).catch(() => null);
  const reviewMetrics = jp<any>(review?.metricsJson, {});
  const reviewFlags = jp<ProcessFlag[]>(review?.flagsJson, []);
  const events = await db.tradeEvent.findMany({
    where: {
      OR: [
        ...(trade.orderId ? [{ orderId: trade.orderId }] : []),
        ...(plan ? [{ planId: plan.id }] : []),
      ],
      ts: { gte: trade.entryAt, lte: trade.exitAt },
    },
    orderBy: { ts: "asc" },
  }).catch(() => []);

  // ── point-in-time price context: ONLY bars at or before the entry ──
  const allBars = await getBars(trade.instrumentId, "1d", 500, "RESEARCH").catch(() => []);
  const entryBars = allBars.filter((b) => new Date(b.ts) <= trade.entryAt);
  const windowBars = allBars.filter((b) => new Date(b.ts) >= trade.entryAt && new Date(b.ts) <= trade.exitAt);
  let snap: any = null;
  try {
    if (entryBars.length >= 60) {
      snap = await runEngine<any>("indicators", { bars: entryBars, timeframe: "1d" }, 30_000);
      snap = snap?.snapshot ?? null;
    }
  } catch { snap = null; }

  let regimeOut: any = null;
  let indexRet60: number | null = null;
  try {
    const nifty = await db.instrument.findFirst({ where: { isIndex: true, symbol: "NIFTY50" } })
      ?? await db.instrument.findFirst({ where: { isIndex: true } });
    if (nifty) {
      const idx = (await getBars(nifty.id, "1d", 400, "RESEARCH"))
        .filter((b) => new Date(b.ts) <= trade.entryAt);
      if (idx.length >= 60) {
        regimeOut = await runEngine<any>("regime.classify", { index_bars: idx }, 20_000).catch(() => null);
        const s = await runEngine<any>("indicators", { bars: idx, timeframe: "1d" }, 20_000).catch(() => null);
        indexRet60 = num(s?.snapshot?.ret_60d);
      }
    }
  } catch { /* null regime is honest */ }

  const breadth = await marketBreadthAt(trade.entryAt);
  const atr14 = num(snap?.atr14);
  const close = num(snap?.close) ?? trade.entryPrice;
  const entry = trade.entryPrice;
  const stop = num(plan?.stopPrice) ?? num(entryOrder?.stopLossPrice);
  const vwap = num(snap?.vwap);
  const ret60 = num(snap?.ret_60d);
  const direction = trade.side === "SHORT" ? "SHORT" : "LONG";
  const entrySide = trade.side === "SHORT" ? "SELL" : "BUY";
  const strategy = (trade.strategy && !/^paper office trade$/i.test(trade.strategy) ? trade.strategy : null)
    ?? plan?.strategy ?? null;
  const setup = plan?.method ?? planDoc?.trade_plan?.method ?? null;
  const regime = deriveRegime(planDoc, regimeOut);

  const features: Record<string, number | string | null> = {
    atr_pct: num(snap?.atr_pct),
    adx: num(snap?.adx14),
    rsi: num(snap?.rsi14),
    macd_hist: num(snap?.macd?.hist),
    vwap_distance_pct: vwap ? Math.round(((close - vwap) / vwap) * 100000) / 1000 : null,
    volume_ratio: num(snap?.vol_ratio_20),
    breadth,
    relative_strength: ret60 != null && indexRet60 != null ? Math.round((ret60 - indexRet60) * 1000) / 1000 : null,
    spread_bps: num(riskPlan?.data_labels?.spread_bps) ?? null,
    adv_log: num(riskPlan?.liquidity?.adv_value) ? Math.round(Math.log10(num(riskPlan?.liquidity?.adv_value)!) * 1000) / 1000 : null,
    volatility_pct: num(snap?.bb?.width_pct),
    iv: null,        // equity trades carry no option IV; never fabricated
    oi_change: null, // same
    rr_planned: num(plan?.rewardRisk),
    risk_fraction_pct: num(planDoc?.sizing?.risk_fraction_pct) ?? null,
    stop_distance_atr: atr14 && stop ? Math.round((Math.abs(entry - stop) / atr14) * 1000) / 1000 : null,
    entry_vs_plan_pct: plan?.entryPrice ? Math.round(((entry - plan.entryPrice) / plan.entryPrice) * 100000) / 1000 : null,
    holding_plan_hours: num(planDoc?.time_stop_hours ?? planDoc?.max_holding_hours),
    regime,
    setup,
    strategy,
    direction,
  };
  const required = ["atr_pct", "adx", "rsi", "volume_ratio", "regime", "setup", "strategy", "direction"];
  const present = required.filter((k) => features[k] != null).length;
  const completeness = Math.round((present / required.length) * 1000) / 1000;

  // ── agent reviews actually recorded for the originating recommendation ──
  let agents: Array<{ role: string; verdict: string | null; confidence: number | null }> = [];
  if (trade.recommendationId) {
    const rec = await db.recommendation.findUnique({ where: { id: trade.recommendationId } }).catch(() => null);
    if (rec?.sessionId) {
      const msgs = await db.committeeMessage.findMany({ where: { sessionId: rec.sessionId }, orderBy: { seq: "asc" } });
      agents = msgs.map((m) => ({ role: m.agentRole, verdict: m.verdict, confidence: m.confidence }));
    }
  }

  const preTrade = {
    schema: EXPERIENCE_SCHEMA_VERSION,
    snapshot_at: (plan?.decidedAt ?? trade.entryAt).toISOString(),
    captured_before_entry: plan ? plan.decidedAt <= trade.entryAt : false,
    trade_id: trade.id,
    account_key: accountKeyOf(trade.accountId),
    account_id: trade.accountId,
    instrument: {
      symbol: inst.symbol, exchange: inst.exchange, sector: inst.sector,
      instrument_type: inst.productType ?? "EQ", lot_size: inst.lotSize, tick_size: inst.tickSize,
    },
    strategy_id: strategy,
    strategy_version: planDoc?.strategy_version ?? null,
    direction,
    entry_side: entrySide,
    entry_planned_at: plan?.decidedAt?.toISOString() ?? null,
    entry_at: trade.entryAt.toISOString(),
    market_regime: regime,
    market_trend: snap?.trend_ema ?? null,
    indicators: {
      atr: atr14, atr_pct: num(snap?.atr_pct), adx: num(snap?.adx14), rsi: num(snap?.rsi14),
      macd_hist: num(snap?.macd?.hist), vwap, volume_ratio: num(snap?.vol_ratio_20),
      supertrend: snap?.supertrend ?? null, bollinger: snap?.bb ?? null,
    },
    support_resistance: snap?.swing_levels ?? null,
    volume_context: { volume: num(snap?.volume), relative: num(snap?.vol_ratio_20) },
    market_breadth: breadth,
    relative_strength: features.relative_strength,
    liquidity: {
      spread_bps: features.spread_bps, adv_value: num(riskPlan?.liquidity?.adv_value),
      source: "risk plan / simulated book — LABELED, never a real quote",
    },
    volatility: { bb_width_pct: num(snap?.bb?.width_pct) },
    options: { iv: null, open_interest: null, greeks: null,
               note: "not applicable to this equity trade — no option data is inferred" },
    news_event_context: planDoc?.stages?.market_analysis?.events ?? null,
    hypothesis: planDoc?.trade_plan?.hypothesis
      ?? planDoc?.final_decision_reason
      ?? (plan ? null : "NO DECISION PLAN — trade not generated by the decision engine"),
    setup_classification: setup,
    entry_confirmation: planDoc?.trade_plan?.confirmation ?? null,
    planned_entry: plan?.entryPrice ?? null,
    original_stop: stop,
    planned_targets: [plan?.target1, plan?.target2, plan?.target3].filter((x) => x != null),
    intended_holding_period_hours: num(planDoc?.time_stop_hours),
    risk_budget: plan?.riskAmount ?? num(planDoc?.sizing?.risk_amount),
    planned_quantity: plan?.qty ?? entryOrder?.qty ?? trade.qty,
    expected_costs: num(riskPlan?.budget?.plannedRisk) ?? null,
    expected_slippage: null,
    model_predictions: planDoc?.stages?.setup?.model ?? planDoc?.model_predictions ?? null,
    agent_recommendations: agents,
    deterministic_risk_decision: riskPlan
      ? { verdict: riskPlan.verdict, position_size: riskPlan.position_size,
          max_loss_estimate: riskPlan.max_loss_estimate,
          risk_reward_ratio: riskPlan.risk_reward_ratio,
          failed_checks: (riskPlan.checks ?? []).filter((c: any) => !c.passed).length,
          checks: riskPlan.checks ?? [] }
      : null,
    data_labels: {
      bars: "RESEARCH-gated daily bars, cut at entry timestamp",
      price: entryOrder?.refPriceSource ?? null,
      regime_source: regimeOut ? "engine regime classifier (point-in-time index bars)" : "decision plan only",
      breadth_source: breadth != null ? "point-in-time universe breadth (MOCK bars)" : "unavailable",
      completeness,
      note: "This snapshot is immutable. Corrections are append-only events.",
    },
    features,
  };

  // ── execution ──
  const history = jp<any[]>(entryOrder?.statusHistoryJson, []);
  const execution = {
    order_id: entryOrder?.id ?? null,
    broker: "PAPER_SIMULATOR",
    order_type: entryOrder?.orderType ?? null,
    product: entryOrder?.product ?? null,
    validity: entryOrder?.validity ?? null,
    requested_qty: entryOrder?.qty ?? trade.qty,
    accepted_qty: entryOrder?.qty ?? trade.qty,
    filled_qty: trade.qty,
    partial_fills: history.filter((h) => /PARTIAL/i.test(String(h?.status ?? ""))).length,
    average_fill_price: trade.entryPrice,
    reference_price: num(entryOrder?.refPrice),
    reference_source: entryOrder?.refPriceSource ?? null,
    slippage_rs: trade.slippageRs ?? 0,
    slippage_bps: trade.entryPrice && trade.qty && trade.slippageRs
      ? Math.round((trade.slippageRs / (trade.entryPrice * trade.qty)) * 10000 * 10) / 10 : null,
    fees: trade.charges ?? 0,
    spread_cost: num(riskPlan?.spread_cost) ?? null,
    rejections: history.filter((h) => /REJECT/i.test(String(h?.status ?? ""))).length,
    cancellations: history.filter((h) => /CANCEL/i.test(String(h?.status ?? ""))).length,
    execution_latency_ms: null, // paper simulator — no exchange latency exists to measure
    order_modifications: history.length + events.filter((e) => e.event === "STOP_UPDATE").length,
    stop_modifications: events.filter((e) => e.event === "STOP_UPDATE").map((e) => ({
      at: e.ts.toISOString(), old: jp(e.oldValue, e.oldValue), new: jp(e.newValue, e.newValue),
      reason: e.reason, actor: e.actor,
    })),
    status_history: history,
    note: "SIMULATED paper execution — no broker was contacted",
  };

  // ── management ──
  const stopUpdates = events.filter((e) => e.event === "STOP_UPDATE");
  const currentStop = stopUpdates.length ? num(jp<any>(stopUpdates[stopUpdates.length - 1].newValue, null)) ?? stop : stop;
  const highest = windowBars.length ? Math.max(...windowBars.map((b) => b.h)) : trade.entryPrice;
  const lowest = windowBars.length ? Math.min(...windowBars.map((b) => b.l)) : trade.entryPrice;
  const mae = review?.mae ?? num(reviewMetrics?.mae);
  const mfe = review?.mfe ?? num(reviewMetrics?.mfe);
  const management = {
    initial_stop: stop,
    current_stop: currentStop,
    stop_modifications: stopUpdates.length,
    stop_modification_reasons: stopUpdates.map((e) => e.reason).filter(Boolean),
    target_modifications: events.filter((e) => /TARGET/i.test(e.event)).length,
    partial_exits: events.filter((e) => e.event === "PARTIAL_EXIT").length,
    position_size_changes: events.filter((e) => e.event === "ENTRY" && Number(jp<any>(e.newValue, {})?.qty ?? 0) > 0).length > 1 ? 1 : 0,
    realized_pnl: trade.pnl,
    unrealized_pnl_at_close: 0,
    mae, mfe,
    highest_favorable_price: highest,
    lowest_adverse_price: lowest,
    holding_duration_hours: Math.round(((trade.exitAt.getTime() - trade.entryAt.getTime()) / 3600000) * 100) / 100,
    risk_limit_events: events.filter((e) => /RISK_BLOCKED|RISK_LIMIT/i.test(e.event)).length,
    market_regime_changes: null,
    thesis_invalidated: ["RULE_EXIT", "REGIME_EXIT", "THESIS_EXIT"].includes(String(trade.exitReason)),
    timeline: events.map((e) => ({ at: e.ts.toISOString(), event: e.event, actor: e.actor, reason: e.reason })),
  };

  // ── outcome ──
  const dir = direction === "LONG" ? 1 : -1;
  const gross = (trade.exitPrice - trade.entryPrice) * trade.qty * dir;
  const net = trade.pnl;
  const initialRisk = stop ? Math.abs(trade.entryPrice - stop) * trade.qty : null;
  const flags: ProcessFlag[] = [...reviewFlags];
  if (!plan) flags.push({ code: "NO_PLAN", detail: "no TradePlan exists for this trade" });
  if (!stop) flags.push({ code: "MISSING_PLANNED_STOP", detail: "no authorized initial stop recorded" });
  const process = processScore(flags, { hasPlan: !!plan });
  const netPositive = net > 0;
  const quadrant = quadrantOf(process >= 0.7, netPositive);
  const rm = rMultipleOf(net, trade.entryPrice, stop, trade.qty);
  const outcome = {
    exit_at: trade.exitAt.toISOString(),
    exit_reason: trade.exitReason,
    exit_price: trade.exitPrice,
    gross_pnl: Math.round(gross * 100) / 100,
    total_costs: trade.charges ?? 0,
    net_pnl: Math.round(net * 100) / 100,
    initial_risk: initialRisk != null ? Math.round(initialRisk * 100) / 100 : null,
    realized_r_multiple: rm,
    mae: mae ?? null,
    mfe: mfe ?? null,
    planned_vs_actual: {
      planned_entry: plan?.entryPrice ?? null, actual_entry: trade.entryPrice,
      planned_stop: stop, exit_price: trade.exitPrice,
      planned_qty: plan?.qty ?? null, actual_qty: trade.qty,
      entry_deviation_pct: plan?.entryPrice ? Math.round(((trade.entryPrice - plan.entryPrice) / plan.entryPrice) * 100000) / 1000 : null,
    },
    rule_violations: flags,
    process_score: process,
    process_quality: process >= 0.7 ? "GOOD" : "POOR",
    trade_quality_grade: gradeOf(process, rm),
    strategy_attribution: strategy ?? "UNATTRIBUTED",
    exit_quality: review?.exitQuality ?? null,
    entry_quality: review?.entryQuality ?? null,
    learning_review_id: review?.id ?? null,
  };

  const rValues = rm != null ? [rm] : [];
  const labels = {
    net_positive: netPositive ? 1 : 0,
    r_multiple: rm,
    mae, mfe,
    mae_r: initialRisk && mae != null ? Math.round((mae / initialRisk) * 1000) / 1000 : null,
    mfe_r: initialRisk && mfe != null ? Math.round((mfe / initialRisk) * 1000) / 1000 : null,
    target_before_stop: ["TARGET", "TRAILING_STOP", "RULE_EXIT"].includes(String(trade.exitReason)) && (rm ?? 0) > 0 ? 1
      : ["STOP", "GAP_STOP"].includes(String(trade.exitReason)) ? 0 : null,
    holding_hours: Math.round(((trade.exitAt.getTime() - trade.entryAt.getTime()) / 3600000) * 100) / 100,
    net_pnl: Math.round(net * 100) / 100,
    process_score: process,
    quadrant,
    exit_reason: trade.exitReason,
    mae_percentiles_note: "single-trade distribution stats are computed across the dataset, not here",
    expected_shortfall_single_trade: expectedShortfall(rValues),
    r_percentiles_single_trade: [percentile(rValues, 50)],
  };

  return { preTrade, execution, management, outcome, labels, completeness,
           strategy, setup, regime };
}

export type SaveResult =
  | { status: "CREATED" | "EXISTING"; experienceId: string }
  | { status: "INELIGIBLE"; reason: string; detail?: string }
  | { status: "ERROR"; error: string; detail?: string };

/**
 * Persist the experience exactly once. A concurrent/retried writer loses the
 * unique-tradeId race and receives the existing row instead of duplicating it.
 */
export async function saveExperience(tradeId: string, opts: { pipelineRunId?: string } = {}): Promise<SaveResult> {
  const existing = await db.tradeExperience.findUnique({ where: { tradeId } }).catch(() => null);
  if (existing) return { status: "EXISTING", experienceId: existing.id };

  const elig = await checkEligibility(tradeId);
  if (!elig.eligible) return { status: "INELIGIBLE", reason: elig.reason, detail: (elig as any).detail };
  const trade = (elig as any).trade;
  const built = await buildExperienceRecord(tradeId);
  if ("error" in built) return { status: "ERROR", error: built.error, detail: built.detail };

  try {
    const created = await db.tradeExperience.create({
      data: {
        tradeId,
        accountKey: accountKeyOf(trade.accountId),
        instrumentId: trade.instrumentId,
        symbol: (await db.instrument.findUnique({ where: { id: trade.instrumentId } }))?.symbol ?? "UNKNOWN",
        strategy: built.strategy,
        setup: built.setup,
        direction: trade.side,
        regime: built.regime,
        entryAt: trade.entryAt,
        exitAt: trade.exitAt,
        status: "SAVED",
        completeness: built.completeness,
        schemaVersion: EXPERIENCE_SCHEMA_VERSION,
        preTradeJson: JSON.stringify(built.preTrade),
        executionJson: JSON.stringify(built.execution),
        managementJson: JSON.stringify(built.management),
        outcomeJson: JSON.stringify(built.outcome),
        labelsJson: JSON.stringify(built.labels),
        quadrant: built.labels.quadrant as string,
        pipelineRunId: opts.pipelineRunId ?? null,
        reconciledAt: new Date(),
        events: {
          create: {
            kind: "CREATED", actor: "TRADE_LEARNING_ENGINE",
            detail: `experience captured from reconciled trade ${tradeId}`,
            payloadJson: JSON.stringify({ completeness: built.completeness, schema: EXPERIENCE_SCHEMA_VERSION }),
          },
        },
      },
    });
    await audit("AGENT:TRADE_LEARNING_REVIEWER", "TRADE_EXPERIENCE_SAVED", "TradeExperience", created.id,
      `${tradeId}: experience captured (completeness ${built.completeness})`, { tradeId, quadrant: built.labels.quadrant });
    return { status: "CREATED", experienceId: created.id };
  } catch (e: any) {
    if (e?.code === "P2002") {
      const row = await db.tradeExperience.findUnique({ where: { tradeId } });
      return { status: "EXISTING", experienceId: row!.id };
    }
    return { status: "ERROR", error: "SAVE_FAILED", detail: String(e?.message ?? e).slice(0, 300) };
  }
}

/** Append-only correction. Original snapshots are NEVER rewritten. */
export async function appendCorrection(experienceId: string, actor: string, detail: string, payload: unknown = {}) {
  const exp = await db.tradeExperience.findUnique({ where: { id: experienceId } });
  if (!exp) throw new Error("EXPERIENCE_NOT_FOUND");
  await db.tradeExperienceEvent.create({
    data: { experienceId, kind: "CORRECTION", actor, detail: detail.slice(0, 500), payloadJson: JSON.stringify(payload) },
  });
  await audit(actor, "TRADE_EXPERIENCE_CORRECTION", "TradeExperience", experienceId,
    `append-only correction: ${detail.slice(0, 200)}`, { payload });
  return { ok: true };
}

export async function getExperience(experienceId: string) {
  const row = await db.tradeExperience.findUnique({
    where: { id: experienceId }, include: { events: { orderBy: { ts: "asc" } } },
  });
  if (!row) return null;
  return {
    ...row,
    preTrade: jp(row.preTradeJson, {}), execution: jp(row.executionJson, {}),
    management: jp(row.managementJson, {}), outcome: jp(row.outcomeJson, {}),
    labels: jp(row.labelsJson, {}), review: jp(row.reviewJson, null),
  };
}

/** Dataset-shaped row consumed by the Python research kernel. */
export function toDatasetRow(exp: {
  tradeId: string; accountKey: string; entryAt: Date; exitAt: Date;
  preTradeJson: string; outcomeJson: string; labelsJson: string;
}) {
  const pre = jp<any>(exp.preTradeJson, {});
  const outcome = jp<any>(exp.outcomeJson, {});
  const labels = jp<any>(exp.labelsJson, {});
  return {
    trade_id: exp.tradeId,
    account_key: exp.accountKey,
    entry_at: exp.entryAt.toISOString(),
    exit_at: exp.exitAt.toISOString(),
    pre_trade: { snapshot_at: pre.snapshot_at, features: pre.features ?? {} },
    outcome: { net_pnl: outcome.net_pnl, r_multiple: outcome.realized_r_multiple,
               mae: outcome.mae, mfe: outcome.mfe, exit_reason: outcome.exit_reason,
               initial_risk: outcome.initial_risk },
    labels,
  };
}
