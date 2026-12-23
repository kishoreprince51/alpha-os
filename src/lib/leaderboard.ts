/**
 * FEATURE 1 — Agent Performance Leaderboard.
 * Settles matured agent predictions against actual labeled outcomes, computes
 * honest per-agent metrics (hit rate with Bayesian shrinkage, calibration,
 * P&L attribution), derives a transparent rank score and updates the vote
 * weights the Master Manager uses. Frequent-but-noisy predictors are penalized;
 * low samples are capped and flagged.
 */
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

const PRIOR_HITS = 2.0;
const PRIOR_N = 4.0;
const DEADBAND = 0.002; // ±0.2% counts as FLAT

export async function resolveMaturedPredictions(): Promise<number> {
  const due = await db.agentPrediction.findMany({
    where: { resolvedAt: null, resolveAfter: { lte: new Date() } },
    take: 200,
  });
  let resolved = 0;
  for (const p of due) {
    const bar = await db.priceBar.findFirst({
      where: { instrumentId: p.instrumentId, timeframe: "1d", source: { in: ["MOCK", "KITE", "ANGEL", "UPSTOX", "TEJHQ"] }, ts: { gte: p.resolveAfter } },
      orderBy: { ts: "asc" },
    });
    if (!bar) continue;
    const ret = (bar.close - p.refPrice) / p.refPrice;
    let outcome: string;
    if (p.direction === "UP") outcome = ret > DEADBAND ? "HIT" : "MISS";
    else if (p.direction === "DOWN") outcome = ret < -DEADBAND ? "HIT" : "MISS";
    else outcome = Math.abs(ret) <= DEADBAND ? "HIT" : "MISS";
    await db.agentPrediction.update({
      where: { id: p.id },
      data: { resolvedAt: new Date(), outcome, actualReturn: ret },
    });
    resolved++;
  }
  return resolved;
}

function brierFor(predConf: number, predictedUp: boolean, actualUp01: number): number {
  const p = predictedUp ? predConf : 1 - predConf;
  return (p - actualUp01) ** 2;
}

