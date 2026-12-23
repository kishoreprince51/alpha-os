/**
 * SCIENTIFIC METHOD WORKFLOW — OBSERVE → HYPOTHESIS → EXPERIMENT → VALIDATE.
 *
 * Hypotheses must cite supporting and contradicting trade IDs. Experiments run
 * one declared variable through the Python kernel, are reproducible (seed +
 * dataset fingerprint) and can only ever PROPOSE a lesson. No experiment may
 * modify production strategy code or risk policy — there is no code path for
 * it here.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { runEngine } from "@/lib/engine";
import { audit } from "@/lib/audit";
import { datasetForTraining } from "./dataset";
import { upsertLesson } from "./lessons";

function jp<T>(s: string | null | undefined, fb: T): T {
  try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; }
}

export async function createHypothesis(input: {
  statement: string; rationale: string;
  supportingTradeIds: string[]; contradictingTradeIds?: string[];
  featureDefs?: Record<string, unknown>; validationMethod?: string;
  createdBy?: string; code?: string;
}) {
  if (!input.supportingTradeIds?.length) {
    return { ok: false as const, error: "NO_SUPPORTING_EVIDENCE",
             detail: "a hypothesis must cite the trade IDs that motivated it" };
  }
  const code = input.code?.trim() || `HYP-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomBytes(2).toString("hex").toUpperCase()}`;
  const row = await db.researchHypothesis.create({
    data: {
      code, statement: input.statement.slice(0, 500), rationale: input.rationale.slice(0, 1200),
      status: "HYPOTHESIS",
      supportingTradeIdsJson: JSON.stringify(Array.from(new Set(input.supportingTradeIds))),
      contradictingTradeIdsJson: JSON.stringify(input.contradictingTradeIds ?? []),
      featureDefsJson: JSON.stringify(input.featureDefs ?? {}),
      validationMethod: input.validationMethod ?? "CHRONOLOGICAL_HOLDOUT_WITH_COST_AWARE_EXPECTANCY",
      createdBy: input.createdBy ?? "AGENT:QUANT_RESEARCHER",
    },
  });
  await audit(input.createdBy ?? "AGENT:QUANT_RESEARCHER", "RESEARCH_HYPOTHESIS_CREATED", "ResearchHypothesis", row.id,
    `${code}: ${input.statement.slice(0, 180)}`, { supporting: input.supportingTradeIds.length });
  return { ok: true as const, hypothesis: row, nextStep: "DESIGN_EXPERIMENT" };
}

const DIRECTIONAL: Record<string, "POSITIVE" | "NEGATIVE"> = {
  STRATEGY_FILTER: "POSITIVE", STOP_METHOD: "POSITIVE", EXIT_RULE: "POSITIVE", SIZING: "POSITIVE",
};

export async function runExperiment(input: {
  hypothesisId?: string; kind: string; variables: Record<string, unknown>;
  rules?: Record<string, unknown>; name?: string; createdBy?: string;
}) {
  const dataset = await datasetForTraining();
  if (!dataset.rows || dataset.insufficient_data) {
    return { ok: false as const, error: "INSUFFICIENT_DATA",
             detail: `dataset has ${dataset.rows ?? 0} rows; minimum is ${dataset.min_rows ?? 30}`,
             dataset_fingerprint: dataset.fingerprint ?? null };
  }
  const config = input.rules ?? {};
  let result: any;
  try {
    result = await runEngine<any>("learning.experiment", {
      kind: input.kind, rows: dataset.rows_data,
      variables: input.variables, rules: config,
      dataset_fingerprint: dataset.fingerprint,
    }, 120_000);
  } catch (e) {
    return { ok: false as const, error: "EXPERIMENT_FAILED", detail: String((e as Error)?.message ?? e).slice(0, 300) };
  }

  const row = await db.learningExperiment.create({
    data: {
      hypothesisId: input.hypothesisId ?? null,
      name: input.name ?? `${input.kind} experiment`,
      kind: String(input.kind).toUpperCase(),
      variablesJson: JSON.stringify(input.variables),
      baselineJson: JSON.stringify(result.baseline ?? {}),
      candidateJson: JSON.stringify(result.candidate ?? {}),
      resultJson: JSON.stringify(result),
      verdict: result.verdict ?? "INCONCLUSIVE",
      datasetFingerprint: dataset.fingerprint,
      seed: Number(config.seed ?? 42), reproducible: true,
      createdBy: input.createdBy ?? "AGENT:QUANT_RESEARCHER",
    },
  });

  let hypothesis: any = null;
  if (input.hypothesisId) {
    hypothesis = await db.researchHypothesis.update({
      where: { id: input.hypothesisId },
      data: {
        status: result.verdict === "PASSED" ? "BACKTESTED" : "REJECTED",
        resultsJson: JSON.stringify({ experimentId: row.id, ...result }),
        datasetFingerprint: dataset.fingerprint,
        decision: result.verdict === "PASSED"
          ? "PASSED_BACKTEST_REQUIRES_PAPER_VALIDATION"
          : `REJECTED: ${(result.reasons ?? []).join("; ").slice(0, 400)}`,
        limitations: result.limitations ?? null,
      },
    }).catch(() => null);
  }

  let lesson: any = null;
  if (result.verdict === "PASSED") {
    const tradeIds = (dataset.rows_data ?? []).map((r: any) => r.trade_id).filter(Boolean).slice(0, 200);
    const variable = String(result.variable ?? JSON.stringify(input.variables)).slice(0, 120);
    lesson = await upsertLesson({
      title: `Experiment ${row.id.slice(0, 8)}: ${input.kind} candidate improved expectancy`,
      statement: `${input.kind} candidate (${variable}) improves net expectancy on the recorded sample`,
      kind: "PROCEDURAL", polarity: DIRECTIONAL[String(input.kind).toUpperCase()] ?? "POSITIVE",
      scope: input.kind, regime: null,
      sourceTradeIds: tradeIds,
      contradictingTradeIds: [],
      confidence: Math.max(0.05, Math.min(0.5, Number(result.paired_bootstrap?.delta ?? 0))),
      limitations: `${result.simulation}. ${result.limitations} Dataset ${dataset.fingerprint}. ` +
                   `Experiment ${row.id}; PASSED experiments still require paper validation and owner approval.`,
      createdBy: "AGENT:QUANT_RESEARCHER",
      revalidateAfterDays: 45,
    });
  }

  await audit(input.createdBy ?? "AGENT:QUANT_RESEARCHER", "LEARNING_EXPERIMENT_RUN", "LearningExperiment", row.id,
    `${input.kind}: ${result.verdict} (delta ${result.paired_bootstrap?.delta ?? "n/a"}R)`,
    { dataset: dataset.fingerprint, verdict: result.verdict });

  return {
    ok: true as const, experiment: row, result, hypothesis, lesson,
    nextStep: result.verdict === "PASSED" ? "PAPER_TEST_AND_OWNER_REVIEW" : "REVISE_OR_REJECT",
    canModifyStrategy: false,
  };
}

export async function listResearch(limit = 50) {
  const [hypotheses, experiments] = await Promise.all([
    db.researchHypothesis.findMany({ orderBy: { createdAt: "desc" }, take: limit }),
    db.learningExperiment.findMany({ orderBy: { createdAt: "desc" }, take: limit }),
  ]);
  return {
    hypotheses: hypotheses.map((h) => ({ ...h,
      supportingTradeIds: jp<string[]>(h.supportingTradeIdsJson, []),
      contradictingTradeIds: jp<string[]>(h.contradictingTradeIdsJson, []),
      results: jp<any>(h.resultsJson, {}) })),
    experiments: experiments.map((e) => ({ ...e,
      variables: jp<any>(e.variablesJson, {}), result: jp<any>(e.resultJson, {}) })),
  };
}
