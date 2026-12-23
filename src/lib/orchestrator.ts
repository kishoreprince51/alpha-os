/**
 * COMMITTEE WORKFLOW — Stage 3 durable decomposition.
 *
 * The committee pipeline (previously one 641-line blocking function) is now a
 * checkpointed Workflow: INIT → ANALYSTS → DEBATE → DRAFT → RISK_GATE →
 * RED_TEAM → DECISION → PERSIST. Every step persists its output before the
 * next begins; a server restart resumes from the first incomplete step.
 *
 * Preserved invariants from v2:
 *  * every number originates from the Python engine or the database;
 *  * the LLM writes narrative only (strict JSON, grounding-audited, budgeted,
 *    deterministic fallbacks) — the committee never stops because an LLM did;
 *  * the Python risk gate is binding; Red Team can veto; the CEO cannot
 *    override either;
 *  * messages, evidence and audit history are persisted exactly as before.
 */
import { db } from "@/lib/db";
import { getCapitalSnapshotForAgent, checkCapitalOrder } from "@/lib/capital";
import { runEngine } from "@/lib/engine";
import { getBars, resampleWeekly, resampleHourly } from "@/lib/prices";
import { evaluateProposal, getRiskConfig, computeAccountState, configToEngine } from "@/lib/risklib";
import { llmJson } from "@/lib/llm";
import { audit } from "@/lib/audit";
import { emit, setTyping } from "@/lib/office/bus";
import { createWorkflow, executeWorkflow, registerWorkflowKind } from "@/lib/workflow/engine";
import { istDayKey } from "@/lib/office/state";

type Verdict = "BULLISH" | "BEARISH" | "NEUTRAL";
type Evidence = { id: string; agent: string; kind: string; data: unknown; ts: string; source: string };
type AnalystOut = {
  role: string; name: string; verdict: Verdict; confidence: number;
  content: string; evidenceIds: string[];
};

const SIGN: Record<Verdict, number> = { BULLISH: 1, BEARISH: -1, NEUTRAL: 0 };

function clamp(x: number, lo: number, hi: number) { return Math.max(lo, Math.min(hi, x)); }
function r2(x: number) { return Math.round(x * 100) / 100; }

/** Permanent failure — retrying will never help (bad symbol, no data). */
class PermanentError extends Error {
  permanent = true;
  code: string;
  constructor(code: string, msg: string) { super(msg); this.code = code; }
}

async function loadInstrumentContext(symbol?: string) {
  const instrument = symbol
    ? await db.instrument.findUnique({ where: { symbol } })
    : null;
  if (!instrument) throw new PermanentError("INSTRUMENT_NOT_FOUND", `INSTRUMENT_NOT_FOUND: ${symbol}`);
  const [daily, nifty, vix, news, cfg] = await Promise.all([
    getBars(instrument.id, "1d", 500),
    (async () => {
      const n = await db.instrument.findUnique({ where: { symbol: "NIFTY50" } });
      return n ? getBars(n.id, "1d", 500) : [];
    })(),
    (async () => {
      const v = await db.instrument.findUnique({ where: { symbol: "INDIAVIX" } });
      return v ? getBars(v.id, "1d", 500) : [];
    })(),
    db.newsItem.findMany({
      where: {
        OR: [{ instrumentId: instrument.id }, { instrumentId: null }],
        publishedAt: { gte: new Date(Date.now() - 8 * 24 * 3600 * 1000) },
      },
      orderBy: { publishedAt: "desc" }, take: 12,
    }),
    getRiskConfig(),
  ]);
  const intraday5m = await getBars(instrument.id, "5m", 500);
  return { instrument, daily, nifty, vix, news, cfg, intraday5m };
}

// ────────────────────────── Analyst agents (deterministic) ──────────────────────────

function marketAnalyst(regime: any): AnalystOut {
  const ev: Evidence = { id: "EV-MKT", agent: "MARKET_ANALYST", kind: "regime", data: regime, ts: new Date().toISOString(), source: "MOCK" };
  let verdict: Verdict = "NEUTRAL";
  let confidence = 0.45;
  if (regime.regime === "BULL_TRENDING") { verdict = "BULLISH"; confidence = 0.68; }
  else if (regime.regime === "BEAR_TRENDING") { verdict = "BEARISH"; confidence = 0.68; }
  else if (regime.regime === "CRISIS") { verdict = "BEARISH"; confidence = 0.8; }
  else if (regime.regime === "HIGH_VOLATILITY") { verdict = "BEARISH"; confidence = 0.55; }
  const content = [
    `Market regime: ${regime.regime} (vol_state ${regime.vol_state}`,
    regime.vix != null ? `, India VIX ${regime.vix}` : ", VIX unavailable",
    `). 60d index return ${regime.ret_60d_pct}%.`,
    `Strategy fit note: ${regime.strategy_fit.note}`,
  ].join(" ");
  return { role: "MARKET_ANALYST", name: "Market Analyst", verdict, confidence, content, evidenceIds: [ev.id] };
}

function technicalAnalyst(snap: any, confluence: any): { out: AnalystOut; ev: Evidence } {
  const signals: string[] = [];
  let score = 0;
  if (snap.trend_ema === "UP") { score += 1; signals.push("EMA20>EMA50 (daily uptrend)"); } else { score -= 1; signals.push("EMA20<EMA50 (daily downtrend)"); }
  if ((snap.rsi14 ?? 50) > 60 && (snap.rsi14 ?? 50) < 78) { score += 1; signals.push(`RSI ${snap.rsi14} — positive momentum, not extreme`); }
  else if ((snap.rsi14 ?? 50) >= 78) { score -= 1; signals.push(`RSI ${snap.rsi14} — overbought risk`); }
  else if ((snap.rsi14 ?? 50) < 40) { score -= 1; signals.push(`RSI ${snap.rsi14} — weak momentum`); }
  const macdHist = snap.macd?.hist ?? 0;
  const histRising = (snap.macd?.hist ?? 0) > (snap.macd?.hist_prev ?? 0);
  if (macdHist > 0) { score += 1; signals.push(`MACD histogram positive${histRising ? " and rising" : ""}`); }
  else if (macdHist < 0) { score -= 1; signals.push("MACD histogram negative"); }
  if (snap.supertrend?.direction === 1) { score += 1; signals.push(`Supertrend bullish (level ${snap.supertrend.level})`); }
  else { score -= 1; signals.push("Supertrend bearish"); }
  if ((snap.adx14 ?? 0) > 22 && (snap.plus_di ?? 0) > (snap.minus_di ?? 0)) { score += 1; signals.push(`ADX ${snap.adx14} with +DI>-DI — trend strength`); }
  if ((snap.vol_ratio_20 ?? 1) > 1.6) { score += 1; signals.push(`Volume ${snap.vol_ratio_20}× 20-day average — participation`); }
  if (snap.pattern === "BULLISH_ENGULFING" || snap.pattern === "HAMMER") { score += 1; signals.push(`Candle pattern: ${snap.pattern}`); }
  if (snap.pattern === "BEARISH_ENGULFING" || snap.pattern === "SHOOTING_STAR") { score -= 1; signals.push(`Candle pattern: ${snap.pattern}`); }

  const ev: Evidence = {
    id: "EV-TECH", agent: "TECHNICAL_ANALYST", kind: "indicators",
    data: { snapshot: snap, confluence, signal_list: signals, score },
    ts: snap.last_ts, source: "MOCK",
  };
  let verdict: Verdict = "NEUTRAL";
  let confidence = 0.4 + 0.06 * Math.abs(score);
  if (score >= 3) verdict = "BULLISH";
  else if (score <= -3) verdict = "BEARISH";
  else if (score >= 2) { verdict = "BULLISH"; confidence = 0.5; }
  else if (score <= -2) { verdict = "BEARISH"; confidence = 0.5; }
  else confidence = 0.4;
  confidence = clamp(confidence, 0.3, 0.85);
  const conflicts = confluence?.conflicts?.length
    ? ` Multi-timeframe conflicts: ${confluence.conflicts.join("; ")}.`
    : ` Multi-timeframe alignment score ${confluence?.alignment_score ?? "n/a"}.`;
  const content = `Technical read on ${snap.close}: ${signals.slice(0, 5).join("; ")}.${conflicts}`;
  return { out: { role: "TECHNICAL_ANALYST", name: "Technical Analyst", verdict, confidence, content, evidenceIds: [ev.id] }, ev };
}

