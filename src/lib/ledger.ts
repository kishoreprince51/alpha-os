/**
 * DECISION ACCOUNTABILITY LEDGER (prompt §14) — permanent record of every CEO
 * decision: what was known, who contributed, what was expected, what actually
 * happened on paper. History is NEVER rewritten to look better; entries are
 * append-only and evaluation fills in the "actual" side from real outcomes.
 */
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

export async function recordDecision(input: {
  recommendationId?: string | null;
  sessionRef?: string | null;
  decision: string;
  contributingDepts: string[];
  supportingAgents: string[];
  dataAvailable: Record<string, unknown>;
  riskAssessment?: Record<string, unknown>;
  disagreements?: Record<string, unknown>;
  expectedOutcome: string;
  ownerApprovalId?: string | null;
  masterScore?: number;
  budgetAtDecision?: Record<string, unknown>;
}) {
  // budget snapshot at decision time (real numbers, honestly labelled)
  let budget = input.budgetAtDecision;
  if (!budget) {
    try {
      const { budgetStatus } = await import("@/lib/budget");
      const b = await budgetStatus();
      budget = { day: b.day, remainingToday: b.remainingToday, openPositions: b.openPositions, simulated: true };
    } catch { budget = { note: "budget snapshot unavailable" }; }
  }
  const entry = await db.decisionLedger.create({
    data: {
      recommendationId: input.recommendationId ?? null,
      sessionRef: input.sessionRef ?? null,
      decision: input.decision,
      contributingDeptsJson: JSON.stringify(input.contributingDepts),
      supportingAgentsJson: JSON.stringify(input.supportingAgents),
      dataAvailableJson: JSON.stringify(input.dataAvailable).slice(0, 20_000),
      budgetAtDecisionJson: JSON.stringify(budget),
      riskAssessmentJson: JSON.stringify(input.riskAssessment ?? {}),
      disagreementsJson: JSON.stringify(input.disagreements ?? {}),
      ownerApprovalId: input.ownerApprovalId ?? null,
      expectedOutcome: input.expectedOutcome.slice(0, 2000),
      calibrationJson: JSON.stringify({ masterScore: input.masterScore ?? null }),
    },
  });
  await audit("AGENT:MASTER_MANAGER", "LEDGER_ENTRY", "DecisionLedger", entry.id,
    `Decision ${input.decision} recorded in the accountability ledger (rec ${input.recommendationId ?? "n/a"})`, {});
  return entry;
}

/** Evaluate matured entries: actual outcome from closed paper trades tied to
 *  the recommendation; NO_TRADE/HOLD entries compare the 5-session drift
 *  against the ATR frame honestly. Idempotent per entry. */
export async function evaluateMaturedDecisions(limit = 20) {
  const pending = await db.decisionLedger.findMany({
    where: { actualOutcome: null, decidedAt: { lte: new Date(Date.now() - 5 * 24 * 3600 * 1000) } },
    orderBy: { decidedAt: "asc" }, take: limit,
  });
  let evaluated = 0;
  for (const entry of pending) {
    if (!entry.recommendationId) continue;
    const rec = await db.recommendation.findUnique({ where: { id: entry.recommendationId }, include: { instrument: true } });
    if (!rec) continue;

    // actual paper outcome: trades referencing this recommendation
    const trades = await db.paperTrade.findMany({ where: { recommendationId: rec.id } });
    let actual: string;
    let perf: string | null = null;
    if (trades.length) {
      const pnl = trades.reduce((s, t) => s + (t.pnl ?? 0), 0);
      actual = `${trades.length} paper trade(s) closed, net PnL ₹${pnl.toFixed(2)} (charges ₹${trades.reduce((s, t) => s + (t.charges ?? 0), 0).toFixed(2)})`;
      const expectedDir = rec.recommendation === "BUY" ? 1 : -1;
      perf = pnl * expectedDir > 0 ? "IN_LINE" : pnl === 0 ? "FLAT" : "OFF";
    } else {
      // no position was taken — evaluate what the market actually did
      const bars = await db.priceBar.findMany({
        where: { instrumentId: rec.instrumentId, timeframe: "1d" },
        orderBy: { ts: "desc" }, take: 6,
      });
      if (bars.length < 2) continue; // not enough data yet — retry later
      const ref = bars[bars.length - 1].close; // bar at decision time (newest-first)
      const now = bars[0].close;
      const drift = ((now - ref) / ref) * 100;
      actual = `No position was taken. Market drifted ${drift >= 0 ? "+" : ""}${drift.toFixed(2)}% over the following ${Math.min(5, bars.length - 1)} session(s) (labels: ${bars[0].source}).`;
      const expectedDir = rec.recommendation === "BUY" ? 1 : rec.recommendation === "SELL" ? -1 : 0;
      perf = expectedDir === 0 ? (Math.abs(drift) < 2 ? "IN_LINE" : "OFF")
        : drift * expectedDir > 2 ? "IN_LINE" : "OFF";
    }
    await db.decisionLedger.update({
      where: { id: entry.id },
      data: {
        actualOutcome: actual,
        performanceVsExpectation: perf,
        evaluatedAt: new Date(),
        lessonsLearned: perf === "OFF"
          ? "Expectation not met — the calibration lab should review which inputs drove the score (recorded in dataAvailableJson) before trusting similar signals."
          : "Expectation in line with outcome — evidence pattern logged for reuse.",
      },
    });
    evaluated += 1;
  }
  return { evaluated, considered: pending.length };
}

export async function ledgerView(limit = 30) {
  const rows = await db.decisionLedger.findMany({ orderBy: { decidedAt: "desc" }, take: limit });
  return rows.map((r) => ({
    id: r.id,
    decision: r.decision,
    recommendationId: r.recommendationId,
    sessionRef: r.sessionRef,
    contributingDepts: safe(r.contributingDeptsJson, [] as string[]),
    supportingAgents: safe(r.supportingAgentsJson, [] as string[]),
    dataAvailable: safe(r.dataAvailableJson, {}),
    budgetAtDecision: safe(r.budgetAtDecisionJson, {}),
    riskAssessment: safe(r.riskAssessmentJson, {}),
    disagreements: safe(r.disagreementsJson, {}),
    expectedOutcome: r.expectedOutcome,
    actualOutcome: r.actualOutcome,
    performanceVsExpectation: r.performanceVsExpectation,
    lessonsLearned: r.lessonsLearned,
    decidedAt: r.decidedAt.toISOString(),
    evaluatedAt: r.evaluatedAt?.toISOString() ?? null,
  }));
}

function safe<T>(s: string, fb: T): T {
  try { return JSON.parse(s) as T; } catch { return fb; }
}
