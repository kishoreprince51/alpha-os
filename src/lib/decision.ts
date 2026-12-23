/**
 * SENIOR TRADER DECISION BRIDGE — TypeScript side of the decision engine.
 *
 * Assembles authorized, labeled inputs from the office database and calls the
 * deterministic Python decision engine (`decision.*` CLI commands). This layer
 * OWNS NOTHING: it never computes risk numbers itself — every figure shown to
 * users/agents comes from the engine, and every persistence here is audited.
 *
 * Guarantees carried over from the office architecture:
 *  - data permissions are enforced centrally (entitlements service, purpose
 *    RESEARCH for context bars, ORDER_PRICING for reference prices);
 *  - stale/unauthorized data → NO_TRADE (fail-closed), never a guessed plan;
 *  - stop modifications NEVER widen (engine rule R2) and always append a
 *    TradeEvent to the audit timeline;
 *  - mandatory risk exits are produced by the engine and are not overridable
 *    by any agent role (master prompt §17).
 */
import "server-only";
import { db } from "@/lib/db";
import { getCapitalSnapshotForAgent, checkCapitalOrder } from "@/lib/capital";
import { runEngine } from "@/lib/engine";
import { getLastLabeledPrice, getBars } from "@/lib/prices";
import { getRiskConfig, computeAccountState, configToEngine } from "@/lib/risklib";
import { getActiveAccount, activeScope, scopeWhere } from "@/lib/paper-accounts";
import { accountKeyOf } from "@/lib/paper-orders";
import { audit } from "@/lib/audit";

/** Simulated book around a labeled price (paper mode has no real order book;
 * the spread tier model from the engine is applied symmetrically and LABELED —
 * never presented as a real quote). */
function simulatedBook(price: number) {
  const half = price * (6.0 / 2 / 1e4); // 6 bps spread (NORMAL tier)
  return { bid: price - half, ask: price + half, simulated: true };
}

export type DecisionOutcome = {
  verdict: string;
  reasonCode?: string | null;
  reason?: string | null;
  data: Record<string, unknown>;
};

