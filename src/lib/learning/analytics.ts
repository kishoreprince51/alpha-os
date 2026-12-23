/**
 * Learning Intelligence analytics — every number derived from stored records.
 * No demo values, no projections. Small samples are labelled, not smoothed.
 */
import "server-only";
import { db } from "@/lib/db";
import { expectedShortfall, percentile } from "./labels";
import { MODEL_IDS } from "./ml";

function jp<T>(s: string | null | undefined, fb: T): T {
  try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; }
}

type Row = {
  tradeId: string; symbol: string; strategy: string | null; setup: string | null;
  regime: string | null; quadrant: string | null; exitAt: Date; entryAt: Date;
  labels: any; outcome: any; pre: any; execution: any;
};

async function loadRows(limit = 2000): Promise<Row[]> {
  const rows = await db.tradeExperience.findMany({ orderBy: { exitAt: "asc" }, take: limit });
  return rows.map((r) => ({
    tradeId: r.tradeId, symbol: r.symbol, strategy: r.strategy, setup: r.setup,
    regime: r.regime, quadrant: r.quadrant, exitAt: r.exitAt, entryAt: r.entryAt,
    labels: jp<any>(r.labelsJson, {}), outcome: jp<any>(r.outcomeJson, {}),
    pre: jp<any>(r.preTradeJson, {}), execution: jp<any>(r.executionJson, {}),
  }));
}

function group(rows: Row[], keyOf: (r: Row) => string | null) {
  const map = new Map<string, Row[]>();
  for (const r of rows) {
    const k = keyOf(r) ?? "UNKNOWN";
    map.set(k, [...(map.get(k) ?? []), r]);
  }
  return Array.from(map.entries()).map(([key, list]) => {
    const rs = list.map((r) => r.labels.r_multiple).filter((v: any): v is number => typeof v === "number");
    const wins = list.filter((r) => r.labels.net_positive === 1).length;
    return {
      key, n: list.length, wins, losses: list.length - wins,
      win_rate: list.length ? Math.round((wins / list.length) * 1000) / 1000 : null,
      expectancy_r: rs.length ? Math.round((rs.reduce((a, b) => a + b, 0) / rs.length) * 1000) / 1000 : null,
      expected_shortfall_r: expectedShortfall(rs),
      low_sample: list.length < 20,
    };
  }).sort((a, b) => b.n - a.n);
}

export async function learningOverview() {
  const [
    total, reviewed, failed, learnedToday,
    lessonsProposed, lessonsVerified, lessonsActive, lessonsStale, lessonsUnderReview,
    skills, draftVersions, hypotheses, experiments, passedExperiments,
    models, trainingRuns, latestDataset, pendingApprovals,
  ] = await Promise.all([
    db.tradeExperience.count(),
    db.tradeExperience.count({ where: { status: { in: ["REVIEWED", "DATASET", "COMPLETE"] } } }),
    db.tradeExperience.count({ where: { status: "FAILED" } }),
    db.tradeExperience.count({ where: { exitAt: { gte: new Date(Date.now() - 86400_000) } } }),
    db.learningLesson.count({ where: { status: "PROPOSED" } }),
    db.learningLesson.count({ where: { status: "VERIFIED" } }),
    db.learningLesson.count({ where: { status: "ACTIVE" } }),
    db.learningLesson.count({ where: { status: "STALE" } }),
    db.learningLesson.count({ where: { status: "UNDER_REVIEW" } }),
    db.tradingSkill.count({ where: { status: "ACTIVE" } }),
    db.tradingSkillVersion.count({ where: { validationStatus: "DRAFT" } }),
    db.researchHypothesis.count(),
    db.learningExperiment.count(),
    db.learningExperiment.count({ where: { verdict: "PASSED" } }),
    db.learningModel.findMany({ orderBy: { trainedAt: "desc" }, take: 200 }),
    db.learningModel.count(),
    db.learningDataset.findFirst({ orderBy: { createdAt: "desc" } }),
    db.learningRun.count({ where: { status: "FAILED" } }),
  ]);
  const closedTrades = await db.paperTrade.count();
  const experiences = await db.tradeExperience.findMany({ select: { tradeId: true }, take: 5000 });
  const learnedIds = new Set(experiences.map((e) => e.tradeId));
  const recentTrades = await db.paperTrade.findMany({ select: { id: true }, orderBy: { exitAt: "desc" }, take: 500 });
  const awaitingIngestion = recentTrades.filter((t) => !learnedIds.has(t.id)).length;
  const champions = Object.fromEntries(MODEL_IDS.map((id) => {
    const c = models.find((m) => m.modelId === id && m.isChampion);
    return [id, c ? { version: c.version, state: c.state, trainedAt: c.trainedAt } : null];
  }));

  return {
    experience: {
      total, reviewed, failed, learnedToday, awaitingIngestion,
      closedTrades, notYetLearned: Math.max(0, awaitingIngestion),
      pipelineFailedRuns: pendingApprovals,
    },
    memory: {
      lessonsTotal: lessonsProposed + lessonsVerified + lessonsActive + lessonsStale + lessonsUnderReview,
      proposed: lessonsProposed, verified: lessonsVerified, activeLessons: lessonsActive,
      stale: lessonsStale, underReview: lessonsUnderReview,
      skillsActive: skills, skillVersionsPendingApproval: draftVersions,
    },
    models: {
      totalRegistered: trainingRuns, champions,
      latestDataset: latestDataset ? { version: latestDataset.version, fingerprint: latestDataset.fingerprint,
                                      rows: latestDataset.rows, createdAt: latestDataset.createdAt } : null,
      promotedCount: models.filter((m) => m.isChampion).length,
    },
    research: { hypotheses, experiments, passedExperiments },
    safety: { liveTradingEnabled: false, automaticPromotion: false, riskPolicyMutableByLearning: false },
  };
}