function fundamentalAnalyst(inst: any, peers: { medianPe: number | null; count: number }): { out: AnalystOut; ev: Evidence } {
  const data = {
    pe: inst.peRatio, pb: inst.pbRatio, roe: inst.roe, de: inst.debtEquity,
    eps_growth: inst.epsGrowthPct, div_yield: inst.divYieldPct,
    mcap_cr: inst.mcapCr, sector: inst.sector,
    sector_median_pe: peers.medianPe, peer_count: peers.count,
    note: "Fundamentals are seeded MOCK values in v1 (labeled).",
  };
  const ev: Evidence = { id: "EV-FUND", agent: "FUNDAMENTAL_ANALYST", kind: "fundamentals", data, ts: new Date().toISOString(), source: "MOCK" };
  if (inst.segment !== "EQ") {
    return { out: { role: "FUNDAMENTAL_ANALYST", name: "Fundamental Analyst", verdict: "NEUTRAL", confidence: 0.3, content: "Index instrument — fundamental scoring not applicable; fundamentals analyst abstains.", evidenceIds: [ev.id] }, ev };
  }
  let score = 0;
  const notes: string[] = [];
  if (peers.medianPe && inst.peRatio) {
    if (inst.peRatio < peers.medianPe * 0.85) { score += 1; notes.push(`P/E ${inst.peRatio} below sector median ${peers.medianPe}`); }
    else if (inst.peRatio > peers.medianPe * 1.25) { score -= 1; notes.push(`P/E ${inst.peRatio} above sector median ${peers.medianPe}`); }
    else notes.push(`P/E ${inst.peRatio} in line with sector median ${peers.medianPe}`);
  }
  if ((inst.roe ?? 0) > 16) { score += 1; notes.push(`ROE ${inst.roe}% — quality earnings`); }
  else if ((inst.roe ?? 0) < 9) { score -= 1; notes.push(`ROE ${inst.roe}% — weak profitability`); }
  if ((inst.debtEquity ?? 0) < 0.6) { score += 1; notes.push(`D/E ${inst.debtEquity} — comfortable leverage`); }
  else if ((inst.debtEquity ?? 0) > 1.4) { score -= 1; notes.push(`D/E ${inst.debtEquity} — elevated leverage`); }
  if ((inst.epsGrowthPct ?? 0) > 12) { score += 1; notes.push(`EPS growth ${inst.epsGrowthPct}%`); }
  else if ((inst.epsGrowthPct ?? 0) < 0) { score -= 1; notes.push(`EPS contracting ${inst.epsGrowthPct}%`); }
  const verdict: Verdict = score >= 2 ? "BULLISH" : score <= -2 ? "BEARISH" : "NEUTRAL";
  const confidence = clamp(0.35 + 0.08 * Math.abs(score), 0.3, 0.7);
  return { out: { role: "FUNDAMENTAL_ANALYST", name: "Fundamental Analyst", verdict, confidence, content: notes.join("; ") || "No fundamental edge detected.", evidenceIds: [ev.id] }, ev };
}

function newsAnalyst(news: any[]): { out: AnalystOut; ev: Evidence } {
  const items = news.map((n) => ({
    headline: n.headline, source: n.source, publishedAt: n.publishedAt?.toISOString?.() ?? n.publishedAt,
    sentiment: n.sentiment, reliability: n.reliability,
    age_hours: Math.round((Date.now() - new Date(n.publishedAt).getTime()) / 3600000),
  }));
  let wsum = 0, rel = 0;
  for (const n of items) { wsum += (n.sentiment ?? 0) * (n.reliability ?? 0.5); rel += (n.reliability ?? 0.5); }
  const weighted = rel > 0 ? wsum / rel : 0;
  const freshest = items.length ? Math.min(...items.map((n) => n.age_hours)) : null;
  const avgRel = items.length ? items.reduce((a, n) => a + (n.reliability ?? 0.5), 0) / items.length : null;
  const data = { items: items.slice(0, 8), weighted_sentiment: r2(weighted), freshest_age_hours: freshest, avg_reliability: avgRel, source_type: "MOCK" };
  const ev: Evidence = { id: "EV-NEWS", agent: "NEWS_ANALYST", kind: "news", data, ts: new Date().toISOString(), source: "MOCK" };
  let verdict: Verdict = "NEUTRAL";
  let confidence = 0.35;
  if (weighted > 0.25) { verdict = "BULLISH"; confidence = clamp(0.35 + weighted * 0.5, 0.4, 0.7); }
  else if (weighted < -0.25) { verdict = "BEARISH"; confidence = clamp(0.35 - weighted * 0.5, 0.4, 0.7); }
  const caveats: string[] = [];
  if (items.length === 0) caveats.push("No recent news available — sentiment read is UNINFORMED.");
  if (freshest != null && freshest > 72) caveats.push(`Freshest item is ${freshest}h old — staleness flagged (source timestamps checked).`);
  if (avgRel != null && avgRel < 0.5) caveats.push(`Average source reliability ${avgRel} is low — treat sentiment with skepticism.`);
  const content = `Weighted news sentiment ${weighted.toFixed(2)} across ${items.length} items (mock-labeled sources). ${caveats.join(" ")}`;
  if (caveats.some((c) => c.startsWith("No recent") || c.startsWith("Freshest"))) confidence = Math.min(confidence, 0.35);
  return { out: { role: "NEWS_ANALYST", name: "News & Sentiment Analyst", verdict, confidence, content, evidenceIds: [ev.id] }, ev };
}

function quantAnalyst(pred: any, modelRun: any): { out: AnalystOut; ev: Evidence } {
  const noEdge = modelRun ? Object.values<any>(modelRun.metrics?.models ?? {}).some((m) => m?.verdict === "NO_EDGE") : true;
  const bestAcc = modelRun
    ? Math.max(0, ...Object.values<any>(modelRun.metrics?.models ?? {}).map((m) => m?.accuracy ?? 0))
    : null;
  const prob = pred?.prob_up;
  const data = { prediction: pred, stored_model_metrics: modelRun?.metrics ?? null, model_status: modelRun?.status ?? "NO_RUN", no_edge_flag: noEdge, best_oos_accuracy: bestAcc };
  const ev: Evidence = { id: "EV-QUANT", agent: "QUANT_ANALYST", kind: "models", data, ts: pred?.ref_ts ?? new Date().toISOString(), source: "MOCK" };
  if (prob == null) {
    return { out: { role: "QUANT_ANALYST", name: "Quantitative Research Analyst", verdict: "NEUTRAL", confidence: 0.3, content: "Model prediction unavailable (insufficient data) — abstains rather than guessing.", evidenceIds: [ev.id] }, ev };
  }
  let verdict: Verdict = "NEUTRAL";
  let confidence = clamp(Math.abs(prob - 0.5) * 2, 0.3, 0.72);
  if (prob > 0.58) verdict = "BULLISH";
  else if (prob < 0.42) verdict = "BEARISH";
  if (noEdge) { confidence = Math.min(confidence, 0.5); }
  const content = `Ensemble P(up over 5 sessions) = ${(prob * 100).toFixed(1)}% (train rows ${pred.train_rows}). ` +
    (noEdge
      ? `Stored walk-forward evaluation shows NO EDGE vs majority baseline (best OOS accuracy ${bestAcc ?? "n/a"}) — confidence capped.`
      : `Stored walk-forward metrics available; accuracy is not a promise of profit.`) +
    ` ${pred.note ?? ""}`;
  return { out: { role: "QUANT_ANALYST", name: "Quantitative Research Analyst", verdict, confidence, content, evidenceIds: [ev.id] }, ev };
}