/** Full senior-trader decision for one symbol, assembled from office data. */
export async function evaluateDecision(symbol: string, opts: {
  strategy?: string;
  policy?: Record<string, unknown>;
  decidedBy?: string;
  recommendationId?: string;
  persist?: boolean;
} = {}): Promise<DecisionOutcome> {
  const inst = await db.instrument.findUnique({ where: { symbol } });
  if (!inst) throw new Error(`INSTRUMENT_NOT_FOUND: ${symbol}`);

  const cfg = await getRiskConfig();
  const acct = await computeAccountState();

  // ── CAPITAL CONSTITUTION §20: the Chief Trading Agent receives the current
  // Boss-assigned capital BEFORE generating candidates. If no trade fits, the
  // only correct decision is WAIT — INSUFFICIENT ALLOCATED CAPITAL. ──
  const capital = await getCapitalSnapshotForAgent("PAPER");
  if (!capital.canTrade) {
    const reason = "WAIT — INSUFFICIENT ALLOCATED CAPITAL";
    const detail = capital.available
      ? `Boss-assigned budget ${capital.formatted.assigned}; available ${capital.formatted.available}${capital.emergencyLocked ? "; emergency trading lock is engaged" : ""}. No trade can be placed until Boss allocates sufficient capital in Capital Management.`
      : "Capital account is unavailable — failing closed.";
    if (opts.persist !== false) {
      const created = await db.tradePlan.create({
        data: {
          instrumentId: inst.id, accountId: acct.accountId, recommendationId: opts.recommendationId ?? null,
          symbol, strategy: opts.strategy ?? null, direction: "LONG", verdict: "NO_TRADE",
          noTradeReason: "INSUFFICIENT_ALLOCATED_CAPITAL", noTradeDetail: `${reason} — ${detail}`,
          planJson: JSON.stringify({ verdict: "NO_TRADE", reason_code: "INSUFFICIENT_ALLOCATED_CAPITAL", reason: `${reason} — ${detail}`, capital }),
          evidenceJson: JSON.stringify({ capital: capital.formatted }),
          decidedBy: opts.decidedBy ?? "SENIOR_TRADER", status: "NO_TRADE",
        },
      });
      await db.tradeEvent.create({
        data: {
          planId: created.id, instrumentId: inst.id, symbol, event: "NOTE",
          actor: opts.decidedBy ?? "SENIOR_TRADER", reason: `${reason} — ${detail}`,
          metadataJson: JSON.stringify({ verdict: "NO_TRADE", reason_code: "INSUFFICIENT_ALLOCATED_CAPITAL", capital: capital.formatted }),
        },
      });
      await audit(opts.decidedBy ?? "SENIOR_TRADER", "DECISION_EVALUATED", "TradePlan", created.id,
        `${symbol}: NO_TRADE (INSUFFICIENT_ALLOCATED_CAPITAL)`, { capital: capital.formatted });
      return { verdict: "NO_TRADE", reasonCode: "INSUFFICIENT_ALLOCATED_CAPITAL", reason: `${reason} — ${detail}`, data: { planId: created.id, capital } };
    }
    return { verdict: "NO_TRADE", reasonCode: "INSUFFICIENT_ALLOCATED_CAPITAL", reason: `${reason} — ${detail}`, data: { capital } };
  }

  const lp = await getLastLabeledPrice(inst.id);
  if (!lp) {
    return { verdict: "NO_TRADE", reasonCode: "DATA_MISSING",
             reason: "no labeled ORDER_PRICING price for this instrument (entitlement service)", data: {} };
  }

  // Context bars require the RESEARCH purpose — the entitlement service
  // withholds unauthorized sources per row (fail-closed, audited).
  const bars = await getBars(inst.id, "1d", 260, "RESEARCH");
  // Liquidity inputs computed from the SAME labeled bars (research-gated):
  // ADV over the last 20 closed bars — real office data, never an optimistic
  // default. If volume data is missing/zero the value stays null and the
  // liquidity analyzer fail-closes the entry (ADV unverifiable).
  const lastN = (n: number) => bars.slice(-n).filter((b) => Number(b.c) > 0 && Number(b.v) > 0);
  const advRows = lastN(20);
  const advComplete = advRows.length >= 15;
  const advValue = advComplete
    ? advRows.reduce((s, b) => s + Number(b.c) * Number(b.v), 0) / advRows.length
    : null;
  const advVolume = advComplete ? advRows.reduce((s, b) => s + Number(b.v), 0) / advRows.length : null;
  const recentRows = lastN(5);
  const recentVolume = recentRows.length === 5 ? recentRows.reduce((s, b) => s + Number(b.v), 0) / 5 : null;
  const lastBar = bars[bars.length - 1];
  const volumeToday = lastBar && Number(lastBar.v) > 0 ? Number(lastBar.v) : null;
  const lastBarAgeDays = lastBar ? (Date.now() - new Date(lastBar.ts).getTime()) / 86400000 : null;
  const advStale = lastBarAgeDays == null ? true : lastBarAgeDays > 7;
  let indexBars: Array<Record<string, unknown>> = [];
  const nifty = await db.instrument.findFirst({ where: { isIndex: true, symbol: { contains: "NIFTY" } } })
    ?? await db.instrument.findFirst({ where: { isIndex: true } });
  if (nifty) {
    indexBars = await getBars(nifty.id, "1d", 260, "RESEARCH");
  }

  // portfolio exposure snapshot (prices labeled per position; missing → reported)
  const scope = await activeScope();
  const positions = await db.paperPosition.findMany({ where: scopeWhere(scope), include: { instrument: true } });
  const exposurePositions: Array<Record<string, unknown>> = [];
  for (const p of positions) {
    const pPrice = p.instrumentId === inst.id ? lp.price : (await getLastLabeledPrice(p.instrumentId))?.price ?? null;
    const trail = p.trailStateJson ? JSON.parse(p.trailStateJson) : {};
    exposurePositions.push({
      symbol: p.instrument.symbol, sector: p.instrument.sector,
      strategy: "Paper office trade", correlation_group: p.instrument.sector,
      qty: p.netQty, price: pPrice, stop: trail.current_stop ?? p.stopLoss ?? null,
    });
  }
  const existingSym = exposurePositions.find((x) => x.symbol === symbol);
  const engineConfig = configToEngine(cfg);

  const payload: Record<string, unknown> = {
    symbol, strategy: opts.strategy ?? "SENIOR_TRADER_DESK",
    bars, index_bars: indexBars,
    equity: acct.equity, risk_fraction_pct: cfg.maxRiskPerTradePct,
    lot_size: inst.lotSize ?? 1, tick_size: inst.tickSize ?? 0.05,
    product: inst.productType === "EQ" ? "EQ" : inst.productType,
    sector: inst.sector, correlation_group: inst.sector,
    freeze_qty: null,
    policy: opts.policy ?? {},
    liquidity: { ...simulatedBook(lp.price), adv_value: advValue, adv_volume: advVolume,
                 volume_today: volumeToday, recent_volume: recentVolume, adv_stale: advStale,
                 trading_status: inst.tradingStatus ?? "ACTIVE",
                 freshness_minutes: Math.round((Date.now() - lp.ts.getTime()) / 60000) },
    account: { cash: acct.cash, margin: acct.cash },
    data: { fresh: !lp.stale, authorized: true,
            purpose_labels: { bars: "RESEARCH-gated", price: `${lp.source}/${lp.label}`,
                              adv: "computed from RESEARCH-gated daily bars" } },
    exposure: { positions: exposurePositions, config: engineConfig },
    existing_symbol_exposure_value: existingSym ? Math.abs(Number(existingSym.qty) * Number(existingSym.price)) : 0,
    portfolio_gross_exposure_value: exposurePositions.reduce((s, x) => s + Math.abs(Number(x.qty) * Number(x.price ?? 0)), 0),
    capital: {
      assigned: capital.assigned, available: capital.availableCapital, reserved: capital.reserved,
      invested: capital.invested, charges: capital.charges, realized: capital.realized,
      gross_exposure: capital.grossExposure, remaining_budget: capital.remainingBudget,
      max_exposure: capital.effectiveBudget ?? capital.assigned, utilization_pct: capital.utilizationPct,
      emergency_locked: capital.emergencyLocked, can_trade: capital.canTrade, formatted: capital.formatted,
      rule: "Candidates must fit within available capital including charges and slippage. Never exceed the Boss-assigned budget.",
    },
  };

  // ── LEARNED EXPERIENCE BEFORE THE DECISION (master prompt §11) ──
  // Retrieval happens BEFORE the plan is generated so the Senior Trader sees
  // comparable history while forming the thesis. It is evidence, not a veto:
  // the deterministic risk gate below remains the final authority. Retrieval
  // failure never blocks a decision and never fabricates context.
  let learningContext: Record<string, unknown> | null = null;
  try {
    const { retrieveForDecision } = await import("@/lib/learning/memory");
    const regime = indexBars.length
      ? await runEngine<any>("regime.classify", { index_bars: indexBars }, 20_000).catch(() => null)
      : null;
    learningContext = await retrieveForDecision({
      symbol,
      accountKey: accountKeyOf(acct.accountId),
      strategy: opts.strategy ?? null,
      direction: existingSym && Number(existingSym.qty) !== 0 ? (Number(existingSym.qty) > 0 ? "LONG" : "SHORT") : null,
      regime: regime?.regime ?? null,
      atrPct: null,
      rrPlanned: null,
    });
    payload.experience_context = learningContext;
  } catch { /* retrieval is advisory */ }

  const data = await runEngine<Record<string, unknown>>("decision.evaluate", payload, 60_000);
  let verdict = String(data.verdict ?? "NO_TRADE");

  // CAPITAL CONSTITUTION §20: a candidate that does not fit the assigned budget
  // is converted to WAIT — INSUFFICIENT ALLOCATED CAPITAL before it is persisted.
  if (verdict === "TRADE_CANDIDATE") {
    try {
      const plan = data as any;
      const qty = Number(plan.sizing?.qty ?? 0);
      const entry = Number(plan.trade_plan?.preferred_entry ?? lp.price);
      const side = String(plan.direction ?? "LONG").toUpperCase() === "SHORT" ? "SELL" : "BUY";
      if (!(qty > 0) || !(entry > 0)) {
        verdict = "NO_TRADE";
        (data as any).reason_code = "INSUFFICIENT_ALLOCATED_CAPITAL";
        (data as any).reason = "WAIT — INSUFFICIENT ALLOCATED CAPITAL: candidate size or entry price could not be established";
      } else {
        const capCheck = await checkCapitalOrder({
          instrumentClass: "EQUITY", symbol, side: side as "BUY" | "SELL", qty, price: entry,
          stopLossPrice: Number(plan.stop_plan?.stop_price ?? 0) || undefined,
        });
        if (!capCheck.ok) {
          verdict = "NO_TRADE";
          (data as any).reason_code = "INSUFFICIENT_ALLOCATED_CAPITAL";
          (data as any).reason = `WAIT — INSUFFICIENT ALLOCATED CAPITAL: ${capCheck.code}${capCheck.detail ? ` — ${capCheck.detail}` : ""}`;
        }
      }
    } catch (e) {
      verdict = "NO_TRADE";
      (data as any).reason_code = "INSUFFICIENT_ALLOCATED_CAPITAL";
      (data as any).reason = `WAIT — INSUFFICIENT ALLOCATED CAPITAL: capital check unavailable (${(e as Error).message})`;
    }
  }

  if (opts.persist !== false) {
    const plan = data as any;
    const tp = plan.target_plan?.targets ?? [];
    const created = await db.tradePlan.create({
      data: {
        instrumentId: inst.id, accountId: acct.accountId, recommendationId: opts.recommendationId ?? null,
        symbol, strategy: opts.strategy ?? null, method: plan.trade_plan?.method ?? null,
        direction: plan.direction ?? "LONG",
        verdict, noTradeReason: plan.reason_code ?? null, noTradeDetail: plan.reason ?? null,
        planJson: JSON.stringify(plan),
        evidenceJson: JSON.stringify({
          ...(plan.stages?.market_analysis?.context ?? {}),
          experience_context: learningContext,
          capital: capital.formatted,
        }),
        checklistJson: plan.checklist ? JSON.stringify(plan.checklist) : null,
        entryPrice: plan.trade_plan?.preferred_entry ?? null,
        stopPrice: plan.stop_plan?.stop_price ?? null,
        target1: tp[0]?.price ?? null, target2: tp[1]?.price ?? null, target3: tp[2]?.price ?? null,
        qty: plan.sizing?.qty ?? null, riskAmount: plan.sizing?.risk_amount ?? null,
        rewardRisk: plan.risk_reward?.reward_risk_ratios?.[0] ?? null,
        decidedBy: opts.decidedBy ?? "SENIOR_TRADER",
        status: verdict === "TRADE_CANDIDATE" ? "PLANNED" : "NO_TRADE",
      },
    });
    await db.tradeEvent.create({
      data: {
        planId: created.id, instrumentId: inst.id, symbol,
        event: verdict === "TRADE_CANDIDATE" ? "TRADE_CREATED" : "NOTE",
        actor: opts.decidedBy ?? "SENIOR_TRADER",
        reason: verdict === "TRADE_CANDIDATE" ? `decision candidate: ${plan.trade_plan?.method} ${plan.direction}`
                                               : `NO_TRADE: ${plan.reason_code}`,
        metadataJson: JSON.stringify({ verdict, reason_code: plan.reason_code ?? null }),
      },
    });
    await audit(opts.decidedBy ?? "SENIOR_TRADER", "DECISION_EVALUATED", "TradePlan", created.id,
      `${symbol}: ${verdict}${plan.reason_code ? ` (${plan.reason_code})` : ""}`,
      { method: plan.trade_plan?.method ?? null });
    return { verdict, reasonCode: plan.reason_code ?? null, reason: plan.reason ?? null, data: { ...plan, planId: created.id } };
  }
  return { verdict, reasonCode: (data as any).reason_code ?? null, reason: (data as any).reason ?? null, data };
}

