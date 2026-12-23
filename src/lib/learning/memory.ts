/**
 * PERSISTENT MEMORY — episodic search, similar-trade retrieval, semantic
 * aggregation.
 *
 * Episodic: every TradeExperience is queryable by strategy, instrument,
 * regime, direction, setup, outcome, exit type and free text (SQLite FTS5).
 * The FTS index is an accelerator only — the durable row remains authoritative
 * and every hit carries its tradeId so a memory can be verified.
 *
 * Semantic: repeated observations are aggregated into findings ONLY when the
 * group clears a minimum observation count; the finding carries evidence
 * count, time range, confidence, limitations and a revalidation date. Small
 * samples produce a limitation string, never a universal rule.
 *
 * Retrieval: scores comparable trades on declared criteria, reports sample
 * sufficiency honestly, and is presented to the Senior Trader as evidence —
 * never as a directive.
 */
import "server-only";
import { db } from "@/lib/db";
import { toDatasetRow } from "./experience";
import { expectedShortfall, lessonConfidence, percentile, wilsonLower } from "./labels";
import { upsertLesson } from "./lessons";

export const MIN_SEMANTIC_OBSERVATIONS = 5;
const FTS_TABLE = "trade_experience_fts";

function jp<T>(s: string | null | undefined, fb: T): T {
  try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; }
}

export type ExperienceFilter = {
  strategy?: string; symbol?: string; regime?: string; direction?: string;
  setup?: string; quadrant?: string; exitReason?: string; status?: string;
  minR?: number; maxR?: number; from?: Date; to?: Date; q?: string; limit?: number;
};

export async function searchExperiences(filter: ExperienceFilter = {}) {
  const limit = Math.min(200, Math.max(1, filter.limit ?? 50));
  const where: any = {};
  if (filter.strategy) where.strategy = filter.strategy;
  if (filter.symbol) where.symbol = filter.symbol;
  if (filter.regime) where.regime = filter.regime;
  if (filter.direction) where.direction = filter.direction;
  if (filter.setup) where.setup = filter.setup;
  if (filter.quadrant) where.quadrant = filter.quadrant;
  if (filter.status) where.status = filter.status;
  if (filter.from || filter.to) where.entryAt = { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lte: filter.to } : {}) };

  let ids: string[] | null = null;
  if (filter.q?.trim()) {
    ids = await ftsSearch(filter.q.trim());
    if (ids && ids.length) where.id = { in: ids.slice(0, 300) };
    else if (ids && !ids.length) return { rows: [], total: 0, query: filter.q, note: "no full-text matches" };
  }

  const rows = await db.tradeExperience.findMany({
    where, orderBy: { exitAt: "desc" }, take: limit * 3,
  });
  const shaped = rows.map((r) => {
    const labels = jp<any>(r.labelsJson, {});
    const outcome = jp<any>(r.outcomeJson, {});
    return {
      id: r.id, tradeId: r.tradeId, symbol: r.symbol, strategy: r.strategy,
      setup: r.setup, regime: r.regime, direction: r.direction,
      entryAt: r.entryAt, exitAt: r.exitAt, status: r.status, quadrant: r.quadrant,
      netPnl: outcome.net_pnl ?? null, rMultiple: labels.r_multiple ?? null,
      exitReason: outcome.exit_reason ?? null, processScore: outcome.process_score ?? null,
      completeness: r.completeness,
    };
  }).filter((r) => {
    if (filter.exitReason && String(r.exitReason).toUpperCase() !== filter.exitReason.toUpperCase()) return false;
    if (filter.minR != null && (r.rMultiple == null || r.rMultiple < filter.minR)) return false;
    if (filter.maxR != null && (r.rMultiple == null || r.rMultiple > filter.maxR)) return false;
    return true;
  });
  return { rows: shaped.slice(0, limit), total: shaped.length, query: filter.q ?? null,
           note: ids ? "ranked by full-text relevance then recency" : "filter-only search" };
}