function fnoAnalyst(chainMetrics: any, liquidity: any): { out: AnalystOut; ev: Evidence } {
  const ev: Evidence = { id: "EV-FNO", agent: "FNO_SPECIALIST", kind: "chain", data: { chainMetrics, liquidity }, ts: new Date().toISOString(), source: "MOCK" };
  const pcr = chainMetrics?.pcr;
  let verdict: Verdict = "NEUTRAL";
  let confidence = 0.4;
  if (pcr != null) {
    if (pcr > 1.05) { verdict = "BULLISH"; confidence = 0.5; }
    else if (pcr < 0.75) { verdict = "BEARISH"; confidence = 0.5; }
  }
  const content = `PCR ${pcr ?? "n/a"} (${chainMetrics?.oi_interpretation ?? "n/a"}); max Call OI at ${chainMetrics?.max_call_oi_strike ?? "-"} / max Put OI at ${chainMetrics?.max_put_oi_strike ?? "-"}. Liquidity: ${liquidity?.ok ? "tradable spreads/OI" : `rejected ${liquidity?.rejected?.length ?? 0} contracts on spread/OI`}. ${chainMetrics?.note ?? ""}`;
  return { out: { role: "FNO_SPECIALIST", name: "F&O Specialist", verdict, confidence, content, evidenceIds: [ev.id] }, ev };
}

// ────────────────────────── Narrative templates (LLM fallback) ──────────────────────────

function bullTemplate(tech: AnalystOut, others: AnalystOut[], snap: any): any {
  const supporters = others.filter((o) => o.verdict === "BULLISH");
  return {
    argument: `Bull case for ${snap.close}: ${tech.content} Supporting: ${supporters.map((s) => `${s.name} — ${s.content}`).join(" ") || "limited secondary support"}.`,
    catalysts: supporters.map((s) => `${s.name}: ${s.content.slice(0, 120)}`),
    invalidation_conditions: [
      `Close below swing support ${(snap.swing_levels?.nearest_support ?? snap.close * 0.97)}`,
      `Daily close below Supertrend level ${(snap.supertrend?.level ?? snap.close * 0.95)}`,
      "Volume fades below 20-day average while price stalls at resistance",
    ],
    sufficient_evidence: supporters.length >= 2,
    cited_evidence_ids: supporters.flatMap((s) => s.evidenceIds),
  };
}

function bearTemplate(tech: AnalystOut, others: AnalystOut[], snap: any): any {
  const attackers = others.filter((o) => o.verdict === "BEARISH");
  return {
    rebuttal: `Bear case: ${attackers.map((s) => `${s.name} — ${s.content}`).join(" ") || "No strong bearish evidence found; resistance overhead remains the primary risk."}`,
    key_risks: [
      `Approaching resistance at ${(snap.swing_levels?.nearest_resistance ?? snap.close * 1.03)} — false-breakout risk`,
      "Multi-timeframe conflict would reduce setup quality",
      "High-impact calendar events can gap prices through stops",
    ],
    invalidation_conditions: ["Sustained volume-backed breakout above range high"],
    contradiction_found: attackers.some((a) => a.role === "NEWS_ANALYST") && attackers.some((a) => a.role === "TECHNICAL_ANALYST"),
    // A deterministic template CANNOT assert evidence sufficiency — claiming
    // true here would fabricate an evidentiary judgement without any model
    // reading the evidence. Honest default: false (insufficient until a real
    // LLM debate judges otherwise).
    sufficient_evidence: false,
    cited_evidence_ids: attackers.flatMap((s) => s.evidenceIds),
  };
}

// ────────────────────────── Grounding audit ──────────────────────────

function extractNumbers(text: string): string[] {
  const matches = text.match(/\d+(?:\.\d+)?/g) ?? [];
  return matches.filter((m) => m.length >= 3 || m.includes("."));
}

function groundingCheck(text: string, evidence: Evidence[]): string[] {
  const evNumbers = new Set<string>();
  const evBlob = JSON.stringify(evidence.map((e) => e.data));
  for (const m of evBlob.match(/\d+(?:\.\d+)?/g) ?? []) evNumbers.add(m);
  const ungrounded = extractNumbers(text).filter((n) => !evNumbers.has(n));
  return ungrounded.slice(0, 10);
}

// ────────────────────────── Step shared helpers ──────────────────────────

/** Append a committee message with DB-derived seq (crash-safe across steps). */
async function msg(sessionId: string, agentRole: string, agentName: string, phase: string, content: string,
                   verdict: string | null, confidence: number | null, evidence: unknown, roundNo = 0) {
  const seq = await db.committeeMessage.count({ where: { sessionId } });
  const saved = await db.committeeMessage.create({
    data: {
      sessionId, seq, agentRole, agentName, phase, roundNo,
      content, verdict, confidence, evidenceJson: JSON.stringify(evidence ?? {}),
    },
  });
  emit({
    type: "message", sessionId, agentRole, agentName,
    content: content.slice(0, 240), ts: saved.createdAt.toISOString(),
  });
  return saved;
}

async function nearestHighImpactHours(sector: string): Promise<number | null> {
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
    now_iso: new Date().toISOString(),
    sector, horizon_days: 7,
  }, 20_000).catch(() => null);
  return res?.nearest_high_impact_hours ?? null;
}

// ────────────────────────── The workflow steps ──────────────────────────

export type MeetingMeta = {
  meetingType?: string;
  title?: string;
  triggeredBy?: string; // USER | CEO | DIAGNOSTIC
};

type Ctx = Parameters<import("@/lib/workflow/engine").StepHandler>[0];

const STEP_INIT: import("@/lib/workflow/engine").StepHandler = async (ctx) => {
  const { symbol, scope, meta } = ctx.input as { symbol: string; scope: "SINGLE" | "SCAN_TOP"; meta: MeetingMeta };
  // fail fast on permanent problems before the meeting opens
  const pre = await loadInstrumentContext(symbol);
  if (pre.daily.length < 70) {
    throw new PermanentError("INSUFFICIENT_DATA", `INSUFFICIENT_DATA: ${pre.daily.length} daily bars for ${symbol}`);
  }
  const session = await db.committeeSession.create({
    data: {
      symbol: symbol ?? null, scope, status: "RUNNING", mode: "FALLBACK", configJson: "{}",
      meetingType: meta.meetingType ?? null,
      title: meta.title ?? (symbol ? `Committee review — ${symbol}` : "Committee session"),
      triggeredBy: meta.triggeredBy ?? "USER",
    },
  });
  await ctx.setSessionId(session.id);
  emit({
    type: "meeting", sessionId: session.id,
    title: session.title ?? "Committee session", status: "RUNNING",
    symbol: symbol ?? null, decision: null, ts: new Date().toISOString(),
  });
  await msg(session.id, "MASTER_MANAGER", "Master Investment Manager", "ANALYSIS",
    `Session opened for ${pre.instrument.symbol} (${pre.instrument.exchange} ${pre.instrument.segment}). Evidence collection started. Default mode: RESEARCH ONLY.`,
    null, null, { scope, llm_budget: 8 });
  return { output: { symbol, sessionId: session.id, instrumentId: pre.instrument.id } };
};

