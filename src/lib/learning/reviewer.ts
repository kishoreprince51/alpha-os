/**
 * BACKGROUND TRADE REVIEWER — the Trade Learning & Experience Researcher.
 *
 * Answers the 15 mandated review questions from recorded evidence ONLY.
 * Every answer carries the records it was derived from; anything unavailable
 * is answered UNKNOWN with the missing field named. The optional LLM writes a
 * short narrative over the SAME evidence, is JSON-constrained, and falls back
 * to a deterministic summary — it cannot invent market data or alter a verdict.
 *
 * The review never rewrites the experience snapshot. It writes reviewJson (a
 * derived artefact) and appends a REVIEW event.
 */
import "server-only";
import { db } from "@/lib/db";
import { getBars } from "@/lib/prices";
import { llmJson } from "@/lib/llm";
import { audit } from "@/lib/audit";
import { indexExperience } from "./memory";

type Answer = "YES" | "NO" | "PARTIAL" | "UNKNOWN";
type Q = { n: number; question: string; answer: Answer; evidence: string[]; confidence: "HIGH" | "MEDIUM" | "LOW" };

function jp<T>(s: string | null | undefined, fb: T): T {
  try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; }
}

function num(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? n : null;
}

export type LearningReview = {
  schema: "learning.review.v1";
  reviewedAt: string;
  facts: string[];
  hypotheses: string[];
  questions: Q[];
  process_quality: string;
  financial_outcome: string;
  quadrant: string;
  repeatable_flags: string[];
  summary: string;
  narrative_mode: "DETERMINISTIC" | "LLM";
  limitations: string[];
};

