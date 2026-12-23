/**
 * CHIEF TRADING AGENT — structured, Jev-style decision workflow.
 *
 * Implements the 15-step workflow on top of EXISTING Alpha OS modules:
 *   context → subordinate analyses → candidates (decision engine + options
 *   engine + WAIT) → deterministic comparison → structured decision →
 *   INDEPENDENT risk review (existing risk engine + Capital Enforcement
 *   Engine) → paper execution (existing placeOrder, only when approved and
 *   requested) → outcome monitoring → audit + report.
 *
 * The Chief can never override risk, never change the Boss-assigned capital
 * budget, and never place a live order. Probability estimates are left null
 * unless statistically justified (no fake probabilities).
 */
import "server-only";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { runEngine, engineTransportHealth } from "@/lib/engine";
import { getLastLabeledPrice, getBars } from "@/lib/prices";
import { getRiskConfig } from "@/lib/risklib";
import { evaluateDecision, recordTradeEvent } from "@/lib/decision";
import { placeOrder } from "@/lib/paper-orders";
import { getCapitalSnapshotForAgent, checkCapitalOrder } from "@/lib/capital";
import { audit } from "@/lib/audit";
import {
  buildDirectionalCandidate, buildOptionsCandidate, buildWaitCandidate,
  independentRiskReview, compareCandidates, type CandidateContext,
} from "./candidates";
import { runProvider, providerStatus } from "./providers";
import { getOrgNode, getHierarchyTree, validateHierarchy } from "@/lib/org/hierarchy";
import type { ChiefDecisionDocument, ChiefAction, ChiefCandidate } from "./types";

export interface ChiefDecisionInput {
  symbol: string;
  question?: string;
  timeframe?: string;
  provider?: string;
  executePaper?: boolean;
  requestedBy?: string;
}

function parseJson<T>(s: string | null | undefined, fallback: T): T {
  try { return s ? (JSON.parse(s) as T) : fallback; } catch { return fallback; }
}

function toR2(n: number | null | undefined): number | null {
  return n == null || !Number.isFinite(Number(n)) ? null : Math.round(Number(n) * 100) / 100;
}