const STEP_ANALYSTS: import("@/lib/workflow/engine").StepHandler = async (ctx) => {
  const { symbol } = ctx.input as { symbol: string };
  const sessionId = ctx.sessionId!;
  const c = await loadInstrumentContext(symbol);
  const { instrument, daily, nifty, vix, news } = c;
  // CAPITAL CONSTITUTION §20: capital is received BEFORE candidate generation.
  const capital = await getCapitalSnapshotForAgent("PAPER").catch(() => null);

  const weekly = resampleWeekly(daily);
  const hourly = resampleHourly(c.intraday5m.slice(-2000));
  const [snapD, snapW, snapN, regime, quantPred, chain] = await Promise.all([
    runEngine<any>("indicators", { bars: daily, timeframe: "1d" }, 60_000),
    runEngine<any>("indicators", { bars: weekly, timeframe: "1w" }, 60_000),
    runEngine<any>("indicators", { bars: nifty, timeframe: "1d" }, 60_000).catch(() => null),
    runEngine<any>("regime.classify", { index_bars: nifty, vix_bars: vix }, 60_000).catch(() => null),
    runEngine<any>("quant.predict", { bars: daily, horizon: 5 }, 90_000).catch((e) => ({ error: String(e.code ?? e.message) })),
    instrument.hasFno
      ? runEngine<any>("mock.chain", { symbol: instrument.symbol, spot: daily[daily.length - 1].c }, 60_000)
          .then((ch) => Promise.all([
            runEngine<any>("fno.chain_metrics", { chain: ch.chain, spot: ch.spot }, 30_000),
            runEngine<any>("fno.liquidity", { chain: ch.chain }, 30_000),
          ])).catch(() => null)
      : Promise.resolve(null),
  ]);
  const confluence = await runEngine<any>("confluence", { snapshots: { "1w": snapW, "1d": snapD } }, 30_000);
  const modelRun = await db.modelRun.findFirst({
    where: { OR: [{ instrumentSymbol: instrument.symbol }, { instrumentSymbol: null }], status: "COMPLETE" },
    orderBy: { trainedAt: "desc" },
  });

  const analystEvidences: Evidence[] = [];
  const push = (e: Evidence) => { analystEvidences.push(e); return e; };
  const marketEv = regime ? push({ id: "EV-MKT", agent: "MARKET_ANALYST", kind: "regime", data: regime, ts: new Date().toISOString(), source: "MOCK" }) : null;
  const mkt = regime ? marketAnalyst(regime) : { role: "MARKET_ANALYST", name: "Market Analyst", verdict: "NEUTRAL" as Verdict, confidence: 0.3, content: "Regime engine unavailable — abstains.", evidenceIds: [] };
  if (regime) mkt.evidenceIds = ["EV-MKT"];
  const techRes = technicalAnalyst(snapD.snapshot, confluence.confluence);
  push(techRes.ev);
  const peers = await db.instrument.findMany({ where: { sector: instrument.sector, segment: "EQ" }, select: { peRatio: true } });
  const medianPe = (() => {
    const vals = peers.map((p) => p.peRatio).filter((v): v is number => v != null).sort((a, b) => a - b);
    return vals.length ? vals[Math.floor(vals.length / 2)] : null;
  })();
  const fundRes = fundamentalAnalyst(instrument, { medianPe, count: peers.length });
  push(fundRes.ev);
  const newsRes = newsAnalyst(news);
  push(newsRes.ev);
  const quantRes = quantAnalyst(quantPred, modelRun);
  push(quantRes.ev);
  let fnoWrap: { out: AnalystOut; ev: Evidence } | null = null;
  if (chain) { fnoWrap = fnoAnalyst(chain[0], chain[1]); push(fnoWrap.ev); }

  const analysts = [mkt, techRes.out, fundRes.out, newsRes.out, quantRes.out, ...(fnoWrap ? [fnoWrap.out] : [])].filter(Boolean) as AnalystOut[];
  for (const a of analysts) {
    await msg(sessionId, a.role, a.name, "ANALYSIS", a.content, a.verdict, a.confidence,
      { evidence_ids: a.evidenceIds, detail: analystEvidences.find((e) => a.evidenceIds.includes(e.id))?.data });
  }

  // weighted vote
  const profiles = await db.agentProfile.findMany();
  const weightOf = (role: string) => profiles.find((p) => p.role === role)?.weight ?? 1;
  let num = 0, den = 0;
  for (const a of analysts) {
    const w = weightOf(a.role);
    num += w * a.confidence * SIGN[a.verdict];
    den += w * a.confidence;
  }
  const masterScore = den > 0 ? num / den : 0;
  const bullCount = analysts.filter((a) => a.verdict === "BULLISH").length;
  const bearCount = analysts.filter((a) => a.verdict === "BEARISH").length;

  const evidencePack = analystEvidences.map((e) => ({ id: e.id, agent: e.agent, kind: e.kind, data: e.data }));
  const compactPack = JSON.stringify(evidencePack).slice(0, 12000);
  const snap = snapD.snapshot;
  return {
    output: {
      symbol, analysts, masterScore: r2(masterScore), bullCount, bearCount,
      compactPack, evidencePack, capital,
      snapEssentials: {
        close: snap.close, atr14: snap.atr14, last_ts: snap.last_ts,
        swing_levels: snap.swing_levels, supertrend: snap.supertrend, rsi14: snap.rsi14,
      },
      hasFno: !!fnoWrap,
      verdicts: {
        market: mkt.verdict, technical: techRes.out.verdict, fundamentals: fundRes.out.verdict,
        news: newsRes.out.verdict, quant: quantRes.out.verdict, ...(fnoWrap ? { fno: fnoWrap.out.verdict } : {}),
      },
    },
  };
};