/** Run the 20-question pre-trade checklist over an explicit proposal. */
export async function runChecklist(inputs: Record<string, unknown>, policy?: Record<string, unknown>) {
  return runEngine<Record<string, unknown>>("decision.checklist", { inputs, policy: policy ?? {} }, 30_000);
}

/** Position-sizing calculator (deterministic; same engine the desk uses). */
export async function calcSizing(input: Record<string, unknown>) {
  return runEngine<Record<string, unknown>>("decision.sizing", input, 30_000);
}

/** Append a timeline event (single place that writes TradeEvent). */
export async function recordTradeEvent(e: {
  planId?: string | null; orderId?: string | null; positionRef?: string | null;
  accountId?: string | null; instrumentId: string; symbol: string; event: string;
  actor?: string; oldValue?: unknown; newValue?: unknown; reason?: string; metadata?: unknown;
}) {
  await db.tradeEvent.create({
    data: {
      planId: e.planId ?? null, orderId: e.orderId ?? null, positionRef: e.positionRef ?? null,
      accountId: e.accountId ?? null, instrumentId: e.instrumentId, symbol: e.symbol,
      event: e.event, actor: e.actor ?? "SYSTEM",
      oldValue: e.oldValue != null ? JSON.stringify(e.oldValue) : null,
      newValue: e.newValue != null ? JSON.stringify(e.newValue) : null,
      reason: e.reason ?? null,
      metadataJson: e.metadata != null ? JSON.stringify(e.metadata) : null,
    },
  });
}