export async function getLeaderboard() {
  const resolved = await resolveMaturedPredictions();
  const profiles = await db.agentProfile.findMany();
  const predictions = await db.agentPrediction.findMany({ where: { resolvedAt: { not: null } } });

  // P&L attribution: closed paper trades → recommendation payload → participating agents
  const trades = await db.paperTrade.findMany({ take: 300, orderBy: { exitAt: "desc" } });
  const recs = new Map<string, any>();
  for (const t of trades) {
    if (!t.recommendationId) continue;
    if (!recs.has(t.recommendationId)) {
      const rec = await db.recommendation.findUnique({ where: { id: t.recommendationId } });
      if (rec) recs.set(t.recommendationId, JSON.parse(rec.payloadJson));
    }
  }
  const pnlByAgent = new Map<string, number>();
  for (const t of trades) {
    if (!t.recommendationId) continue;
    const payload = recs.get(t.recommendationId);
    const roles: string[] = payload?.agents_participated ?? [];
    if (!roles.length) continue;
    const share = t.pnl / roles.length;
    for (const r of roles) pnlByAgent.set(r, (pnlByAgent.get(r) ?? 0) + share);
  }

  const rows: any[] = [];
  for (const profile of profiles) {
    const preds = predictions.filter((p) => p.agentRole === profile.role);
    const n = preds.length;
    const hits = preds.filter((p) => p.outcome === "HIT").length;
    const shrunkHit = (hits + PRIOR_HITS * 0.5) / (n + PRIOR_N); // shrink toward 0.5 prior
    // calibration: |confidence − outcome(0/1)| — outcome for direction pred: 1 if HIT
    let calSum = 0, brierSum = 0, confSum = 0;
    const buckets = new Map<string, { n: number; hits: number; confSum: number }>();
    for (const p of preds) {
      const outcome01 = p.outcome === "HIT" ? 1 : 0;
      calSum += Math.abs(p.confidence - outcome01);
      brierSum += brierFor(p.confidence, p.direction === "UP", outcome01);
      confSum += p.confidence;
      const b = p.confidence < 0.45 ? "low" : p.confidence < 0.65 ? "mid" : "high";
      const cur = buckets.get(b) ?? { n: 0, hits: 0, confSum: 0 };
      cur.n += 1; cur.hits += outcome01; cur.confSum += p.confidence;
      buckets.set(b, cur);
    }
    const calError = n ? calSum / n : null;   // 0 = perfectly calibrated
    const brier = n ? brierSum / n : null;
    const calPenalty = calError != null ? clamp01(1 - calError) : 0.5;
    const pnl = pnlByAgent.get(profile.role);
    const pnlFactor = pnl != null ? Math.tanh(pnl / 5000) : null; // normalize ₹5000 swings

    const lowSample = n < 5;
    let score = shrunkHit * 0.6 + calPenalty * 0.25 + (pnlFactor != null ? (pnlFactor + 1) / 2 : 0.5) * 0.15;
    if (lowSample) score = Math.min(score, 0.5);
    const weight = clamp01(0.5 + 0.5 * score) + 0.5; // 0.5 .. 1.5
    const weightChanged = Math.abs(weight - profile.weight) > 0.01;
    if (!lowSample && weightChanged) {
      await db.agentProfile.update({ where: { id: profile.id }, data: { weight: Math.round(weight * 100) / 100 } });
      if (Math.abs(weight - profile.weight) > 0.15) {
        await audit("SYSTEM", "AGENT_WEIGHT_UPDATED", "AgentProfile", profile.id,
          `${profile.role} weight ${profile.weight.toFixed(2)} → ${weight.toFixed(2)} (n=${n}, hitRate=${(n ? hits / n : 0).toFixed(2)})`,
          { role: profile.role, n, hits });
      }
    }
    rows.push({
      role: profile.role,
      name: profile.name,
      description: profile.description,
      predictions: n,
      hits,
      hitRate: n ? Math.round((hits / n) * 1000) / 1000 : null,
      shrunkHitRate: Math.round(shrunkHit * 1000) / 1000,
      avgConfidence: n ? Math.round((confSum / n) * 1000) / 1000 : null,
      calibrationError: calError != null ? Math.round(calError * 1000) / 1000 : null,
      brier: brier != null ? Math.round(brier * 1000) / 1000 : null,
      pnlAttributed: pnl != null ? Math.round(pnl) : null,
      calibrationBuckets: [...buckets.entries()].map(([k, v]) => ({
        bucket: k, n: v.n, hitRate: v.n ? Math.round((v.hits / v.n) * 1000) / 1000 : null,
        meanConfidence: v.n ? Math.round((v.confSum / v.n) * 1000) / 1000 : null,
      })),
      lowSample,
      score: Math.round(score * 1000) / 1000,
      weight: Math.round(weight * 100) / 100,
      weightApplied: !lowSample,
      currentWeightInDb: profile.weight,
      enabled: profile.enabled,
    });
  }
  rows.sort((a, b) => b.score - a.score);
  return {
    resolvedNow: resolved,
    agents: rows,
    formula: {
      score: "score = shrunkHitRate×0.6 + calibrationPenalty×0.25 + pnlFactor×0.15",
      shrunk: `shrunkHitRate = (hits + ${(PRIOR_HITS * 0.5).toFixed(1)}) / (n + ${PRIOR_N}) — Bayesian shrinkage toward 0.5`,
      weight: "voteWeight = clamp(0.5 + 0.5×score, 0.5, 1.5)",
      lowSample: "n < 5 → score capped at 0.5, weight NOT applied (LOW SAMPLE)",
      note: "The system does not reward prediction frequency — only settled, calibrated, P&L-supported accuracy moves the score.",
    },
  };
}

function clamp01(x: number) { return Math.max(0, Math.min(1, x)); }