const STEP_DEBATE: import("@/lib/workflow/engine").StepHandler = async (ctx) => {
  const sessionId = ctx.sessionId!;
  const a = ctx.outputs.ANALYSTS as any;
  const llmSession = { budgetLeft: 8, callsUsed: 0 };
  setTyping("BULL_RESEARCHER", sessionId, true);
  const bullLlm = await llmJson<any>(llmSession,
    "You are the Bull Researcher on an investment committee. Build the STRONGEST case FOR a long position using ONLY the supplied evidence.",
    `EVIDENCE (JSON, may be truncated):\n${a.compactPack}\n\nRespond as JSON: {"argument": str, "catalysts": [str], "invalidation_conditions": [str], "sufficient_evidence": bool, "cited_evidence_ids": [str]}`);
  setTyping("BULL_RESEARCHER", sessionId, false);
  setTyping("BEAR_RESEARCHER", sessionId, true);
  const bearLlm = await llmJson<any>(llmSession,
    "You are the Bear Researcher on an investment committee. Challenge the bullish case rigorously using ONLY the supplied evidence; find contradictions and downside risks.",
    `EVIDENCE (JSON, may be truncated):\n${a.compactPack}\n\nBull's task: build the long case. Respond as JSON: {"rebuttal": str, "key_risks": [str], "invalidation_conditions": [str], "contradiction_found": bool, "sufficient_evidence": bool, "cited_evidence_ids": [str]}`);
  setTyping("BEAR_RESEARCHER", sessionId, false);
  const usedLlm = !!(bullLlm || bearLlm);
  const techOut = a.analysts.find((x: any) => x.role === "TECHNICAL_ANALYST") ?? a.analysts[0];
  const bull = bullLlm ?? bullTemplate(techOut, a.analysts, a.snapEssentials);
  const bear = bearLlm ?? bearTemplate(techOut, a.analysts, a.snapEssentials);
  await msg(sessionId, "BULL_RESEARCHER", "Bull Researcher", "DEBATE",
    bull.argument ?? "", "BULLISH", clamp(0.4 + a.bullCount * 0.08, 0.4, 0.8),
    { source: usedLlm && bullLlm ? "LLM" : "TEMPLATE", ...bull }, 1);
  await msg(sessionId, "BEAR_RESEARCHER", "Bear Researcher", "DEBATE",
    bear.rebuttal ?? "", "BEARISH", clamp(0.4 + a.bearCount * 0.08, 0.4, 0.8),
    { source: usedLlm && bearLlm ? "LLM" : "TEMPLATE", ...bear }, 1);
  return { output: { bull, bear, usedLlm, llmCallsUsed: llmSession.callsUsed } };
};

const STEP_DRAFT: import("@/lib/workflow/engine").StepHandler = async (ctx) => {
  const a = ctx.outputs.ANALYSTS as any;
  const sessionId = ctx.sessionId!;
  const snap = a.snapEssentials;
  const close = snap.close as number;
  const atr = Math.max(snap.atr14 ?? close * 0.02, close * 0.008);
  const direction = a.masterScore > 0.35 ? "BUY" : a.masterScore < -0.35 ? "SELL" : null;
  let draft: any = null;
  if (direction === "BUY") {
    const stop = Math.min(snap.swing_levels?.nearest_support ?? close - 2 * atr, close - 1.2 * atr);
    const riskLeg = close - stop;
    draft = {
      side: "BUY", entry: close, entry_zone: [r2(close - 0.25 * atr), r2(close + 0.25 * atr)],
      stop_loss: r2(stop), target_1: r2(close + 2 * riskLeg), target_2: r2(close + 3 * riskLeg),
    };
  } else if (direction === "SELL") {
    const stop = Math.max(snap.swing_levels?.nearest_resistance ?? close + 2 * atr, close + 1.2 * atr);
    const riskLeg = stop - close;
    draft = {
      side: "SELL", entry: close, entry_zone: [r2(close - 0.25 * atr), r2(close + 0.25 * atr)],
      stop_loss: r2(stop), target_1: r2(close - 2 * riskLeg), target_2: r2(close - 3 * riskLeg),
    };
  }
  if (!draft) {
    await msg(sessionId, "RISK_MANAGER", "Risk Manager", "RISK",
      "No trade drafted — directional conviction below threshold. Risk gate not invoked (nothing to gate).",
      "NO_PROPOSAL", null, { master_score: a.masterScore });
  }
  return { output: { draft, direction } };
};

const STEP_RISK_GATE: import("@/lib/workflow/engine").StepHandler = async (ctx) => {
  const { symbol } = ctx.input as { symbol: string };
  const a = ctx.outputs.ANALYSTS as any;
  const d = ctx.outputs.DRAFT as any;
  const sessionId = ctx.sessionId!;
  if (!d.draft) return { skip: "no draft — nothing to gate" };
  const instrument = await db.instrument.findUnique({ where: { symbol } });
  if (!instrument) throw new PermanentError("INSTRUMENT_NOT_FOUND", symbol);
  const lastBarAgeH = (Date.now() - new Date(a.snapEssentials.last_ts).getTime()) / 3600000;
  const eventWithin = await nearestHighImpactHours(instrument.sector);
  const riskVerdict = await evaluateProposal({
    symbol: instrument.symbol, sector: instrument.sector, side: d.draft.side,
    entry: d.draft.entry, stop: d.draft.stop_loss, target1: d.draft.target_1,
    lot: instrument.lotSize, event_within_hours: eventWithin,
    ref_price: a.snapEssentials.close, stale_bars_hours: lastBarAgeH,
  });
  await msg(sessionId, "RISK_MANAGER", "Risk Manager", "RISK",
    `Deterministic risk engine verdict: ${riskVerdict.verdict}. ${riskVerdict.checks.filter((c: any) => !c.passed).map((c: any) => c.name).join(", ") || "All checks passed."} Position size ${riskVerdict.position_size}, max loss ₹${riskVerdict.max_loss_estimate}. The Risk Manager narrates but cannot modify sizing or limits.`,
    riskVerdict.verdict, null, riskVerdict);
  const blockedReasons = riskVerdict.verdict !== "ALLOWED"
    ? riskVerdict.checks.filter((c: any) => !c.passed).map((c: any) => `${c.name}: ${c.detail}`)
    : [];
  return { output: { riskVerdict, blockedReasons, eventWithinHours: eventWithin, staleHours: lastBarAgeH } };
};