/** Stop modification through the engine's no-widening gate (safety rules R1–R8).
 * Refusals are PERSISTED as blocked TradeEvents — an attempted violation is
 * itself part of the audit trail. */
export async function modifyPositionStop(positionId: string, newStop: number,
                                         reason: string, actor = "USER") {
  const pos = await db.paperPosition.findUnique({ where: { id: positionId }, include: { instrument: true } });
  if (!pos) return { ok: false as const, error: "NO_POSITION" };
  const trail = pos.trailStateJson ? JSON.parse(pos.trailStateJson) : {};
  const current = Number(trail.current_stop ?? pos.stopLoss ?? 0);
  if (!(current > 0)) return { ok: false as const, error: "NO_CURRENT_STOP" };
  if (!Number.isFinite(newStop) || newStop <= 0) {
    return { ok: false as const, error: "INVALID_PRICE", detail: `stop must be finite positive (got ${newStop})` };
  }
  const lp = await getLastLabeledPrice(pos.instrumentId);
  // Freshness gate (engine rule R5) applies to changes that RELY on a fresh
  // market reference — recalculations and any move that could widen risk.
  // A pure manual TIGHTEN to an explicit price de-risks without needing a
  // live quote (geometry vs entry, no-widening and the risk-authorization cap
  // are still fully enforced): blocking it on a stale feed would leave the
  // owner unable to cut risk exactly when the data is least reliable.
  const long = pos.netQty > 0;
  const tighter = long ? newStop >= current : newStop <= current;
  const res = await runEngine<Record<string, unknown>>("decision.stop_change", {
    side: long ? "BUY" : "SELL",
    entry: pos.avgPrice,
    current_stop: current,
    proposed_stop: newStop,
    reason, actor,
    tick_size: pos.instrument.tickSize ?? 0.05,
    ref_price_age_minutes: tighter ? null : (lp ? (Date.now() - lp.ts.getTime()) / 60000 : null),
    max_ref_age_minutes: 24 * 60,
  }, 30_000).catch((e) => ({ engineError: String(e?.message ?? e) }));

  if ((res as any).engineError) {
    return { ok: false as const, error: "ENGINE_ERROR", detail: (res as any).engineError };
  }
  const allowed = (res as any).allowed === true;
  await recordTradeEvent({
    positionRef: pos.id, accountId: pos.accountId, instrumentId: pos.instrumentId,
    symbol: pos.instrument.symbol, event: "STOP_UPDATE", actor,
    oldValue: current, newValue: allowed ? (res as any).new_stop : current,
    reason: `${reason}${allowed ? "" : " — REFUSED: " + ((res as any).detail ?? (res as any).code)}`,
    metadata: res,
  });
  if (!allowed) {
    await audit(actor, "STOP_MODIFY_REFUSED", "PaperPosition", pos.id,
      `stop change to ${newStop} refused by the stop engine: ${(res as any).code}`,
      { current, proposed: newStop, reason });
    return { ok: false as const, error: (res as any).code ?? "STOP_CHANGE_REFUSED", detail: (res as any).detail ?? "" };
  }
  const stop = Number((res as any).new_stop);
  const kind = stop >= pos.avgPrice === (pos.netQty > 0) ? (trail.be_armed ? "BREAK_EVEN" : "TRAILING_PCT") : pos.stopLossKind;
  await db.paperPosition.update({
    where: { id: pos.id },
    data: {
      stopLoss: stop, stopLossKind: kind,
      trailStateJson: JSON.stringify({ ...trail, current_stop: stop }),
    } as any,
  });
  await audit(actor, "STOP_MODIFIED", "PaperPosition", pos.id,
    `${pos.instrument.symbol} stop ₹${current} → ₹${stop} (${reason})`, { current, proposed: newStop });
  return { ok: true as const, stop, previous: current };
}