export async function learningAnalytics() {
  const rows = await loadRows();
  const rValues = rows.map((r) => r.labels.r_multiple).filter((v): v is number => typeof v === "number");
  const wins = rows.filter((r) => r.labels.net_positive === 1).length;

  // streaks by chronological close
  let currentWin = 0, currentLoss = 0, maxWin = 0, maxLoss = 0;
  for (const r of rows) {
    if (r.labels.net_positive === 1) { currentWin++; currentLoss = 0; maxWin = Math.max(maxWin, currentWin); }
    else { currentLoss++; currentWin = 0; maxLoss = Math.max(maxLoss, currentLoss); }
  }

  const byExit = group(rows, (r) => String(r.outcome.exit_reason ?? "UNKNOWN").toUpperCase());
  const slipRows = rows.filter((r) => typeof r.execution.slippage_bps === "number");
  const mae = rows.map((r) => r.labels.mae).filter((v): v is number => typeof v === "number");
  const mfe = rows.map((r) => r.labels.mfe).filter((v): v is number => typeof v === "number");

  const byStrategy = group(rows, (r) => r.strategy);
  const deterioration = byStrategy.filter((s) => s.n >= 12).map((s) => {
    const list = rows.filter((r) => (r.strategy ?? "UNKNOWN") === s.key);
    const half = Math.floor(list.length / 2);
    const mean = (a: Row[]) => {
      const v = a.map((r) => r.labels.r_multiple).filter((x: any): x is number => typeof x === "number");
      return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null;
    };
    const early = mean(list.slice(0, half)), late = mean(list.slice(half));
    return { strategy: s.key, n: list.length, early_expectancy_r: early != null ? Math.round(early * 1000) / 1000 : null,
             late_expectancy_r: late != null ? Math.round(late * 1000) / 1000 : null,
             delta: early != null && late != null ? Math.round((late - early) * 1000) / 1000 : null,
             flag: early != null && late != null && late < early - 0.25 ? "DETERIORATING" : "STABLE" };
  });

  const champions = await db.learningModel.findMany({ where: { isChampion: true } });
  const recent = rows.slice(-20);
  const recentR = recent.map((r) => r.labels.r_multiple).filter((v): v is number => typeof v === "number");

  return {
    totals: {
      n: rows.length, wins, losses: rows.length - wins,
      win_rate: rows.length ? Math.round((wins / rows.length) * 1000) / 1000 : null,
      expectancy_r: rValues.length ? Math.round((rValues.reduce((a, b) => a + b, 0) / rValues.length) * 1000) / 1000 : null,
      expected_shortfall_r: expectedShortfall(rValues),
      r_distribution: { p10: percentile(rValues, 10), median: percentile(rValues, 50), p90: percentile(rValues, 90) },
      low_sample: rows.length < 20,
    },
    streaks: { current_wins: currentWin, current_losses: currentLoss, max_wins: maxWin, max_losses: maxLoss },
    by_regime: group(rows, (r) => r.regime),
    by_strategy: byStrategy,
    by_setup: group(rows, (r) => r.setup),
    by_quadrant: group(rows, (r) => r.quadrant),
    stop_effectiveness: byExit.filter((e) => ["STOP", "GAP_STOP", "TRAILING_STOP"].includes(e.key)),
    target_effectiveness: byExit.filter((e) => ["TARGET", "RULE_EXIT"].includes(e.key)),
    exits: byExit,
    slippage_by_instrument: group(slipRows, (r) => r.symbol).map((g) => {
      const list = slipRows.filter((r) => r.symbol === g.key);
      const bps = list.map((r) => Number(r.execution.slippage_bps)).filter(Number.isFinite);
      return { symbol: g.key, n: bps.length, mean_bps: bps.length ? Math.round((bps.reduce((a, b) => a + b, 0) / bps.length) * 10) / 10 : null,
               max_bps: bps.length ? Math.max(...bps) : null };
    }).sort((a, b) => (b.mean_bps ?? 0) - (a.mean_bps ?? 0)),
    excursions: {
      mae: { p50: percentile(mae, 50), p90: percentile(mae, 90), mean: mae.length ? Math.round((mae.reduce((a, b) => a + b, 0) / mae.length) * 100) / 100 : null, n: mae.length },
      mfe: { p50: percentile(mfe, 50), p90: percentile(mfe, 90), mean: mfe.length ? Math.round((mfe.reduce((a, b) => a + b, 0) / mfe.length) * 100) / 100 : null, n: mfe.length },
    },
    deterioration,
    model_vs_actual: champions.map((c) => {
      const metrics = jp<any>(c.metricsJson, {});
      return {
        modelId: c.modelId, version: c.version,
        model_metric: metrics.auc != null ? { metric: "auc", value: metrics.auc } : { metric: "descriptive", value: null },
        realized_recent_expectancy_r: recentR.length ? Math.round((recentR.reduce((a, b) => a + b, 0) / recentR.length) * 1000) / 1000 : null,
        note: "model metrics are out-of-sample classification quality; realized R is a different quantity — they are shown side by side, not equated",
      };
    }),
    note: rows.length < 20
      ? "Fewer than 20 learned trades — every statistic here is descriptive and unstable."
      : "Descriptive statistics on paper-trading experiences; not a performance forecast.",
  };
}