const STEP_RED_TEAM: import("@/lib/workflow/engine").StepHandler = async (ctx) => {
  const a = ctx.outputs.ANALYSTS as any;
  const d = ctx.outputs.DRAFT as any;
  const rg = ctx.outputs.RISK_GATE as any | undefined;
  const db8 = ctx.outputs.DEBATE as any;
  const sessionId = ctx.sessionId!;
  const staleHours = rg?.staleHours ?? (Date.now() - new Date(a.snapEssentials.last_ts).getTime()) / 3600000;
  const ungroundedBull = db8.usedLlm ? groundingCheck(db8.bull.argument ?? "", a.evidencePack) : [];
  const ungroundedBear = db8.usedLlm ? groundingCheck(db8.bear.rebuttal ?? "", a.evidencePack) : [];
  const redFindings: string[] = [];
  let redVerdict: "SUPPORT" | "CHALLENGE" | "VETO" = "SUPPORT";
  if (staleHours > 72) { redVerdict = "VETO"; redFindings.push(`DATA STALE: last bar ${Math.round(staleHours)}h old (>72h) — recommendations disabled on stale data.`); }
  else if (staleHours > 36) { redVerdict = "CHALLENGE"; redFindings.push(`Data freshness marginal: last bar ${Math.round(staleHours)}h old.`); }
  if (ungroundedBull.length > 2 || ungroundedBear.length > 2) {
    redVerdict = "VETO";
    redFindings.push(`HALLUCINATION RISK: ungrounded numbers in LLM narrative (bull: ${ungroundedBull.join(", ") || "none"}; bear: ${ungroundedBear.join(", ") || "none"}).`);
  }
  if (a.bullCount >= 4 && a.analysts.every((x: any) => x.confidence < 0.6)) {
    redFindings.push("CONSENSUS-WITHOUT-EVIDENCE pattern: broad agreement but uniformly low confidence — treat as weak signal.");
    if (redVerdict === "SUPPORT") redVerdict = "CHALLENGE";
  }
  const modelRun = await db.modelRun.findFirst({
    where: { OR: [{ instrumentSymbol: a.symbol }, { instrumentSymbol: null }], status: "COMPLETE" },
    orderBy: { trainedAt: "desc" },
  });
  const modelMetrics = modelRun ? (JSON.parse(modelRun.metricsJson || "{}") as any) : null;
  const noEdge = modelMetrics ? Object.values<any>(modelMetrics.models ?? {}).some((m) => m?.verdict === "NO_EDGE") : true;
  if (noEdge && Math.abs(a.masterScore) < 0.6) {
    redFindings.push("Quantitative models show NO out-of-sample edge — directional conviction must come from converging non-model evidence.");
    if (redVerdict === "SUPPORT") redVerdict = "CHALLENGE";
  }
  if (d.draft && rg?.riskVerdict?.verdict !== "ALLOWED") {
    redVerdict = "VETO";
    redFindings.push("Risk engine BLOCKED the draft — Red Team endorses NO_TRADE (risk engine authority is final).");
  }
  const evHours = rg?.eventWithinHours ?? null;
  if (d.draft && evHours != null && evHours <= 4) {
    redFindings.push(`High-impact event within ${evHours}h — new entries restricted (event window rule).`);
    if (redVerdict === "SUPPORT") redVerdict = "CHALLENGE";
  }
  setTyping("RED_TEAM", sessionId, true);
  const llmSession = { budgetLeft: Math.max(0, 8 - (db8.llmCallsUsed ?? 0)), callsUsed: 0 };
  const redLlm = await llmJson<any>(llmSession,
    "You are the independent Red Team auditor of an investment committee. In one short paragraph, state the single strongest objection to the proposed decision based ONLY on the evidence. If the evidence is genuinely strong, say SUPPORT and why.",
    `EVIDENCE:\n${a.compactPack}\n\nWeighted master score: ${a.masterScore.toFixed(2)} (bull ${a.bullCount} / bear ${a.bearCount} analysts). Red-team deterministic findings: ${JSON.stringify(redFindings)}\n\nRespond as JSON: {"objection": str, "strongest_risk": str, "stance": "SUPPORT"|"CHALLENGE"|"VETO"}`);
  setTyping("RED_TEAM", sessionId, false);
  await msg(sessionId, "RED_TEAM", "Red Team", "AUDIT",
    redLlm?.objection ?? `Deterministic adversarial review: ${redFindings.join(" ") || "No material objections found; evidence cross-checks passed."}`,
    redVerdict, null,
    { deterministic_findings: redFindings, ungrounded_bull: ungroundedBull, ungrounded_bear: ungroundedBear, llm_stance: redLlm?.stance ?? null, event_hours: evHours });
  return { output: { redFindings, redVerdict, llmCallsUsed: (db8.llmCallsUsed ?? 0) + llmSession.callsUsed } };
};

const STEP_DECISION: import("@/lib/workflow/engine").StepHandler = async (ctx) => {
  const a = ctx.outputs.ANALYSTS as any;
  const d = ctx.outputs.DRAFT as any;
  const rg = ctx.outputs.RISK_GATE as any | undefined;
  const rt = ctx.outputs.RED_TEAM as any;
  const sessionId = ctx.sessionId!;
  const capital = a.capital ?? null;
  let capitalBlock: string | null = null;
  if (!capital || !capital.canTrade) {
    capitalBlock = "WAIT — INSUFFICIENT ALLOCATED CAPITAL";
  } else if (d.draft) {
    const qty = Number(rg?.riskVerdict?.position_size ?? 0);
    const entry = Number(d.draft.entry ?? 0);
    const sym = String((ctx.input as any).symbol ?? "");
    if (qty > 0 && entry > 0) {
      const chk = await checkCapitalOrder({
        instrumentClass: "EQUITY", symbol: sym, side: d.draft.side, qty, price: entry,
        stopLossPrice: Number(d.draft.stop_loss ?? 0) || undefined,
      }).catch(() => null);
      if (!chk || !chk.ok) {
        capitalBlock = `WAIT — INSUFFICIENT ALLOCATED CAPITAL${chk?.code ? `: ${chk.code}` : ""}${chk?.detail ? ` — ${chk.detail}` : ""}`;
      }
    }
  }
  let decision: "BUY" | "SELL" | "HOLD" | "NO_TRADE";
  let reason: string;
  if (capitalBlock) {
    decision = "NO_TRADE";
    reason = capitalBlock;
  } else if (!d.draft) {
    decision = Math.abs(a.masterScore) < 0.2 ? "NO_TRADE" : "HOLD";
    reason = `Weighted committee score ${a.masterScore.toFixed(2)} (bull ${a.bullCount} / bear ${a.bearCount}) is below the conviction threshold (±0.35) — no trade drafted. Evidence conflicts or neutrality dominate; patience is a position.`;
  } else if (rg?.riskVerdict?.verdict !== "ALLOWED") {
    decision = "NO_TRADE";
    reason = `Risk engine BLOCKED the trade: ${rg.blockedReasons.join(" | ")}`;
  } else if (rt.redVerdict === "VETO") {
    decision = "NO_TRADE";
    reason = `Red Team VETO: ${rt.redFindings.join(" ")}`;
  } else if (rt.redVerdict === "CHALLENGE" && Math.abs(a.masterScore) < 0.55) {
    decision = "HOLD";
    reason = `Committee leans ${a.masterScore > 0 ? "bullish" : "bearish"} (score ${a.masterScore.toFixed(2)}) but Red Team raised unresolved objections: ${rt.redFindings.join(" ")} — wait for confirmation.`;
  } else {
    decision = d.draft.side as "BUY" | "SELL";
    reason = `Weighted committee score ${a.masterScore.toFixed(2)} (bull ${a.bullCount} / bear ${a.bearCount}); risk engine ALLOWED with position size ${rg.riskVerdict.position_size} and max loss ₹${rg.riskVerdict.max_loss_estimate}; Red Team ${rt.redVerdict}${rt.redFindings.length ? ` (${rt.redFindings.join(" ")})` : ""}.`;
  }
  setTyping("MASTER_MANAGER", sessionId, true);
  const llmSession = { budgetLeft: Math.max(0, 8 - (rt.llmCallsUsed ?? 0)), callsUsed: 0 };
  const masterLlm = await llmJson<any>(llmSession,
    "You are the Master Investment Manager. Phrase the final committee decision in 2-3 professional sentences. You MUST NOT contradict the deterministic decision, numbers, or add new facts.",
    `DECISION: ${decision}\nDETERMINISTIC REASON: ${reason}\nKEY EVIDENCE SUMMARY: market=${a.verdicts.market}, technical=${a.verdicts.technical}, fundamentals=${a.verdicts.fundamentals}, news=${a.verdicts.news}, quant=${a.verdicts.quant}${a.verdicts.fno ? `, fno=${a.verdicts.fno}` : ""}\n\nRespond as JSON: {"final_statement": str, "operator_guidance": str}`);
  setTyping("MASTER_MANAGER", sessionId, false);
  const finalStatement = masterLlm?.final_statement ?? reason;
  await msg(sessionId, "MASTER_MANAGER", "Master Investment Manager", "DECISION",
    `DECISION: ${decision}. ${finalStatement} Operator guidance: ${masterLlm?.operator_guidance ?? "You decide. The system only researches; you approve or reject."}`,
    decision, clamp(Math.abs(a.masterScore), 0, 1), { deterministic_reason: reason, master_score: a.masterScore, llm_used: !!masterLlm });
  return { output: { decision, reason, finalStatement, llmUsed: !!masterLlm } };
};