/** Independent post-trade review for a closed PaperTrade; persists TradeReview. */
export async function reviewTrade(tradeId: string) {
  const trade = await db.paperTrade.findUnique({ where: { id: tradeId } });
  if (!trade) return { ok: false as const, error: "TRADE_NOT_FOUND" };
  const inst = await db.instrument.findUnique({ where: { id: trade.instrumentId } });
  const bars = await getBars(trade.instrumentId, "1d", 120, "RESEARCH")
    .then((rows) => rows.filter((b) => new Date(b.ts) >= trade.entryAt && new Date(b.ts) <= trade.exitAt));
  // the plan document, if the trade came from an executed decision
  let planDoc: Record<string, unknown> | null = null;
  if (trade.orderId) {
    const plan = await db.tradePlan.findFirst({
      where: { orderId: trade.orderId }, orderBy: { decidedAt: "desc" },
    });
    if (plan) planDoc = JSON.parse(plan.planJson);
  }
  const data = await runEngine<Record<string, unknown>>("decision.review", {
    trade: {
      side: trade.side, qty: trade.qty, entry_price: trade.entryPrice, exit_price: trade.exitPrice,
      entry_at: trade.entryAt.toISOString(), exit_at: trade.exitAt.toISOString(),
      pnl: trade.pnl, charges: trade.charges, slippage_rs: trade.slippageRs,
      exit_reason: trade.exitReason, strategy: trade.strategy,
    },
    plan: planDoc ?? {}, bars,
  }, 30_000);
  const review = await db.tradeReview.create({
    data: {
      tradeId, instrumentId: trade.instrumentId, symbol: inst?.symbol ?? trade.instrumentId,
      strategy: trade.strategy ?? null,
      grossPnl: Number(data.gross_pnl ?? 0), netPnl: Number(data.net_pnl ?? trade.pnl),
      charges: Number(data.transaction_costs ?? trade.charges), slippageRs: Number(data.slippage_rs ?? trade.slippageRs),
      rMultiple: data.r_multiple != null ? Number(data.r_multiple) : null,
      mae: data.mae != null ? Number(data.mae) : null, mfe: data.mfe != null ? Number(data.mfe) : null,
      entryQuality: (data.entry_quality as string) ?? null, exitQuality: (data.exit_quality as string) ?? null,
      exitReason: trade.exitReason,
      holdingHours: (data.holding_time as any)?.hours ?? null,
      flagsJson: JSON.stringify(data.flags ?? []),
      metricsJson: JSON.stringify(data),
    },
  });
  await recordTradeEvent({
    planId: planDoc ? (planDoc as any).planId ?? null : null,
    orderId: trade.orderId, instrumentId: trade.instrumentId, symbol: inst?.symbol ?? "",
    event: "REVIEW", actor: "SYSTEM",
    reason: `post-trade review: R ${data.r_multiple ?? "—"}, flags ${((data.flags as any[]) ?? []).length}`,
    metadata: { reviewId: review.id, r: data.r_multiple, mae: data.mae, mfe: data.mfe },
  });
  await audit("SYSTEM", "TRADE_REVIEW_CREATED", "TradeReview", review.id,
    `${inst?.symbol ?? trade.instrumentId}: net ₹${review.netPnl} R=${review.rMultiple ?? "—"}`, {});
  return { ok: true as const, review: { ...data, id: review.id } };
}