export async function learningTimeline(limit = 80) {
  const [lessons, versions, modelEvents, experiments, datasets] = await Promise.all([
    db.learningLesson.findMany({ orderBy: { updatedAt: "desc" }, take: limit }),
    db.tradingSkillVersion.findMany({ orderBy: { createdAt: "desc" }, take: limit }),
    db.learningModelEvent.findMany({ orderBy: { ts: "desc" }, take: limit }),
    db.learningExperiment.findMany({ orderBy: { createdAt: "desc" }, take: limit }),
    db.learningDataset.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
  ]);
  const skillIds = Array.from(new Set(versions.map((v) => v.skillId)));
  const skills = await db.tradingSkill.findMany({ where: { id: { in: skillIds } } });
  const skillName = new Map(skills.map((s) => [s.id, s.slug]));
  const items = [
    ...lessons.map((l) => ({ at: l.updatedAt, kind: "LESSON", title: `${l.title} · ${l.status}`,
                             detail: `${l.evidenceCount} observations, confidence ${l.confidence}`, ref: l.id })),
    ...versions.map((v) => ({ at: v.createdAt, kind: "SKILL_VERSION", title: `${skillName.get(v.skillId) ?? v.skillId} v${v.version} · ${v.validationStatus}`,
                              detail: v.changeSummary ?? "", ref: v.id })),
    ...modelEvents.map((e) => ({ at: e.ts, kind: "MODEL", title: `${e.modelId}@${e.version} · ${e.event}`,
                                 detail: e.detail, ref: e.id })),
    ...experiments.map((e) => ({ at: e.createdAt, kind: "EXPERIMENT", title: `${e.kind} · ${e.verdict}`,
                                 detail: e.name, ref: e.id })),
    ...datasets.map((d) => ({ at: d.createdAt, kind: "DATASET", title: `${d.version} · ${d.rows} rows`,
                              detail: `train/val/test ${d.trainRows}/${d.validationRows}/${d.testRows}`, ref: d.id })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit);
  return { items };
}