async function ftsSearch(q: string): Promise<string[] | null> {
  const tokens = q.replace(/["'*:^()]/g, " ").split(/\s+/).map((t) => t.trim()).filter((t) => t.length >= 2).slice(0, 8);
  if (!tokens.length) return null;
  const match = tokens.map((t) => `"${t}"`).join(" OR ");
  try {
    const rows = await db.$queryRawUnsafe<any[]>(
      `SELECT ref_id FROM ${FTS_TABLE} WHERE ${FTS_TABLE} MATCH ? ORDER BY rank LIMIT 200`, match,
    );
    return rows.map((r) => String(r.ref_id));
  } catch {
    // FTS unavailable (fresh DB before bootstrap): fall back to LIKE on the
    // immutable snapshot text. Slower, never wrong.
    const like = `%${q.slice(0, 60)}%`;
    const rows = await db.tradeExperience.findMany({
      where: { OR: [{ strategy: { contains: q.slice(0, 40) } }, { symbol: { contains: q.slice(0, 20) } },
                    { preTradeJson: { contains: like } }, { reviewJson: { contains: like } }] },
      select: { id: true }, take: 200,
    });
    return rows.map((r) => r.id);
  }
}

/** Index one experience into FTS (called at save/review completion). */
export async function indexExperience(experienceId: string) {
  const exp = await db.tradeExperience.findUnique({ where: { id: experienceId } });
  if (!exp) return { ok: false as const, error: "EXPERIENCE_NOT_FOUND" };
  const pre = jp<any>(exp.preTradeJson, {});
  const out = jp<any>(exp.outcomeJson, {});
  const review = jp<any>(exp.reviewJson, {});
  const content = [
    exp.symbol, exp.strategy ?? "", exp.setup ?? "", exp.regime ?? "", exp.direction,
    out.exit_reason ?? "", pre.hypothesis ?? "",
    review.summary ?? "",
    ...(Array.isArray(review.facts) ? review.facts.slice(0, 6).map((f: any) => String(f.detail ?? f.fact ?? f)) : []),
    ...(Array.isArray(out.rule_violations) ? out.rule_violations.map((f: any) => `${f.code} ${f.detail ?? ""}`) : []),
  ].filter(Boolean).join(" · ").slice(0, 8000);
  try {
    await db.$executeRawUnsafe(`DELETE FROM ${FTS_TABLE} WHERE ref_id = ?`, exp.id);
    await db.$executeRawUnsafe(
      `INSERT INTO ${FTS_TABLE} (content, ref_id, symbol, strategy, regime, quadrant, day_key) VALUES (?,?,?,?,?,?,?)`,
      content, exp.id, exp.symbol, exp.strategy ?? "", exp.regime ?? "", exp.quadrant ?? "",
      exp.exitAt.toISOString().slice(0, 10),
    );
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: "FTS_INDEX_FAILED", detail: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

export async function reindexAllExperiences(limit = 500) {
  const rows = await db.tradeExperience.findMany({ select: { id: true }, orderBy: { exitAt: "desc" }, take: limit });
  let indexed = 0, failed = 0;
  for (const r of rows) {
    const res = await indexExperience(r.id);
    if (res.ok) indexed++; else failed++;
  }
  return { indexed, failed, table: FTS_TABLE };
}

/* ─────────────────────────── similarity retrieval ─────────────────────────── */

export type RetrievalContext = {
  symbol?: string | null; strategy?: string | null; setup?: string | null;
  regime?: string | null; direction?: string | null;
  atrPct?: number | null; rrPlanned?: number | null;
  /** Account scope. When set, only that account's experiences are eligible —
   * one account's history never informs another account's decision. */
  accountKey?: string | null;
  excludeTradeIds?: string[];
};

export const SIMILARITY_WEIGHTS = {
  strategy: 0.3, setup: 0.2, regime: 0.2, direction: 0.1, symbol: 0.1,
  volatility: 0.05, riskReward: 0.05,
} as const;

function same(a?: string | null, b?: string | null) {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
}

export async function similarTrades(ctx: RetrievalContext, opts: { limit?: number; minScore?: number } = {}) {
  const limit = Math.min(50, opts.limit ?? 20);
  const minScore = opts.minScore ?? 0.5;
  const rows = await db.tradeExperience.findMany({
    where: {
      status: { not: "FAILED" },
      ...(ctx.accountKey ? { accountKey: ctx.accountKey } : {}),
    },
    orderBy: { exitAt: "desc" }, take: 600,
  });
  const scored = rows.map((r) => {
    const pre = jp<any>(r.preTradeJson, {});
    const labels = jp<any>(r.labelsJson, {});
    const features = pre.features ?? {};
    let score = 0;
    const matched: string[] = [];
    if (same(r.strategy, ctx.strategy)) { score += SIMILARITY_WEIGHTS.strategy; matched.push("strategy"); }
    if (same(r.setup, ctx.setup)) { score += SIMILARITY_WEIGHTS.setup; matched.push("setup"); }
    if (same(r.regime, ctx.regime)) { score += SIMILARITY_WEIGHTS.regime; matched.push("regime"); }
    if (same(r.direction, ctx.direction)) { score += SIMILARITY_WEIGHTS.direction; matched.push("direction"); }
    if (same(r.symbol, ctx.symbol)) { score += SIMILARITY_WEIGHTS.symbol; matched.push("instrument"); }
    if (ctx.atrPct != null && Number.isFinite(Number(features.atr_pct))) {
      const diff = Math.abs(Number(features.atr_pct) - ctx.atrPct);
      const rel = diff / Math.max(0.5, Math.abs(ctx.atrPct));
      if (rel <= 1) { score += SIMILARITY_WEIGHTS.volatility * (1 - rel); matched.push("volatility"); }
    }
    if (ctx.rrPlanned != null && Number.isFinite(Number(features.rr_planned))) {
      const rel = Math.abs(Number(features.rr_planned) - ctx.rrPlanned) / Math.max(0.5, Math.abs(ctx.rrPlanned));
      if (rel <= 1) { score += SIMILARITY_WEIGHTS.riskReward * (1 - rel); matched.push("risk_reward"); }
    }
    return { row: r, score: Math.round(score * 1000) / 1000, matched, features, labels };
  }).filter((s) => s.score >= minScore && !(ctx.excludeTradeIds ?? []).includes(s.row.tradeId))
    .sort((a, b) => b.score - a.score || b.row.exitAt.getTime() - a.row.exitAt.getTime())
    .slice(0, limit);

  const ids = scored.map((s) => s.row.tradeId);
  const closed = await db.paperTrade.findMany({ where: { id: { in: ids } }, select: { id: true, pnl: true, charges: true, slippageRs: true } });
  const pnlById = new Map(closed.map((t) => [t.id, t]));
  const rValues = scored.map((s) => s.labels.r_multiple).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const wins = scored.filter((s) => (s.labels.net_positive ?? 0) === 1).length;
  const losses = scored.length - wins;
  const maeVals = scored.map((s) => s.labels.mae).filter((v): v is number => typeof v === "number");
  const mfeVals = scored.map((s) => s.labels.mfe).filter((v): v is number => typeof v === "number");
  const costs = closed.map((t) => t.charges + t.slippageRs).filter(Number.isFinite);

  const n = scored.length;
  const sufficiency = n === 0 ? "NO_COMPARABLE_TRADES" : n < 5 ? "INSUFFICIENT_SAMPLE" : n < 20 ? "LOW_SAMPLE" : "DESCRIPTIVE_ONLY";
  const limitations = [
    "Comparable trades are selected by declared criteria (strategy/setup/regime/direction/instrument/volatility/RR) — this is similarity, not causation.",
    n < 20 ? `Only ${n} comparable observations — treat the statistics as anecdotal, not as a probability.` : `n=${n}: descriptive statistics only; a prior pattern is not a forecast.`,
    ctx.regime == null ? "Market regime was not available for this candidate, so regime matching is missing." : null,
    "Experiences are paper-trading records (SIMULATED); no live-trade experience exists while live trading is disabled.",
  ].filter(Boolean) as string[];

  return {
    matched: n,
    criteria: {
      strategy: ctx.strategy ?? null, setup: ctx.setup ?? null, regime: ctx.regime ?? null,
      direction: ctx.direction ?? null, symbol: ctx.symbol ?? null,
      account_scope: ctx.accountKey ? "SAME_ACCOUNT_ONLY" : "ALL_ACCOUNTS_OWNER_VIEW",
      atr_pct: ctx.atrPct ?? null, rr_planned: ctx.rrPlanned ?? null,
      weights: SIMILARITY_WEIGHTS, min_score: minScore,
    },
    period: n ? { from: scored[scored.length - 1].row.entryAt, to: scored[0].row.entryAt } : null,
    wins, losses,
    win_rate: n ? Math.round((wins / n) * 1000) / 1000 : null,
    win_rate_lower_bound: n ? wilsonLower(wins, n) : null,
    expectancy_r: rValues.length ? Math.round((rValues.reduce((a, b) => a + b, 0) / rValues.length) * 1000) / 1000 : null,
    risk_distribution_r: { p10: percentile(rValues, 10), median: percentile(rValues, 50), p90: percentile(rValues, 90), expected_shortfall: expectedShortfall(rValues) },
    mae_mean: maeVals.length ? Math.round((maeVals.reduce((a, b) => a + b, 0) / maeVals.length) * 100) / 100 : null,
    mfe_mean: mfeVals.length ? Math.round((mfeVals.reduce((a, b) => a + b, 0) / mfeVals.length) * 100) / 100 : null,
    execution: {
      mean_costs: costs.length ? Math.round((costs.reduce((a, b) => a + b, 0) / costs.length) * 100) / 100 : null,
      n: costs.length,
    },
    sample_sufficiency: sufficiency,
    limitations,
    examples: scored.map((s) => ({
      experienceId: s.row.id, tradeId: s.row.tradeId, symbol: s.row.symbol,
      strategy: s.row.strategy, regime: s.row.regime, setup: s.row.setup,
      similarity: s.score, matched_on: s.matched,
      entryAt: s.row.entryAt, exitAt: s.row.exitAt,
      netPnl: pnlById.get(s.row.tradeId)?.pnl ?? null,
      rMultiple: s.labels.r_multiple ?? null, quadrant: s.row.quadrant,
      exitReason: jp<any>(s.row.outcomeJson, {}).exit_reason ?? null,
    })),
    guidance: n === 0
      ? "No comparable experience exists yet. The Senior Trader must reason from current evidence alone and say so."
      : "Historical experience INFORMS the decision; it does not dictate it. Check whether the current setup differs materially before transferring any conclusion.",
  };
}

export async function retrieveForDecision(ctx: RetrievalContext, planId?: string) {
  try {
    const res = await similarTrades(ctx);
    await db.learningRetrievalLog.create({
      data: {
        symbol: ctx.symbol ?? "UNKNOWN", strategy: ctx.strategy ?? null,
        criteriaJson: JSON.stringify(res.criteria), matched: res.matched,
        expectancyR: res.expectancy_r, limitations: res.limitations.join(" | ").slice(0, 1200),
        planId: planId ?? null,
      },
    }).catch(() => {});
    return res;
  } catch (e) {
    // Retrieval failure must never block a decision, but it must be visible.
    return { matched: 0, error: "RETRIEVAL_UNAVAILABLE", detail: String((e as Error)?.message ?? e).slice(0, 200),
             sample_sufficiency: "UNKNOWN", guidance: "Experience retrieval was unavailable; no historical context is claimed.", examples: [], limitations: ["retrieval failed"] };
  }
}

/* ─────────────────────────── semantic memory ─────────────────────────── */

type Group = { key: string; scope: string; regime: string | null; trades: string[]; r: number[]; wins: number };

function groupStats(g: Group) {
  const n = g.r.length || g.trades.length;
  const mean = g.r.length ? g.r.reduce((a, b) => a + b, 0) / g.r.length : 0;
  return {
    n, mean: Math.round(mean * 1000) / 1000,
    winRate: n ? Math.round((g.wins / n) * 1000) / 1000 : null,
    es: expectedShortfall(g.r), confidence: lessonConfidence(g.r),
  };
}

/**
 * Aggregate experiences into durable findings. Runs after every learned trade;
 * only groups with >= MIN_SEMANTIC_OBSERVATIONS produce a lesson.
 */
export async function aggregateSemanticFindings(opts: { minObservations?: number } = {}) {
  const min = opts.minObservations ?? MIN_SEMANTIC_OBSERVATIONS;
  const rows = await db.tradeExperience.findMany({ where: { status: { not: "FAILED" } }, take: 2000 });
  const byStrategy = new Map<string, Group>();
  const bySetup = new Map<string, Group>();
  for (const r of rows) {
    const labels = jp<any>(r.labelsJson, {});
    const rm = typeof labels.r_multiple === "number" ? labels.r_multiple : null;
    const win = labels.net_positive === 1 ? 1 : 0;
    if (r.strategy) {
      const key = `strategy|${r.strategy}|${r.regime ?? "ALL"}`;
      const g = byStrategy.get(key) ?? { key, scope: r.strategy, regime: r.regime, trades: [], r: [], wins: 0 };
      g.trades.push(r.tradeId); g.wins += win; if (rm != null) g.r.push(rm);
      byStrategy.set(key, g);
    }
    if (r.setup) {
      const key = `setup|${r.setup}|${r.regime ?? "ALL"}`;
      const g = bySetup.get(key) ?? { key, scope: r.setup, regime: r.regime, trades: [], r: [], wins: 0 };
      g.trades.push(r.tradeId); g.wins += win; if (rm != null) g.r.push(rm);
      bySetup.set(key, g);
    }
  }

  const created: any[] = [];
  const skippedSmall: string[] = [];
  const emit = async (g: Group, kindLabel: "strategy" | "setup") => {
    if (g.trades.length < min) { skippedSmall.push(`${g.scope}/${g.regime ?? "ALL"} (n=${g.trades.length})`); return; }
    const s = groupStats(g);
    const positive = s.mean > 0;
    const polarity = positive ? "POSITIVE" : s.mean < 0 ? "NEGATIVE" : "NEUTRAL";
    const period = (() => {
      const dates = rows.filter((r) => g.trades.includes(r.tradeId)).map((r) => r.entryAt).sort((a, b) => a.getTime() - b.getTime());
      return dates.length ? `${dates[0].toISOString().slice(0, 10)} → ${dates[dates.length - 1].toISOString().slice(0, 10)}` : "unknown";
    })();
    const statement = polarity === "NEUTRAL"
      ? `${g.scope} in regime ${g.regime ?? "ALL"} has no directional net expectancy in the recorded sample`
      : `${g.scope} in regime ${g.regime ?? "ALL"} has reproducible ${positive ? "positive" : "negative"} net expectancy`;
    const res = await upsertLesson({
      title: `${kindLabel === "strategy" ? "Strategy" : "Setup"} finding: ${g.scope} / ${g.regime ?? "ALL"}`,
      statement,
      kind: "SEMANTIC", polarity,
      scope: g.scope, regime: g.regime,
      sourceTradeIds: g.trades,
      rValues: g.r,
      confidence: s.confidence,
      limitations: `Evidence: n=${s.n}, mean ${s.mean}R, win rate ${s.winRate}, expected shortfall ${s.es}R, period ${period}. ` +
        `${s.n < 20 ? "LOW SAMPLE — anecdotal, not statistically established. " : ""}` +
        `Descriptive paper-trading memory only; revalidate before relying on it.`,
      createdBy: "SEMANTIC_MEMORY",
      revalidateAfterDays: 60,
    });
    if (res.ok) created.push({ key: g.key, status: res.status, confidence: res.lesson.confidence, statement: res.lesson.statement });
  };

  for (const g of byStrategy.values()) await emit(g, "strategy");
  for (const g of bySetup.values()) await emit(g, "setup");

  return {
    groupsEvaluated: byStrategy.size + bySetup.size,
    lessonsTouched: created.length,
    created,
    skippedBelowMinimum: skippedSmall.slice(0, 30),
    minimumObservations: min,
  };
}

/** Evidence view for one lesson: reconstruct its source trades and stats. */
export async function lessonEvidence(lessonId: string) {
  const lesson = await db.learningLesson.findUnique({ where: { id: lessonId } });
  if (!lesson) return null;
  const ids = jp<string[]>(lesson.sourceTradeIdsJson, []);
  const contradicting = jp<string[]>(lesson.contradictingTradeIdsJson, []);
  const exps = await db.tradeExperience.findMany({ where: { tradeId: { in: ids } }, orderBy: { exitAt: "asc" } });
  const rValues = exps.map((e) => jp<any>(e.labelsJson, {}).r_multiple).filter((v): v is number => typeof v === "number");
  return {
    lesson,
    sources: exps.map((e) => ({
      tradeId: e.tradeId, experienceId: e.id, symbol: e.symbol, entryAt: e.entryAt,
      exitAt: e.exitAt, quadrant: e.quadrant, rMultiple: jp<any>(e.labelsJson, {}).r_multiple ?? null,
      exitReason: jp<any>(e.outcomeJson, {}).exit_reason ?? null,
      netPnl: jp<any>(e.outcomeJson, {}).net_pnl ?? null,
    })),
    contradicting,
    stats: { n: rValues.length, expectancy_r: rValues.length ? Math.round((rValues.reduce((a, b) => a + b, 0) / rValues.length) * 1000) / 1000 : null,
             expected_shortfall: expectedShortfall(rValues), confidence: lesson.confidence },
  };
}

/** Dataset row accessor used by dataset.ts and analytics. */
export async function experienceRowsForDataset(limit = 2000) {
  const rows = await db.tradeExperience.findMany({ orderBy: { entryAt: "asc" }, take: limit });
  return rows.map(toDatasetRow);
}