const STEP_PERSIST: import("@/lib/workflow/engine").StepHandler = async (ctx) => {
  const { symbol, meta } = ctx.input as { symbol: string; meta?: MeetingMeta };
  const a = ctx.outputs.ANALYSTS as any;
  const d = ctx.outputs.DRAFT as any;
  const rg = ctx.outputs.RISK_GATE as any | undefined;
  const rt = ctx.outputs.RED_TEAM as any;
  const dec = ctx.outputs.DECISION as any;
  const db8 = ctx.outputs.DEBATE as any;
  const sessionId = ctx.sessionId!;
  const instrument = await db.instrument.findUnique({ where: { symbol } });
  if (!instrument) throw new PermanentError("INSTRUMENT_NOT_FOUND", symbol);

  const payload = {
    instrument: instrument.symbol,
    exchange: instrument.exchange,
    segment: instrument.segment,
    recommendation: dec.decision,
    strategy: dec.decision === "BUY" || dec.decision === "SELL" ? "Committee consensus + ATR risk frame" : "Observation (no trade)",
    timeframe: "swing (daily, 5-10 sessions)",
    market_price: a.snapEssentials.close,
    entry_zone: d.draft?.entry_zone ?? null,
    stop_loss: d.draft?.stop_loss ?? null,
    target_1: d.draft?.target_1 ?? null,
    target_2: d.draft?.target_2 ?? null,
    risk_reward_ratio: d.draft ? r2(Math.abs((d.draft.target_1 - d.draft.entry) / (d.draft.entry - d.draft.stop_loss))) : null,
    position_size: rg?.riskVerdict?.position_size ?? null,
    maximum_loss_estimate: rg?.riskVerdict?.max_loss_estimate ?? null,
    confidence_score: r2(Math.abs(a.masterScore)),
    data_timestamp: a.snapEssentials.last_ts,
    supporting_evidence: a.evidencePack,
    bullish_arguments: db8.bull.argument ? [{ text: db8.bull.argument, source: db8.usedLlm ? "LLM" : "TEMPLATE", invalidations: db8.bull.invalidation_conditions }] : [],
    bearish_arguments: db8.bear.rebuttal ? [{ text: db8.bear.rebuttal, source: db8.usedLlm ? "LLM" : "TEMPLATE", risks: db8.bear.key_risks }] : [],
    invalidation_conditions: [...(db8.bull.invalidation_conditions ?? []), ...(db8.bear.invalidation_conditions ?? [])].slice(0, 6),
    risk_warnings: [
      ...(rg?.riskVerdict?.checks ?? []).filter((c: any) => !c.passed).map((c: any) => `${c.name}: ${c.detail}`),
      ...(rt.redFindings ?? []),
      "AI research output is not investment advice. Past or simulated performance never guarantees future results.",
    ],
    agents_participated: [...a.analysts.map((x: any) => x.role), "BULL_RESEARCHER", "BEAR_RESEARCHER", "RISK_MANAGER", "RED_TEAM", "MASTER_MANAGER"],
    final_decision_reason: dec.reason,
    master_score: a.masterScore,
    bull_analysts: a.bullCount,
    bear_analysts: a.bearCount,
    committee_mode: db8.usedLlm ? "LLM" : "FALLBACK",
    capital: a.capital ?? null,
    capital_constitution: "Boss-assigned capital is the absolute maximum trading budget; enforced by the backend Capital Enforcement Engine.",
  };
  const rec = await db.recommendation.create({
    data: {
      sessionId, instrumentId: instrument.id,
      payloadJson: JSON.stringify(payload),
      recommendation: dec.decision,
      strategy: payload.strategy, timeframe: payload.timeframe,
      entryLow: d.draft?.entry_zone?.[0] ?? null, entryHigh: d.draft?.entry_zone?.[1] ?? null,
      stopLoss: d.draft?.stop_loss ?? null, target1: d.draft?.target_1 ?? null, target2: d.draft?.target_2 ?? null,
      riskReward: payload.risk_reward_ratio,
      positionSize: rg?.riskVerdict?.position_size ?? null,
      maxLossEstimate: rg?.riskVerdict?.max_loss_estimate ?? null,
      confidenceScore: payload.confidence_score,
      dataTimestamp: new Date(a.snapEssentials.last_ts),
      status: dec.decision === "BUY" || dec.decision === "SELL" ? "PROPOSED" : "EXPIRED",
    },
  });

  const horizonDays = 5;
  const predRows = (a.analysts as AnalystOut[])
    .filter((x) => x.verdict !== "NEUTRAL" && x.role !== "MASTER_MANAGER")
    .map((x) => ({
      agentRole: x.role,
      instrumentId: instrument.id,
      sessionId,
      direction: x.verdict === "BULLISH" ? "UP" : "DOWN",
      confidence: x.confidence,
      horizonDays,
      refPrice: a.snapEssentials.close,
      resolveAfter: new Date(Date.now() + (horizonDays + 2) * 24 * 3600 * 1000),
    }));
  if (predRows.length) await db.agentPrediction.createMany({ data: predRows });

  const sessionRow = await db.committeeSession.findUnique({ where: { id: sessionId } });
  await db.committeeSession.update({
    where: { id: sessionId },
    data: {
      status: "COMPLETE", mode: db8.usedLlm ? "LLM" : "FALLBACK",
      decision: dec.decision, recommendationId: rec.id,
      finishedAt: new Date(),
      durationMs: sessionRow?.startedAt ? Date.now() - sessionRow.startedAt.getTime() : null,
      llmCalls: (rt.llmCallsUsed ?? 0) + (dec.llmUsed ? 1 : 0),
    },
  });
  // ── Decision Accountability Ledger (Alpha 3.0 §14): immutable record of
  //    what was known, who contributed, what was expected. Never rewritten. ──
  {
    const { recordDecision } = await import("@/lib/ledger");
    await recordDecision({
      recommendationId: rec.id,
      sessionRef: sessionId,
      decision: dec.decision,
      contributingDepts: ["MARKET_INTEL", "TECH_RESEARCH", "QUANT_RESEARCH", "FNO_RESEARCH", "RISK_MGMT", "PORTFOLIO", "KNOWLEDGE_QA"],
      supportingAgents: payload.agents_participated,
      dataAvailable: {
        data_timestamp: a.snapEssentials.last_ts,
        market_price: a.snapEssentials.close,
        evidence_pack_keys: Object.keys(a.evidencePack ?? {}),
        committee_mode: db8.usedLlm ? "LLM" : "FALLBACK",
        data_honesty: "prices are SIMULATED (MOCK) or UNOFFICIAL (Yahoo) — labelled as such",
      },
      riskAssessment: {
        verdict: rg?.riskVerdict?.verdict ?? "N/A",
        checks_total: rg?.riskVerdict?.checks?.length ?? 0,
        checks_failed: (rg?.riskVerdict?.checks ?? []).filter((c: any) => !c.passed).length,
        max_loss_estimate: rg?.riskVerdict?.max_loss_estimate ?? null,
      },
      disagreements: {
        bull_analysts: a.bullCount,
        bear_analysts: a.bearCount,
        bear_argued: !!db8.bear.rebuttal,
        red_team_findings: rt.redFindings ?? [],
      },
      expectedOutcome: dec.decision === "NO_TRADE" || dec.decision === "HOLD"
        ? `Evidence insufficient or balanced (master score ${a.masterScore.toFixed(2)}): expected drift within the ATR frame over ~5 sessions; deliberately no position.`
        : `${dec.decision} ${instrument.symbol}: entry zone ${JSON.stringify(d.draft?.entry_zone)} with stop ₹${d.draft?.stop_loss}, target ₹${d.draft?.target_1}; risk/reward ${payload.risk_reward_ratio}. Expected to be evaluated against actual paper outcome — not a profit promise.`,
      masterScore: a.masterScore,
    });
  }
  emit({
    type: "meeting", sessionId, title: sessionRow?.title ?? "Committee session",
    status: "COMPLETE", symbol: instrument.symbol, decision: dec.decision, ts: new Date().toISOString(),
  });
  await audit("AGENT:MASTER_MANAGER", "COMMITTEE_DECISION", "Recommendation", rec.id,
    `${dec.decision} on ${instrument.symbol} (score ${a.masterScore.toFixed(2)}, mode ${db8.usedLlm ? "LLM" : "FALLBACK"})`,
    { decision: dec.decision, master_score: a.masterScore });

  // ── Investment Office v4: link this REAL execution record to today's
  //    assignments (only matching symbol/day complete — never fabricated), and
  //    index the transcript + recommendation into the CEO knowledge base. ──
  {
    const [{ syncAssignmentExecution }, { indexDocument }] = await Promise.all([
      import("@/lib/office/assignments"),
      import("@/lib/office/knowledge"),
    ]);
    const transcriptMsgs = await db.committeeMessage.findMany({ where: { sessionId }, orderBy: { seq: "asc" } });
    const transcript = transcriptMsgs
      .map((m) => `${m.agentName} (${m.phase}${m.verdict ? `, ${m.verdict}` : ""}): ${m.content}`)
      .join("\n");
    await indexDocument({
      refType: "MEETING_MESSAGE", refId: sessionId,
      text: `Committee meeting "${sessionRow?.title ?? instrument.symbol}" — ${instrument.symbol}. Decision: ${dec.decision}.\n${transcript}`.slice(0, 12_000),
      deptKey: "TECH_RESEARCH", visibility: "OFFICE",
    }).catch(() => { /* indexing never breaks the session */ });
    await indexDocument({
      refType: "RECOMMENDATION", refId: rec.id,
      text: `Recommendation ${dec.decision} — ${instrument.symbol}: entry ${JSON.stringify(d.draft?.entry_zone ?? null)}, SL ₹${d.draft?.stop_loss ?? "?"}, T1 ₹${d.draft?.target_1 ?? "?"}, R:R ${payload.risk_reward_ratio}. Reason: ${dec.reason}`,
      visibility: "OFFICE",
    }).catch(() => {});
    await syncAssignmentExecution({
      symbol: instrument.symbol,
      sessionRef: sessionId,
      outputRef: rec.id,
      findings: [
        { text: `Committee decision ${dec.decision} (master score ${a.masterScore.toFixed(2)}): ${dec.reason}`, label: "DECISION" },
        { text: `${payload.bull_analysts} bullish / ${payload.bear_analysts} bearish analysts; committee mode ${payload.committee_mode}.`, label: "VOTE" },
        ...(d.draft?.entry_zone
          ? [{ text: `Entry zone ₹${d.draft.entry_zone[0]}–₹${d.draft.entry_zone[1]}, SL ₹${d.draft.stop_loss}, T1 ₹${d.draft.target_1} (R:R ${payload.risk_reward_ratio}).`, label: "PLAN" }]
          : []),
      ],
      sources: ["COMMITTEE_SESSION", "LABELED_PRICE_BARS"],
    }).catch(() => { /* assignment sync is best-effort */ });
  }
  return { output: { sessionId, recommendationId: rec.id, decision: dec.decision } };
};