export async function runChiefDecision(input: ChiefDecisionInput) {
  const symbol = String(input.symbol || "").trim().toUpperCase();
  if (!symbol) return { ok: false as const, error: "BAD_REQUEST", detail: "symbol is required" };
  const inst = await db.instrument.findUnique({ where: { symbol } });
  if (!inst) return { ok: false as const, error: "INSTRUMENT_NOT_FOUND", detail: symbol };
  const lp = await getLastLabeledPrice(inst.id);
  if (!lp) {
    return { ok: false as const, error: "PRICE_UNAVAILABLE", detail: "no labelled ORDER_PRICING price — Chief Trading Agent fails closed (no decision without verifiable data)" };
  }
  const timeframe = String(input.timeframe || "swing (daily, 5-10 sessions)").slice(0, 80);
  const question = String(input.question || `Should Alpha OS take a trading position in ${symbol} now, and if so, which candidate fits the Boss-assigned capital and independent risk limits?`).slice(0, 600);
  const decisionId = `CD-${Date.now().toString(36).toUpperCase()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;

  // ── receive capital and risk state BEFORE candidate generation ──
  const capital = await getCapitalSnapshotForAgent("PAPER");
  const riskCfg = await getRiskConfig().catch(() => null);
  const killSwitch = !!riskCfg?.killSwitch;

  // ── subordinate analyses (existing deterministic modules) ──
  const bars = await getBars(inst.id, "1d", 60, "RESEARCH").catch(() => [] as any[]);
  let snapshot: Record<string, any> | null = null;
  if (bars.length >= 15) {
    snapshot = await runEngine<any>("indicators", { bars, timeframe: "1d" }, 30_000).then((r) => r?.snapshot ?? null).catch(() => null);
  }
  let regime: Record<string, any> | null = null;
  try {
    const nifty = await db.instrument.findFirst({ where: { isIndex: true, symbol: { contains: "NIFTY" } } })
      ?? await db.instrument.findFirst({ where: { isIndex: true } });
    if (nifty) {
      const indexBars = await getBars(nifty.id, "1d", 60, "RESEARCH");
      if (indexBars.length >= 20) regime = await runEngine<any>("regime.classify", { index_bars: indexBars }, 30_000).catch(() => null);
    }
  } catch { /* regime is optional evidence */ }

  let chain: CandidateContext["chain"] = null;
  let chainMetrics: Record<string, any> | null = null;
  if (inst.hasFno) {
    try {
      chain = await runEngine<any>("mock.chain", { symbol, spot: lp.price }, 45_000).catch(() => null);
      if (chain?.chain?.length) {
        chainMetrics = await runEngine<any>("fno.chain_metrics", { chain: chain.chain, spot: chain.spot ?? lp.price }, 30_000).catch(() => null);
      }
    } catch { chain = null; }
  }

  let learningContext: any = null;
  try {
    const { retrieveForDecision } = await import("@/lib/learning/memory");
    learningContext = await retrieveForDecision({
      symbol, accountKey: "DEFAULT", strategy: "CHIEF_TRADING_AGENT", direction: null,
      regime: regime?.regime ?? null, atrPct: snapshot?.atr_pct ?? null, rrPlanned: null,
    });
  } catch { learningContext = null; }

  let modelRuns: any[] = [];
  try {
    modelRuns = await db.modelRun.findMany({
      where: { status: "COMPLETE", OR: [{ instrumentSymbol: symbol }, { instrumentSymbol: null }] },
      orderBy: { trainedAt: "desc" }, take: 3,
    });
  } catch { modelRuns = []; }

  // ── existing deterministic decision engine (directional candidate source) ──
  let decisionOutcome: CandidateContext["decisionOutcome"] = null;
  try {
    const d = await evaluateDecision(symbol, {
      strategy: "CHIEF_TRADING_AGENT",
      decidedBy: "AGENT:CHIEF_TRADING_AGENT",
      persist: true,
    });
    decisionOutcome = { verdict: d.verdict, reasonCode: d.reasonCode ?? null, reason: d.reason ?? null, data: d.data };
  } catch (e) {
    decisionOutcome = null;
  }

  const ctx: CandidateContext = {
    symbol,
    instrument: {
      id: inst.id, symbol: inst.symbol, name: inst.name ?? null, exchange: inst.exchange ?? null,
      sector: inst.sector ?? null, lotSize: inst.lotSize ?? null, hasFno: !!inst.hasFno,
    },
    lp: { price: lp.price, source: lp.source, label: lp.label, stale: !!lp.stale, ts: lp.ts },
    snapshot, regime, capital, decisionOutcome, chain, chainMetrics, learningContext,
  };

  // ── candidate generation + independent risk review + comparison ──
  const rawCandidates: ChiefCandidate[] = [];
  try { rawCandidates.push(buildDirectionalCandidate(ctx)); } catch { /* directional unavailable */ }
  try { const opt = buildOptionsCandidate(ctx); if (opt) rawCandidates.push(opt); } catch { /* options unavailable */ }
  rawCandidates.push(buildWaitCandidate(ctx));

  for (const c of rawCandidates) {
    if (c.kind !== "WAIT") {
      try { await independentRiskReview(c, ctx); } catch (e) {
        c.riskVerdict = "REJECTED";
        c.valid = false;
        c.invalidReasons.push(`risk review failed (fail closed): ${(e as Error).message}`);
      }
    }
  }
  const { candidates, selected, comparison } = compareCandidates(rawCandidates);

  // ── derive the structured action ──
  const anyNonWaitRejected = candidates.some((c) => c.kind !== "WAIT" && !c.valid);
  let action: ChiefAction;
  let explanation: string;
  const selectedRiskOk = selected.riskVerdict === "APPROVED" || selected.riskVerdict === "MODIFIED";
  if (selected.kind !== "WAIT" && selected.valid && selectedRiskOk) {
    action = selected.action as ChiefAction;
    explanation = `Selected candidate ${selected.id} (${selected.label}). ${selected.rewardRiskRatio != null ? `Reward-to-risk ${selected.rewardRiskRatio}. ` : ""}${selected.maxLoss != null ? `Maximum loss ₹${selected.maxLoss}. ` : ""}Independent risk verdict ${selected.riskVerdict}${selected.riskVerdict === "MODIFIED" ? ` (size set to ${selected.qty})` : ""}. Capital approved${selected.capitalRequired != null ? ` with required capital ₹${selected.capitalRequired}` : ""}.`;
  } else if (!capital.canTrade) {
    action = "WAIT";
    explanation = "WAIT — INSUFFICIENT ALLOCATED CAPITAL. " + (capital.available
      ? `Boss-assigned budget ${capital.formatted.assigned}; available ${capital.formatted.available}${capital.emergencyLocked ? "; emergency trading lock is engaged" : ""}. No candidate can be executed until Boss allocates sufficient capital in Capital Management. The Chief Trading Agent never increases its own allocation.`
      : "The capital account is unavailable; the system fails closed.");
  } else if (anyNonWaitRejected && !killSwitch) {
    action = "NO_TRADE";
    const reasons = candidates.filter((c) => c.kind !== "WAIT" && !c.valid).map((c) => `${c.id}: ${c.invalidReasons.join("; ") || c.riskVerdict}`).join(" | ");
    explanation = `NO TRADE — every non-WAIT candidate was rejected by the independent evidence/risk/capital gates (${reasons || "no valid candidate"}). WAIT is selected. No order is placed and no capital is reserved.`;
  } else if (killSwitch) {
    action = "NO_TRADE";
    explanation = `NO TRADE — kill switch is engaged (${riskCfg?.killSwitchReason ?? "risk halt"}). No order is placed.`;
  } else {
    action = "WAIT";
    explanation = "WAIT — no directional or options candidate was generated with sufficient evidence. Patience preserves capital; the decision is compared against WAIT and NO_TRADE.";
  }

  // ── independent risk result for the final decision ──
  let riskResult: ChiefDecisionDocument["riskManagement"]["verdict"] | "NOT_REVIEWED";
  if (selected.kind === "WAIT") {
    riskResult = anyNonWaitRejected ? "REJECTED" : "NOT_REVIEWED";
  } else {
    riskResult = selected.riskVerdict;
  }
  const finalRiskVerdict: "APPROVED" | "REJECTED" | "MODIFIED" =
    riskResult === "NOT_REVIEWED" ? "REJECTED" : riskResult;
  const riskChecksFinal = selected.kind === "WAIT"
    ? [{ name: "NO_ORDER_PLACED", ok: true, detail: "WAIT / NO TRADE selected — nothing is sent to execution." }]
    : selected.riskChecks;

  // ── fields from the selected candidate (or WAIT) ──
  const sel = selected;
  const probEstimate = sel.probabilityOfProfit;
  const confidenceScore = sel.kind === "WAIT" ? 0 : Math.min(1, Math.round((sel.score / 100) * 100) / 100);
  const confidenceMethodology = sel.kind === "WAIT"
    ? "No trade selected: confidence in taking a position is 0 by construction."
    : `Deterministic evidence score ${sel.score}/100 mapped to 0..1 (score/100). It is a comparison score built from candidate validity, reward-to-risk and independent risk/capital approval — NOT a probability of profit.`;

  const subordinateReports: Array<Record<string, unknown>> = [
    {
      agent: "MARKET_RESEARCH_AGENT", mapsTo: ["MARKET_ANALYST", "TECHNICAL_ANALYST"], status: snapshot ? "OK" : "UNAVAILABLE",
      label: `${lp.label}/${lp.source}`, findings: snapshot ? {
        close: snapshot.close, rsi14: snapshot.rsi14 ?? null, atr14: snapshot.atr14 ?? null, atr_pct: snapshot.atr_pct ?? null,
        supertrend: snapshot.supertrend ?? null, swing_levels: snapshot.swing_levels ?? null,
      } : { note: "Insufficient daily bars for a technical snapshot." },
      regime: regime?.regime ?? null,
    },
    {
      agent: "STRATEGY_RESEARCH_AGENT", mapsTo: ["STRATEGY_MANAGER", "decision.evaluate"], status: decisionOutcome ? "OK" : "UNAVAILABLE",
      findings: decisionOutcome ? {
        verdict: decisionOutcome.verdict, reasonCode: decisionOutcome.reasonCode,
        method: decisionOutcome.data?.trade_plan?.method ?? null,
        rewardRisk: decisionOutcome.data?.risk_reward?.reward_risk_ratios?.[0] ?? null,
      } : { note: "Decision engine unavailable; fail closed." },
    },
    {
      agent: "OPTIONS_TRADING_AGENT", mapsTo: ["FNO_SPECIALIST", "fno.payoff", "fno.chain_metrics"],
      status: inst.hasFno && chain?.chain?.length ? "OK" : "UNAVAILABLE",
      findings: inst.hasFno && chain?.chain?.length
        ? { chainSource: chain.source ?? "MOCK", chainLabel: String(chain.source ?? "MOCK").toUpperCase() === "MOCK" ? "MOCK (simulated chain)" : "LABELED", spot: chain.spot, expiry: chain.expiry ?? null, contracts: chain.chain.length, metrics: chainMetrics ?? null, note: chain.note ?? null }
        : { note: inst.hasFno ? "Option chain unavailable; no options candidate generated." : "Instrument has no F&O data in this build." },
    },
    {
      agent: "QUANTDINGER_AGENT", mapsTo: ["QUANT_ANALYST", "quantdinger_adapter"], status: "MAPPED",
      findings: { note: "Existing QuantDinger inventory is available in docs/QUANTDINGER_* and engine/alpha/quantdinger_adapter.py. Only validated components are exposed; nothing new is claimed here." },
    },
    {
      agent: "ML_INTELLIGENCE_AGENT", mapsTo: ["AI_RESEARCH_MANAGER", "KRONOS_SPECIALIST"], status: modelRuns.length ? "OK" : "UNAVAILABLE",
      findings: modelRuns.length
        ? { models: modelRuns.map((m: any) => ({ id: m.id, name: m.name ?? null, instrumentSymbol: m.instrumentSymbol ?? null, trainedAt: m.trainedAt, metrics: parseJson(m.metricsJson, {}) })), note: "Complete model runs only. Unvalidated predictions are never treated as probabilities." }
        : { note: "No complete validated model run for this instrument/global scope." },
    },
    {
      agent: "PORTFOLIO_AGENT", mapsTo: ["PORTFOLIO_MANAGER", "Capital Enforcement Engine"], status: capital.available ? "OK" : "UNAVAILABLE",
      findings: { assigned: capital.formatted?.assigned, available: capital.formatted?.available, reserved: capital.formatted?.reserved, invested: capital.formatted?.invested, grossExposure: capital.formatted?.grossExposure, emergencyLocked: capital.emergencyLocked, canTrade: capital.canTrade },
    },
    {
      agent: "RISK_MANAGEMENT_AGENT", mapsTo: ["RISK_MANAGER", "risk.evaluate", "capital engine"], status: "OK",
      findings: { verdict: finalRiskVerdict, checks: riskChecksFinal, independent: true, canBeOverridden: false, killSwitch },
    },
    {
      agent: "DATA_INTELLIGENCE_AGENT", mapsTo: ["DATA_ENG_MANAGER", "prices.getLastLabeledPrice"], status: "OK",
      findings: { label: lp.label, source: lp.source, price: lp.price, stale: !!lp.stale, ts: lp.ts?.toISOString?.() ?? null, honesty: "Labels are reported as stored; no cached data is relabelled as live." },
    },
    {
      agent: "EXECUTION_AGENT", mapsTo: ["OPERATIONS_MANAGER", "placeOrder (paper only)"], status: "OK",
      findings: { paperDefault: true, liveEnabled: false, note: "Paper trading only. Live trading stays disabled by default and requires separate authorization + verified broker balance." },
    },
  ];

  const provider = await runProvider(input.provider, {
    question, symbol, action, explanation,
    selectedCandidateId: selected.kind === "WAIT" ? (selected.id ?? null) : selected.id,
    candidatesSummary: comparison.ranking.map((r: any) => `${r.id} ${r.kind} score=${r.score} valid=${r.valid} risk=${r.riskVerdict}`).join("; "),
    riskVerdict: finalRiskVerdict,
    capitalSummary: `${capital.formatted?.assigned ?? "n/a"} assigned, ${capital.formatted?.available ?? "n/a"} available${capital.emergencyLocked ? ", emergency lock engaged" : ""}`,
    evidenceSummary: sel.evidence.join(" ").slice(0, 800),
  });

  const doc: ChiefDecisionDocument = {
    schema: "alpha_os_chief_decision_v1",
    decisionId,
    timestamp: new Date().toISOString(),
    exchange: inst.exchange ?? null,
    instrument: symbol,
    instrumentName: inst.name ?? null,
    marketDataClassification: {
      label: lp.label, source: lp.source, price: lp.price,
      ts: lp.ts?.toISOString?.() ?? null, stale: !!lp.stale,
      honesty: "Prices are SIMULATED (MOCK) or labelled sources as stored. Nothing here is a live exchange feed unless explicitly labelled LIVE.",
    },
    timeframe,
    question,
    marketRegime: regime ? { regime: regime.regime ?? null, detail: regime.detail ?? regime.summary ?? null } : null,
    marketDirection: decisionOutcome?.data?.direction ?? null,
    action,
    selectedAction: action === "BUY" ? "BUY / LONG" : action === "SELL" ? "SELL / SHORT" : action === "HOLD" ? "HOLD" : action === "WAIT" ? "WAIT" : "NO TRADE",
    selectedCandidateId: selected.kind === "WAIT" ? null : selected.id,
    alternativeCandidates: comparison.ranking,
    probability: { estimate: probEstimate, methodology: sel.probabilityMethodology },
    confidence: { score: confidenceScore, methodology: confidenceMethodology },
    evidence: sel.evidence,
    contradictoryEvidence: sel.contradictoryEvidence,
    technicalIndicatorResults: snapshot ? {
      close: snapshot.close, rsi14: snapshot.rsi14 ?? null, atr14: snapshot.atr14 ?? null, atr_pct: snapshot.atr_pct ?? null,
      supertrend: snapshot.supertrend ?? null, swing_levels: snapshot.swing_levels ?? null, last_ts: snapshot.last_ts ?? null,
    } : null,
    strategySignals: decisionOutcome ? [{
      source: "decision.evaluate", verdict: decisionOutcome.verdict, reasonCode: decisionOutcome.reasonCode,
      method: decisionOutcome.data?.trade_plan?.method ?? null, direction: decisionOutcome.data?.direction ?? null,
    }] : [],
    optionsAnalytics: inst.hasFno && chain?.chain?.length ? {
      chainSource: chain.source ?? "MOCK",
      chainLabel: String(chain.source ?? "MOCK").toUpperCase() === "MOCK" ? "MOCK" : "LABELED",
      spot: chain.spot, expiry: chain.expiry ?? null, contracts: chain.chain.length,
      metrics: chainMetrics, note: chain.note ?? null,
    } : null,
    expectedReturn: {
      value: null,
      note: "Expected return is not predicted from an unvalidated probability. Target conditions and reward-to-risk are stated instead; no profit is promised.",
    },
    expectedRisk: {
      maxLoss: sel.kind === "WAIT" ? 0 : sel.maxLoss,
      note: sel.kind === "WAIT" ? "No trade: no capital at risk." : "Maximum possible loss for the selected candidate from the deterministic engine, excluding unverified gaps.",
    },
    rewardRiskRatio: sel.rewardRiskRatio,
    entryConditions: sel.kind === "WAIT" ? [] : sel.kind === "DIRECTIONAL"
      ? [`Enter ${sel.side} ${sel.qty} × ${symbol} near ₹${sel.entry} on a labelled price; the existing order gate re-checks risk and reserves capital.`]
      : [`Execute ${sel.label} as a capped-risk multi-leg order; deterministic payoff defines entry debit and breakevens.`],
    stopLossConditions: sel.kind === "DIRECTIONAL" && sel.stop != null ? [`Authorised stop at ₹${sel.stop}. No widening; Risk Management owns stop rules.`] : [],
    targetConditions: sel.kind === "DIRECTIONAL" && sel.target != null ? [`Target 1 at ₹${sel.target}.`] : sel.kind === "OPTIONS_SPREAD" ? [`At-expiry payoff target: max profit ₹${sel.maxProfit}. Breakevens are in the payoff result.`] : [],
    positionSizing: {
      qty: sel.kind === "WAIT" ? null : sel.qty,
      riskAmount: sel.kind === "WAIT" ? null : sel.maxLoss,
      method: sel.kind === "WAIT" ? "No position." : sel.kind === "DIRECTIONAL" ? `Decision-engine sizing${sel.riskVerdict === "MODIFIED" ? " reduced by the independent Risk Management Agent" : ""}.` : `1 lot × ${sel.lotSize ?? 1} per leg (defined-risk spread).`,
    },
    estimatedTransactionCosts: {
      charges: sel.chargesEstimate, slippage: sel.slippageEstimate,
      total: sel.chargesEstimate != null || sel.slippageEstimate != null ? toR2((sel.chargesEstimate ?? 0) + (sel.slippageEstimate ?? 0)) : null,
      source: "Python engine paper.charges (date-aware statutory schedule) + BudgetConfig slippage bps",
    },
    riskManagement: {
      verdict: finalRiskVerdict,
      independent: true,
      checks: riskChecksFinal,
      canBeOverridden: false,
      note: "Risk Management Agent is independent. The Chief Trading Agent, Boss and every other agent cannot override a rejection or modify these checks to force a trade.",
    },
    capital: {
      assigned: capital.formatted?.assigned ?? null, available: capital.formatted?.available ?? null,
      reserved: capital.formatted?.reserved ?? null, invested: capital.formatted?.invested ?? null,
      grossExposure: capital.formatted?.grossExposure ?? null, maxExposure: capital.formatted?.maxExposure ?? null,
      charges: capital.formatted?.charges ?? null, emergencyLocked: capital.emergencyLocked ?? null,
      canTrade: capital.canTrade ?? false, message: capital.message,
      rule: "Boss-assigned capital is the absolute maximum. The Chief never increases its own allocation.",
    },
    finalStatus: action === "BUY" || action === "SELL"
      ? (input.executePaper ? "APPROVED_FOR_PAPER_EXECUTION" : "APPROVED_NOT_EXECUTED")
      : action === "WAIT" ? "WAIT" : "NO_TRADE",
    explanation,
    invalidationConditions: sel.invalidationConditions,
    modelProvider: {
      requested: (input.provider || "local-deterministic").toLowerCase(),
      used: provider.used,
      fallbackUsed: provider.fallbackUsed,
      adieConfigured: provider.adieConfigured,
      providers: provider.providers,
      assessment: provider.assessment,
      note: provider.note,
    },
    subordinateReports,
    candidates,
  };

  // ── persist the immutable decision record ──
  const row = await db.chiefDecision.create({
    data: {
      decisionId, symbol, instrumentId: inst.id, exchange: inst.exchange ?? null,
      timeframe, question, action, selectedCandidateId: doc.selectedCandidateId,
      selectedKind: selected.kind, planId: (decisionOutcome?.data as any)?.planId ?? null,
      riskResult, executionStatus: "NOT_REQUESTED",
      providerJson: JSON.stringify({ requested: doc.modelProvider.requested, used: provider.used, fallbackUsed: provider.fallbackUsed, adieConfigured: provider.adieConfigured, providers: provider.providers, note: provider.note }),
      candidatesJson: JSON.stringify(candidates),
      decisionJson: JSON.stringify(doc),
      riskDetailJson: JSON.stringify({ verdict: finalRiskVerdict, checks: riskChecksFinal, independent: true, canBeOverridden: false }),
      capitalJson: JSON.stringify(doc.capital),
    },
  });
  await recordTradeEvent({
    planId: row.planId, accountId: capital.accountId ?? null, instrumentId: inst.id, symbol,
    event: action === "BUY" || action === "SELL" ? "TRADE_CREATED" : "NOTE",
    actor: "AGENT:CHIEF_TRADING_AGENT",
    reason: `${decisionId}: ${action} — ${explanation}`.slice(0, 900),
    metadata: { decisionId, recordId: row.id, selectedCandidateId: doc.selectedCandidateId, riskResult, provider: provider.used, fallbackUsed: provider.fallbackUsed },
  }).catch(() => {});
  await audit("AGENT:CHIEF_TRADING_AGENT", "CHIEF_DECISION", "ChiefDecision", row.id,
    `${symbol}: ${action} — ${explanation}`.slice(0, 500),
    { decisionId, selectedCandidateId: doc.selectedCandidateId, riskResult, provider: provider.used, fallbackUsed: provider.fallbackUsed, candidates: comparison.ranking }).catch(() => {});

  // ── paper execution gate (only when approved and explicitly requested) ──
  let execution: Record<string, unknown> = { status: "NOT_REQUESTED" };
  let executionStatus = "NOT_REQUESTED";
  let orderId: string | null = null;
  if (input.executePaper) {
    if (action === "BUY" || action === "SELL") {
      if (finalRiskVerdict === "REJECTED" || !selected.valid) {
        executionStatus = "BLOCKED_BY_RISK";
        execution = { status: executionStatus, detail: "Independent risk/capital review did not approve this decision. It cannot reach execution." };
      } else {
        try {
          const res = await placeOrder({
            symbol, side: action, qty: selected.qty, orderType: "MARKET",
            source: "RECOMMENDATION", requestedBy: "SYSTEM",
            note: `Chief Trading Agent ${decisionId} — candidate ${selected.id}`,
          });
          if (res.ok) {
            orderId = (res as any).order?.id ?? null;
            executionStatus = "PAPER_EXECUTED";
            execution = { status: executionStatus, orderId, simulated: true, fill: (res as any).fill ?? null };
            if (row.planId) {
              await db.tradePlan.update({ where: { id: row.planId }, data: { orderId, status: "EXECUTED" } }).catch(() => {});
            }
          } else {
            executionStatus = "PAPER_REJECTED";
            execution = { status: executionStatus, error: res.error, detail: (res as any).detail ?? "" };
          }
        } catch (e) {
          executionStatus = "PAPER_FAILED";
          execution = { status: executionStatus, error: "EXECUTION_ERROR", detail: (e as Error).message };
        }
      }
    } else if (finalRiskVerdict === "REJECTED") {
      executionStatus = "BLOCKED_BY_RISK";
      execution = { status: executionStatus, detail: "No approved candidate — nothing sent to execution." };
    }
  }
  if (executionStatus !== "NOT_REQUESTED" || orderId) {
    await db.chiefDecision.update({ where: { id: row.id }, data: { executionStatus, orderId } });
    doc.finalStatus = executionStatus;
    (doc as any).execution = execution;
    await db.chiefDecision.update({ where: { id: row.id }, data: { decisionJson: JSON.stringify(doc) } }).catch(() => {});
  } else {
    (doc as any).execution = execution;
  }

  return {
    ok: true as const,
    decisionId,
    recordId: row.id,
    decision: doc,
    execution: { status: executionStatus, ...execution },
    comparison,
  };
}

/* ─────────────────────────── outcome monitoring & dashboard ─────────────────────────── */

export async function evaluateChiefOutcomes(limit = 25) {
  const rows = await db.chiefDecision.findMany({
    where: { orderId: { not: null } }, orderBy: { createdAt: "desc" }, take: limit,
  });
  let evaluated = 0;
  for (const r of rows) {
    if (!r.orderId) continue;
    try {
      const order = await db.paperOrder.findUnique({ where: { id: r.orderId } });
      if (!order) continue;
      const trades = await db.paperTrade.findMany({ where: { orderId: r.orderId } });
      const pos = await db.paperPosition.findFirst({ where: { instrumentId: order.instrumentId, ...(order.accountId ? { accountId: order.accountId } : {}) } });
      const realizedPnl = toR2(trades.reduce((s, t) => s + (t.pnl ?? 0), 0));
      const closed = trades.length > 0;
      const outcome = {
        orderStatus: order.status, filledQty: order.filledQty ?? 0, fillPrice: order.fillPrice ?? null,
        tradesClosed: trades.length, realizedPnl: closed ? realizedPnl : null,
        positionOpen: !!pos, positionQty: pos?.netQty ?? 0,
        resultLabel: !closed ? "OPEN_OR_UNFILLED" : (realizedPnl ?? 0) > 0 ? "WIN" : (realizedPnl ?? 0) < 0 ? "LOSS" : "FLAT",
        evaluatedAt: new Date().toISOString(),
      };
      await db.chiefDecision.update({ where: { id: r.id }, data: { outcomeJson: JSON.stringify(outcome) } });
      evaluated++;
    } catch { /* leave previous outcome intact */ }
  }
  return { evaluated };
}

export async function getChiefDashboard() {
  await evaluateChiefOutcomes(25).catch(() => {});
  const rows = await db.chiefDecision.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  const decisions = rows.map((r) => {
    const d = parseJson<any>(r.decisionJson, {});
    return {
      id: r.id, decisionId: r.decisionId, symbol: r.symbol, exchange: r.exchange, timeframe: r.timeframe,
      action: r.action, selectedCandidateId: r.selectedCandidateId, selectedKind: r.selectedKind,
      riskResult: r.riskResult, executionStatus: r.executionStatus, orderId: r.orderId, planId: r.planId,
      provider: parseJson<any>(r.providerJson, {}), outcome: parseJson<any>(r.outcomeJson, {}),
      selectedAction: d.selectedAction ?? r.action, explanation: d.explanation ?? null,
      confidence: d.confidence ?? null, probability: d.probability ?? null,
      candidates: parseJson<any[]>(r.candidatesJson, []).map((c) => ({
        id: c.id, kind: c.kind, label: c.label, valid: c.valid, selected: !!c.selected, score: c.score,
        riskVerdict: c.riskVerdict, capitalFits: c.capitalFits, maxLoss: c.maxLoss, rewardRiskRatio: c.rewardRiskRatio,
        capitalRequired: c.capitalRequired, invalidReasons: c.invalidReasons,
      })),
      riskManagement: d.riskManagement ?? null, capital: parseJson<any>(r.capitalJson, {}),
      createdAt: r.createdAt.toISOString(),
    };
  });
  const executed = rows.filter((r) => r.executionStatus === "PAPER_EXECUTED");
  const closed = rows.map((r) => parseJson<any>(r.outcomeJson, {})).filter((o) => o.tradesClosed > 0);
  const wins = closed.filter((o) => o.resultLabel === "WIN").length;
  const losses = closed.filter((o) => o.resultLabel === "LOSS").length;
  const realizedPnl = closed.reduce((s, o) => s + Number(o.realizedPnl ?? 0), 0);
  const stats = {
    total: rows.length,
    byAction: rows.reduce((m: Record<string, number>, r) => { m[r.action] = (m[r.action] ?? 0) + 1; return m; }, {}),
    executedPaper: executed.length,
    blockedByRisk: rows.filter((r) => r.executionStatus === "BLOCKED_BY_RISK").length,
    rejectedByRisk: rows.filter((r) => r.riskResult === "REJECTED").length,
    closedLinkedTrades: closed.length,
    wins, losses,
    winRate: closed.length ? Math.round((wins / closed.length) * 10000) / 100 : null,
    realizedPnl: Math.round(realizedPnl * 100) / 100,
    lastDecisionAt: rows[0]?.createdAt?.toISOString?.() ?? null,
    note: "Win rate and P&L come only from real closed paper trades linked to executed Chief decisions. Small samples are not statistically meaningful.",
  };
  return {
    agent: {
      id: "CHIEF_TRADING_AGENT", name: getOrgNode("CHIEF_TRADING_AGENT")?.name ?? "Chief Trading Agent",
      reportsTo: "BOSS", schema: "alpha_os_chief_decision_v1",
      workflow: [
        "Receive question/opportunity", "Identify exchange, instrument, timeframe, context", "Collect verified labelled market data",
        "Request subordinate analyses", "Generate trading candidates (directional, options, WAIT)", "Evaluate every candidate quantitatively",
        "Compare against WAIT / NO TRADE", "Compute confidence (probabilities only when justified)", "Generate structured decision",
        "Send to independent Risk Management Agent", "Receive approval/rejection/modification", "Forward approved PAPER instruction to Execution",
        "Monitor outcome", "Record actual result and decision quality", "Report to Boss",
      ],
    },
    hierarchy: getHierarchyTree(),
    hierarchyValidation: validateHierarchy(),
    providers: providerStatus(),
    stats,
    decisions,
  };
}

export async function listChiefDecisions(symbol: string | null, limit = 50) {
  const rows = await db.chiefDecision.findMany({
    where: symbol ? { symbol: symbol.toUpperCase() } : undefined,
    orderBy: { createdAt: "desc" }, take: Math.min(200, Math.max(1, limit)),
  });
  return rows.map((r) => ({
    id: r.id, decisionId: r.decisionId, symbol: r.symbol, action: r.action,
    selectedCandidateId: r.selectedCandidateId, riskResult: r.riskResult,
    executionStatus: r.executionStatus, orderId: r.orderId, createdAt: r.createdAt.toISOString(),
    decision: parseJson<any>(r.decisionJson, {}),
  }));
}

export async function chiefHealth() {
  return { engine: engineTransportHealth(), providers: providerStatus() };
}