/** Portfolio exposure dashboard data (engine-computed, office-sourced). */
export async function exposureDashboard() {
  const cfg = await getRiskConfig();
  const acct = await computeAccountState();
  const scope = await activeScope();
  const positions = await db.paperPosition.findMany({ where: scopeWhere(scope), include: { instrument: true } });
  const rows: Array<Record<string, unknown>> = [];
  for (const p of positions) {
    const lp = await getLastLabeledPrice(p.instrumentId);
    const trail = p.trailStateJson ? JSON.parse(p.trailStateJson) : {};
    rows.push({
      symbol: p.instrument.symbol, sector: p.instrument.sector, strategy: "Paper office trade",
      correlation_group: p.instrument.sector, qty: p.netQty,
      price: lp?.price ?? null, stop: trail.current_stop ?? p.stopLoss ?? null,
    });
  }
  return runEngine<Record<string, unknown>>("decision.exposure",
    { positions: rows, equity: acct.equity, config: configToEngine(cfg) }, 30_000);
}

/** Position management tick for one open position (trade manager + exit check). */
export async function managePosition(positionId: string, actor = "SYSTEM") {
  const pos = await db.paperPosition.findUnique({ where: { id: positionId }, include: { instrument: true } });
  if (!pos) return { ok: false as const, error: "NO_POSITION" };
  const lp = await getLastLabeledPrice(pos.instrumentId);
  if (!lp) return { ok: false as const, error: "PRICE_UNAVAILABLE" };
  const bars = await getBars(pos.instrumentId, "1d", 30, "RESEARCH");
  const trail = pos.trailStateJson ? JSON.parse(pos.trailStateJson) : {};
  const cfg = await getRiskConfig();
  const acct = await computeAccountState();
  const heldBars = Math.max(0, Math.floor((Date.now() - pos.openedAt.getTime()) / 86400000));
  const plan = pos.riskPlanJson ? JSON.parse(pos.riskPlanJson) : {};
  const targets = pos.targetsJson ? JSON.parse(pos.targetsJson) : [];
  const data = await runEngine<Record<string, unknown>>("decision.manage", {
    position: {
      side: pos.netQty > 0 ? "LONG" : "SHORT", qty: Math.abs(pos.netQty), entry: pos.avgPrice,
      current_stop: trail.current_stop ?? pos.stopLoss ?? 0, initial_stop: trail.initial_stop ?? pos.stopLoss ?? 0,
      be_armed: trail.be_armed ?? false, highest: trail.highest ?? pos.avgPrice,
      lowest: trail.lowest ?? pos.avgPrice, bars_held: heldBars,
    },
    market: { last_price: lp.price, bars: bars.slice(-25), regime: null, thesis_valid: null,
              atr_pct: null, liquidity_ok: null, session_state: null, expiry_bars_away: null },
    plan: {
      stop_management: plan.stop_management ?? {}, targets,
      partial_plan: plan.partial_plan ?? null, time_stop_bars: plan.time_stop_bars ?? null,
      max_holding_bars: plan.max_holding_bars ?? null,
    },
    risk_state: { kill_switch: cfg.killSwitch,
                  daily_loss_breached: acct.todayPnl < -(cfg.capital * cfg.dailyLossLimitPct / 100) },
    actor,
  }, 30_000);
  return { ok: true as const, data };
}