// ────────────────────────── Registration & public API ──────────────────────────

let registered = false;
/** Register the COMMITTEE_DECISION workflow kind (idempotent, module-level). */
export function ensureCommitteeKindsRegistered(): void {
  ensureRegistered();
}
function ensureRegistered(): void {
  if (registered) return;
  registered = true;
  registerWorkflowKind(
    "COMMITTEE_DECISION",
    [
      { name: "INIT", handler: STEP_INIT, maxAttempts: 1 },
      { name: "ANALYSTS", handler: STEP_ANALYSTS },
      { name: "DEBATE", handler: STEP_DEBATE },
      { name: "DRAFT", handler: STEP_DRAFT, maxAttempts: 1 },
      { name: "RISK_GATE", handler: STEP_RISK_GATE, maxAttempts: 2 },
      { name: "RED_TEAM", handler: STEP_RED_TEAM },
      { name: "DECISION", handler: STEP_DECISION },
      { name: "PERSIST", handler: STEP_PERSIST, maxAttempts: 2 },
    ],
    // domain cleanup: a permanently failed workflow must not leave a RUNNING meeting
    async (_workflowId, sessionId, error) => {
      if (!sessionId) return;
      const s = await db.committeeSession.findUnique({ where: { id: sessionId } });
      if (s && s.status === "RUNNING") {
        await db.committeeSession.update({
          where: { id: sessionId },
          data: { status: "FAILED", error: error.slice(0, 500), finishedAt: new Date() },
        });
        emit({ type: "meeting", sessionId, title: s.title ?? "Committee session", status: "FAILED", symbol: s.symbol, decision: null, ts: new Date().toISOString() });
      }
    },
  );
}

export async function runCommittee(
  symbol?: string,
  scope: "SINGLE" | "SCAN_TOP" = "SINGLE",
  meta: MeetingMeta = {},
) {
  ensureRegistered();
  // validate before creating any durable records (clean 404s for bad symbols)
  const inst = symbol ? await db.instrument.findUnique({ where: { symbol } }) : null;
  if (symbol && !inst) throw new Error(`INSTRUMENT_NOT_FOUND: ${symbol}`);

  const trigger = meta.triggeredBy ?? "USER";
  const idemKey = trigger === "CEO" && symbol ? `committee:${symbol}:${istDayKey()}` : undefined;
  const created = await createWorkflow(
    "COMMITTEE_DECISION",
    { symbol, scope, meta },
    { idemKey, trigger },
  );
  if (!created.created) {
    // duplicate CEO-triggered run for this symbol today — return the existing outcome if finished
    const existing = await db.workflow.findUnique({ where: { id: created.workflowId }, include: { steps: true } });
    const persist = existing?.steps.find((s) => s.name === "PERSIST");
    if (existing?.status === "COMPLETED" && persist) {
      const out = JSON.parse(persist.outputJson || "{}");
      return { sessionId: out.sessionId, recommendationId: out.recommendationId, decision: out.decision, duplicate: true };
    }
    return { sessionId: existing?.sessionId ?? null, recommendationId: null, decision: "PENDING", duplicate: true };
  }
  const res = await executeWorkflow(created.workflowId);
  if (res.status !== "COMPLETED") {
    throw new Error(res.error ?? `WORKFLOW_${res.status}`);
  }
  const wf = await db.workflow.findUnique({ where: { id: created.workflowId }, include: { steps: true } });
  const persist = wf?.steps.find((s) => s.name === "PERSIST");
  const out = JSON.parse(persist?.outputJson || "{}");
  return { sessionId: out.sessionId, recommendationId: out.recommendationId, decision: out.decision };
}

/** Account + config summary for the master pre-flight (used by UI overview). */
export async function committeePreflight() {
  const [cfg, account] = await Promise.all([getRiskConfig(), computeAccountState()]);
  return {
    config: configToEngine(cfg),
    account: {
      equity: account.equity, cash: account.cash, today_pnl: account.todayPnl,
      week_pnl: account.weekPnl, consecutive_loss_days: account.consecutiveLossDays,
      open_positions: account.positions.length, price_unavailable: account.priceUnavailable,
    },
  };
}