export async function reviewExperience(experienceId: string, opts: { useLlm?: boolean } = {}) {
  const exp = await db.tradeExperience.findUnique({ where: { id: experienceId }, include: { events: true } });
  if (!exp) return { ok: false as const, error: "EXPERIENCE_NOT_FOUND" };
  const pre = jp<any>(exp.preTradeJson, {});
  const execution = jp<any>(exp.executionJson, {});
  const management = jp<any>(exp.managementJson, {});
  const outcome = jp<any>(exp.outcomeJson, {});
  const labels = jp<any>(exp.labelsJson, {});
  const plan = await db.tradePlan.findFirst({
    where: {
      OR: [
        ...(exp.tradeId ? [{ orderId: (await db.paperTrade.findUnique({ where: { id: exp.tradeId } }))?.orderId ?? "__none__" }] : []),
        { instrumentId: exp.instrumentId, decidedAt: { lte: exp.entryAt } },
      ],
    },
    orderBy: { decidedAt: "desc" },
  }).catch(() => null);
  const planDoc = jp<any>(plan?.planJson, {});
  const flags: Array<{ code: string; detail?: string }> = Array.isArray(outcome.rule_violations) ? outcome.rule_violations : [];
  const flagCodes = new Set(flags.map((f) => String(f.code)));
  const facts: string[] = [];
  const hypotheses: string[] = [];
  const limitations: string[] = [];
  const questions: Q[] = [];

  const add = (n: number, question: string, answer: Answer, evidence: string[], confidence: Q["confidence"] = "MEDIUM") =>
    questions.push({ n, question, answer, evidence: evidence.filter(Boolean), confidence });

  const entry = num(outcome?.planned_vs_actual?.actual_entry) ?? num(pre?.entry_at ? null : null);
  const plannedEntry = num(plan?.entryPrice);
  const stop = num(pre?.original_stop);
  const qty = num(outcome?.planned_vs_actual?.actual_qty);
  const rm = num(outcome?.realized_r_multiple);
  const mfeR = num(labels?.mfe_r);
  const maeR = num(labels?.mae_r);
  const net = num(outcome?.net_pnl) ?? 0;
  const atr = num(pre?.indicators?.atr);
  const stopAtr = num(pre?.features?.stop_distance_atr);

  facts.push(`Trade ${exp.tradeId}: ${exp.direction} ${exp.symbol} ${qty ?? "?"} units, ${exp.strategy ?? "UNATTRIBUTED"} / ${exp.setup ?? "UNCLASSIFIED"} in ${exp.regime ?? "UNKNOWN"} regime.`);
  facts.push(`Net P&L ₹${net}, realized R ${rm ?? "unavailable"}, exit ${outcome?.exit_reason ?? "unknown"}, process score ${outcome?.process_score ?? "n/a"}.`);
  if (mfeR != null || maeR != null) facts.push(`Excursions over the holding window: MFE ${mfeR ?? "n/a"}R, MAE ${maeR ?? "n/a"}R (from RESEARCH-gated bars).`);

  // 1 — original strategy condition
  if (!plan) {
    add(1, "Was the original strategy condition satisfied?", "UNKNOWN",
        ["No TradePlan exists for this trade — the entry condition cannot be reconstructed."], "HIGH");
    limitations.push("No decision plan: strategy-condition and stop-appropriateness questions cannot be evidenced.");
  } else {
    const cond = planDoc?.trade_plan?.conditions ?? planDoc?.stages?.setup?.conditions ?? null;
    add(1, "Was the original strategy condition satisfied?", plan.verdict === "TRADE_CANDIDATE" ? "YES" : "PARTIAL",
        [`TradePlan verdict ${plan.verdict}`, cond ? `plan conditions: ${JSON.stringify(cond).slice(0, 240)}` : "plan exists but conditions were not itemised"],
        plan.verdict === "TRADE_CANDIDATE" ? "MEDIUM" : "LOW");
  }

  // 2 — regime classification at entry vs current reclassification
  let exitRegime: string | null = null;
  try {
    const nifty = await db.instrument.findFirst({ where: { isIndex: true, symbol: "NIFTY50" } })
      ?? await db.instrument.findFirst({ where: { isIndex: true } });
    if (nifty) {
      const idx = (await getBars(nifty.id, "1d", 400, "RESEARCH")).filter((b) => new Date(b.ts) <= exp.exitAt);
      if (idx.length >= 60) {
        const { runEngine } = await import("@/lib/engine");
        const r = await runEngine<any>("regime.classify", { index_bars: idx }, 20_000).catch(() => null);
        exitRegime = r?.regime ?? null;
      }
    }
  } catch { /* unknown is honest */ }
  add(2, "Was the market regime classified correctly using available information?",
      pre?.market_regime ? (exitRegime ? "YES" : "PARTIAL") : "UNKNOWN",
      [`entry regime: ${pre?.market_regime ?? "unavailable"}`, `regime at exit: ${exitRegime ?? "unavailable"}`,
       pre?.data_labels?.regime_source ?? ""],
      pre?.market_regime ? "MEDIUM" : "LOW");

  // 3/4 — entry appropriateness and lateness
  add(3, "Was the entry appropriate?", outcome?.entry_quality === "IN_PLAN_ZONE" ? "YES" : outcome?.entry_quality ? "PARTIAL" : "UNKNOWN",
      [`entry quality: ${outcome?.entry_quality ?? "not evaluated"}`,
       plannedEntry && entry ? `planned ₹${plannedEntry}, actual ₹${outcome?.planned_vs_actual?.actual_entry}` : "no plan entry to compare"],
      outcome?.entry_quality ? "MEDIUM" : "LOW");
  add(4, "Was the entry late?", flagCodes.has("LATE_ENTRY") ? "YES" : outcome?.entry_quality ? "NO" : "UNKNOWN",
      [flags.find((f) => f.code === "LATE_ENTRY")?.detail ?? "no late-entry flag recorded"], "MEDIUM");

  // 5 — initial stop appropriateness
  if (stop == null) {
    add(5, "Was the initial stop appropriate?", "UNKNOWN", ["No authorized initial stop was recorded."], "HIGH");
  } else {
    const ok = stopAtr != null ? stopAtr >= 0.4 && stopAtr <= 3.5 : null;
    add(5, "Was the initial stop appropriate?", ok == null ? "UNKNOWN" : ok ? "YES" : "PARTIAL",
        [`initial stop ₹${stop}`, atr ? `ATR ₹${atr}` : "ATR unavailable", stopAtr != null ? `stop distance ${stopAtr}×ATR` : "stop distance in ATR unavailable",
         "stop placement beyond noise is a heuristic, not proof of correctness"],
        ok == null ? "LOW" : "MEDIUM");
    if (ok === false) hypotheses.push(`Stop distance ${stopAtr}×ATR is outside the 0.4–3.5×ATR heuristic band — research whether this volatility regime needs a different stop method.`);
  }

  // 6 — sizing
  const plannedQty = num(plan?.qty);
  add(6, "Was the position sized correctly?",
      plannedQty == null ? "UNKNOWN" : plannedQty === qty ? "YES" : "PARTIAL",
      [plannedQty == null ? "planned quantity unavailable" : `planned ${plannedQty} vs filled ${qty}`,
       pre?.risk_budget != null ? `risk budget ₹${pre.risk_budget}` : "risk budget not recorded"],
      plannedQty == null ? "LOW" : "MEDIUM");

  // 7/8 — costs and slippage
  const slipBps = num(execution.slippage_bps);
  const costs = num(outcome.total_costs) ?? 0;
  const costBps = entry && qty ? Math.round((costs / (entry * qty)) * 10000 * 10) / 10 : null;
  add(7, "Were transaction costs higher than expected?", costBps == null ? "UNKNOWN" : costBps > 25 ? "YES" : "NO",
      [costBps == null ? "cost bps unavailable" : `${costBps} bps all-in`, `charges ₹${costs}`, "expectation baseline: 5 bps/side policy cost assumption"],
      costBps == null ? "LOW" : "MEDIUM");
  add(8, "Was slippage excessive?", slipBps == null ? "UNKNOWN" : slipBps > 30 ? "YES" : "NO",
      [slipBps == null ? "slippage bps unavailable" : `${slipBps} bps realized`, "policy threshold: 30 bps"],
      slipBps == null ? "LOW" : "MEDIUM");
  if (slipBps != null && slipBps > 30) facts.push(`Slippage ${slipBps} bps exceeded the 30 bps policy threshold.`);

  // 9 — target realism
  const t1 = num(plan?.target1);
  const plannedR = num(pre?.features?.rr_planned);
  add(9, "Was the target realistic?",
      plannedR == null || mfeR == null ? "UNKNOWN" : mfeR >= Math.min(plannedR, 1) ? "YES" : "PARTIAL",
      [plannedR == null ? "planned R:R unavailable" : `planned ${plannedR}R target`,
       mfeR == null ? "MFE unavailable — target reachability cannot be measured" : `maximum favorable excursion ${mfeR}R`],
      plannedR == null || mfeR == null ? "LOW" : "MEDIUM");
  if (plannedR != null && mfeR != null && mfeR < plannedR * 0.5) {
    hypotheses.push(`MFE ${mfeR}R was far below the ${plannedR}R target — test whether the target is systematically too ambitious in ${exp.regime ?? "this"} regime.`);
  }

  // 10 — exit justification
  add(10, "Was the exit justified?",
      ["TARGET", "STOP", "GAP_STOP", "TRAILING_STOP", "TIME", "RULE_EXIT", "REGIME_EXIT"].includes(String(outcome.exit_reason)) ? "YES"
        : outcome.exit_reason === "MANUAL" ? "PARTIAL" : "UNKNOWN",
      [`exit reason ${outcome.exit_reason}`, `entry/exit quality ${outcome.entry_quality ?? "n/a"}/${outcome.exit_quality ?? "n/a"}`],
      "MEDIUM");

  // 11 — partials
  const partials = num(management.partial_exits) ?? 0;
  const capture = mfeR != null && mfeR > 0 && rm != null ? Math.max(-1, Math.min(2, rm / mfeR)) : null;
  add(11, "Was partial profit booking beneficial?",
      partials > 0 ? "PARTIAL" : mfeR != null && mfeR >= 1 && capture != null && capture < 0.4 ? "PARTIAL" : "UNKNOWN",
      [`partial exits recorded: ${partials}`, capture != null ? `MFE capture ratio ${Math.round(capture * 1000) / 1000}` : "capture ratio unavailable",
       "without a counterfactual replay, beneficial cannot be established from one trade"],
      "LOW");
  if (partials === 0 && capture != null && capture < 0.4 && (mfeR ?? 0) >= 1) {
    hypotheses.push(`The trade gave back most of its MFE (capture ${Math.round(capture * 100) / 100}) with no partials — test partial-booking rules for this setup.`);
  }

  // 12 — trailing stop
  const stopKind = String((management as any).stop_loss_kind ?? "");
  add(12, "Was the trailing stop effective?",
      (num(management.stop_modifications) ?? 0) > 0 || /TRAIL/i.test(stopKind) ? "PARTIAL" : "UNKNOWN",
      [`stop modifications: ${management.stop_modifications ?? 0}`, stopKind ? `stop kind ${stopKind}` : "stop kind not recorded",
       "effectiveness requires a counterfactual exit comparison"],
      "LOW");

  // 13 — rule violations
  add(13, "Did the trade violate any rules?", flags.length ? "YES" : plan ? "NO" : "UNKNOWN",
      flags.length ? flags.map((f) => `${f.code}: ${f.detail ?? ""}`) : [plan ? "no rule violation flags recorded" : "no plan means no rules to check"],
      flags.length ? "HIGH" : "MEDIUM");

  // 14 — market change
  add(14, "Did market conditions change during the trade?",
      exitRegime && pre.market_regime ? (exitRegime === pre.market_regime ? "NO" : "YES") : "UNKNOWN",
      [`entry ${pre.market_regime ?? "unavailable"} → exit ${exitRegime ?? "unavailable"}`],
      exitRegime ? "MEDIUM" : "LOW");

  // 15 — result vs hypothesis
  add(15, "Was the final result consistent with the original hypothesis?",
      pre.hypothesis == null ? "UNKNOWN" : (net > 0 ? "YES" : "NO"),
      [pre.hypothesis ? `hypothesis: ${String(pre.hypothesis).slice(0, 240)}` : "no hypothesis recorded",
       `net ₹${net}`, "profit/loss alone does not validate the hypothesis — process is graded separately"],
      pre.hypothesis ? "MEDIUM" : "LOW");

  // repeatable flags: only those tied to a generalizable rule get promoted
  const repeatable = flags
    .map((f) => String(f.code))
    .filter((c) => ["LATE_ENTRY", "STOP_MOVED_INCORRECTLY", "UNPLANNED_AVERAGING", "EXCESSIVE_SLIPPAGE", "STOP_MISSED_IN_MAe_WINDOW"].includes(c));

  const deterministicSummary = buildSummary(exp, outcome, questions, repeatable);

  let narrativeMode: "DETERMINISTIC" | "LLM" = "DETERMINISTIC";
  let summary = deterministicSummary;
  if (opts.useLlm) {
    const evidence = {
      symbol: exp.symbol, strategy: exp.strategy, setup: exp.setup, regime: exp.regime,
      direction: exp.direction, net_pnl: net, r_multiple: rm, mae_r: maeR, mfe_r: mfeR,
      process_score: outcome.process_score, quadrant: outcome.quadrant,
      exit_reason: outcome.exit_reason, flags: flags.map((f) => f.code),
      questions: questions.map((q) => ({ n: q.n, answer: q.answer })),
    };
    const llm = await llmJson<{ summary: string }>(
      { budgetLeft: 1, callsUsed: 0 },
      "You are the Trade Learning Reviewer of an AI trading research office. Write a 70-110 word evidence-based review of ONE closed SIMULATED paper trade. Use ONLY the supplied evidence. Do not invent prices, news or market data. Do not claim the trade was good because it made money, or bad because it lost. Distinguish process quality from outcome. No advice promises.",
      `EVIDENCE:\n${JSON.stringify(evidence)}\n\nRespond as JSON: {"summary": str}`,
    ).catch(() => null);
    if (llm?.summary) {
      summary = String(llm.summary).slice(0, 900);
      narrativeMode = "LLM";
    }
  }

  const review: LearningReview = {
    schema: "learning.review.v1",
    reviewedAt: new Date().toISOString(),
    facts, hypotheses, questions,
    process_quality: outcome.process_quality ?? "UNKNOWN",
    financial_outcome: net > 0 ? "PROFIT" : net < 0 ? "LOSS" : "FLAT",
    quadrant: outcome.quadrant ?? "UNKNOWN",
    repeatable_flags: Array.from(new Set(repeatable)),
    summary, narrative_mode: narrativeMode,
    limitations: [
      ...limitations,
      "MAE/MFE and regime comparisons use RESEARCH-gated daily bars; intrabar sequence is not reconstructed.",
      "A single trade can suggest a hypothesis but cannot establish a rule — recurrence is required.",
    ],
  };

  await db.tradeExperience.update({
    where: { id: exp.id },
    data: { reviewJson: JSON.stringify(review), reviewMode: narrativeMode, status: "REVIEWED",
            quadrant: outcome.quadrant ?? exp.quadrant },
  });
  await db.tradeExperienceEvent.create({
    data: { experienceId: exp.id, kind: "REVIEW", actor: "TRADE_LEARNING_REVIEWER",
            detail: `review completed (${narrativeMode}); quadrant ${review.quadrant}; ${repeatable.length} repeatable flag(s)`,
            payloadJson: JSON.stringify({ repeatable, hypotheses: review.hypotheses }) },
  });
  await indexExperience(exp.id).catch(() => {});
  await audit("AGENT:TRADE_LEARNING_REVIEWER", "TRADE_LEARNING_REVIEW", "TradeExperience", exp.id,
    `${exp.symbol}: ${review.quadrant} · ${review.financial_outcome} · process ${review.process_quality}`, { mode: narrativeMode });

  return { ok: true as const, review };
}

function buildSummary(exp: any, outcome: any, questions: Q[], repeatable: string[]): string {
  const net = outcome.net_pnl ?? 0;
  const rm = outcome.realized_r_multiple;
  const outcomeWord = net > 0 ? "profitable" : net < 0 ? "a loss" : "flat";
  const processWord = outcome.process_quality === "GOOD" ? "good process" : "poor process";
  const weak = questions.filter((q) => q.answer === "UNKNOWN" || q.answer === "PARTIAL").length;
  return `${exp.symbol} closed ${outcomeWord} (₹${net}, ${rm ?? "—"}R) with ${processWord} (score ${outcome.process_score ?? "n/a"}). ` +
    `${questions.length - weak}/${questions.length} review questions were answerable from recorded evidence; ${weak} were partial or unanswerable.` +
    (repeatable.length ? ` Rule flags: ${repeatable.join(", ")}. ` : " No repeatable rule violation was recorded. ") +
    `The outcome is graded separately from the process: ${outcome.quadrant ?? "UNKNOWN"}.`;
}
