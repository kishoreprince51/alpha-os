/**
 * BACKGROUND TRADE LEARNING PIPELINE — one durable workflow per closed trade.
 *
 *   TRADE_CLOSED → RECONCILE → SAVE_EXPERIENCE → CALCULATE_LABELS → ANALYZE
 *   → EXTRACT_LESSONS → UPDATE_DATASET → MEMORY_REVIEW → ML_PIPELINE → NOTIFY
 *
 * Guarantees:
 *   * the durable Workflow engine provides a unique idemKey per trade, leases,
 *     retries with backoff, crash recovery and dead-lettering;
 *   * every STAGE has its own LearningRun dedupe key, so a retried workflow
 *     never re-runs completed work and never records the same trade twice
 *     (the TradeExperience.tradeId UNIQUE constraint is the final backstop);
 *   * the pipeline runs asynchronously after the financial transaction commits
 *     and never blocks order handling;
 *   * model TRAINING is not performed here — ML_PIPELINE only records whether
 *     a controlled training run is due (every trade updates experience; it must
 *     not retrain the production model).
 */
import "server-only";
import { db } from "@/lib/db";
import { registerWorkflowKind, createWorkflow, executeWorkflow, requeueWorkflow } from "@/lib/workflow/engine";
import { postNoticeboard } from "@/lib/office/store";
import { audit } from "@/lib/audit";
import { checkEligibility, saveExperience } from "./experience";
import { reviewExperience } from "./reviewer";
import { aggregateSemanticFindings } from "./memory";
import { buildLearningDataset } from "./dataset";
import { reviewLessonsForSkillUpdates, seedSkills } from "./skills";
import { trainingStatus } from "./ml";
import { createHypothesis } from "./research";
import { expireLessons } from "./lessons";

const KIND = "TRADE_LEARNING";

type StageCtx = { input: Record<string, any>; outputs: Record<string, Record<string, any>> };

function jp<T>(s: string | null | undefined, fb: T): T {
  try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; }
}

/**
 * Idempotent stage wrapper. A COMPLETED stage is returned from its ledger; a
 * FAILED stage is retried (the workflow engine re-invokes the step).
 */
async function runStage<T>(tradeId: string, stage: string, fn: () => Promise<T>): Promise<T> {
  const dedupeKey = `learn:${tradeId}:${stage}`;
  const existing = await db.learningRun.findUnique({ where: { dedupeKey } });
  if (existing?.status === "COMPLETED") {
    return jp<T>(existing.detailJson, {} as T);
  }
  const attempt = (existing?.attempt ?? 0) + 1;
  await db.learningRun.upsert({
    where: { dedupeKey },
    create: { tradeId, stage, dedupeKey, status: "RUNNING", attempt, detailJson: "{}" },
    update: { status: "RUNNING", attempt, error: null, startedAt: new Date(), finishedAt: null },
  });
  try {
    const out = await fn();
    await db.learningRun.update({
      where: { dedupeKey },
      data: { status: "COMPLETED", detailJson: JSON.stringify(out ?? {}), finishedAt: new Date() },
    });
    return out;
  } catch (e: any) {
    await db.learningRun.update({
      where: { dedupeKey },
      data: { status: "FAILED", error: String(e?.message ?? e).slice(0, 500), finishedAt: new Date() },
    }).catch(() => {});
    throw e;
  }
}

/* ─────────────────────────── stages ─────────────────────────── */

async function reconcile(ctx: StageCtx) {
  const tradeId = String(ctx.input.tradeId);
  return runStage(tradeId, "RECONCILE", async () => {
    const elig = await checkEligibility(tradeId);
    if (!elig.eligible) return { eligible: false, reason: elig.reason, detail: (elig as any).detail };
    return { eligible: true };
  });
}

async function save(ctx: StageCtx) {
  const tradeId = String(ctx.input.tradeId);
  const rec = ctx.outputs.RECONCILE as any;
  if (!rec?.eligible) return { skipped: true, reason: rec?.reason };
  return runStage(tradeId, "SAVE_EXPERIENCE", async () => {
    const res = await saveExperience(tradeId, { pipelineRunId: ctx.input.pipelineRunId ?? undefined });
    return res;
  });
}

async function labels(ctx: StageCtx) {
  const tradeId = String(ctx.input.tradeId);
  const saved = ctx.outputs.SAVE_EXPERIENCE as any;
  if (!saved || saved.status === "SKIPPED" || saved.skipped) return { skipped: true };
  const experienceId = saved.experienceId;
  if (!experienceId) return { skipped: true, reason: "NO_EXPERIENCE_ID" };
  return runStage(tradeId, "CALCULATE_LABELS", async () => {
    const exp = await db.tradeExperience.findUnique({ where: { id: experienceId } });
    if (!exp) throw new Error("EXPERIENCE_NOT_FOUND");
    const labelsObj = jp<any>(exp.labelsJson, {});
    const outcome = jp<any>(exp.outcomeJson, {});
    await db.tradeExperience.update({
      where: { id: experienceId },
      data: {
        status: "LABELED",
        quadrant: outcome.quadrant ?? exp.quadrant,
        labelsJson: JSON.stringify({ ...labelsObj, labeled_at: new Date().toISOString() }),
      },
    });
    await db.tradeExperienceEvent.create({
      data: { experienceId, kind: "LABEL", actor: "SYSTEM",
              detail: `labels confirmed: R ${labelsObj.r_multiple ?? "n/a"}, quadrant ${outcome.quadrant}`,
              payloadJson: JSON.stringify({ r_multiple: labelsObj.r_multiple ?? null }) },
    });
    return { experienceId, labels: labelsObj.r_multiple ?? null, quadrant: outcome.quadrant ?? null };
  });
}

async function analyze(ctx: StageCtx) {
  const tradeId = String(ctx.input.tradeId);
  const lab = ctx.outputs.CALCULATE_LABELS as any;
  if (!lab?.experienceId) return { skipped: true };
  return runStage(tradeId, "ANALYZE", async () => {
    const useLlm = process.env.LEARNING_LLM_REVIEW !== "off" && process.env.LLM_PROVIDER !== "none";
    const res = await reviewExperience(lab.experienceId, { useLlm });
    if (!res.ok) return { reviewed: false, error: res.error };
    return {
      reviewed: true,
      experienceId: lab.experienceId,
      quadrant: res.review.quadrant,
      processQuality: res.review.process_quality,
      financialOutcome: res.review.financial_outcome,
      repeatableFlags: res.review.repeatable_flags,
      hypotheses: res.review.hypotheses,
      mode: res.review.narrative_mode,
    };
  });
}

async function extractLessons(ctx: StageCtx) {
  const tradeId = String(ctx.input.tradeId);
  const analysis = ctx.outputs.ANALYZE as any;
  if (!analysis?.reviewed) return { skipped: true };
  return runStage(tradeId, "EXTRACT_LESSONS", async () => {
    const aggregate = await aggregateSemanticFindings();
    // Single-trade observations become HYPOTHESES (research queue), never rules.
    const created: string[] = [];
    for (const [i, statement] of (analysis.hypotheses ?? []).slice(0, 3).entries()) {
      const code = `HYP-REV-${tradeId.slice(0, 10)}-${i + 1}`;
      const exists = await db.researchHypothesis.findUnique({ where: { code } });
      if (exists) continue;
      const res = await createHypothesis({
        code, statement, rationale: `Generated by the post-trade review of ${tradeId} (single observation).`,
        supportingTradeIds: [tradeId], validationMethod: "REQUIRES_RECURRENCE_BEFORE_EXPERIMENT",
        createdBy: "AGENT:TRADE_LEARNING_REVIEWER",
      });
      if (res.ok) created.push(res.hypothesis.code);
    }
    const stale = await expireLessons();
    return { aggregate, hypothesesCreated: created, lessonsExpired: stale };
  });
}

async function updateDataset(ctx: StageCtx) {
  const tradeId = String(ctx.input.tradeId);
  return runStage(tradeId, "UPDATE_DATASET", async () => {
    const ds = await buildLearningDataset({ persist: true, markExperiences: true });
    await db.tradeExperience.updateMany({ where: { tradeId }, data: { status: "DATASET" } });
    return { fingerprint: ds.fingerprint, rows: ds.rows, insufficient: ds.insufficient_data,
             train: ds.train_rows, validation: ds.validation_rows, test: ds.test_rows,
             leakageChecks: ds.leakage_checks, warnings: ds.warnings };
  });
}

async function memoryReview(ctx: StageCtx) {
  const tradeId = String(ctx.input.tradeId);
  return runStage(tradeId, "MEMORY_REVIEW", async () => {
    const proposals = await reviewLessonsForSkillUpdates(25).catch((e) => ({ proposals: [], error: String(e?.message ?? e).slice(0, 200) }));
    return { skillProposals: Array.isArray((proposals as any).proposals) ? (proposals as any).proposals.length : 0,
             detail: proposals };
  });
}

async function mlPipeline(ctx: StageCtx) {
  const tradeId = String(ctx.input.tradeId);
  return runStage(tradeId, "ML_PIPELINE", async () => {
    // Deliberately does NOT train here: one trade must not retrain production.
    const status = await trainingStatus();
    await db.tradeExperience.updateMany({ where: { tradeId }, data: { status: "COMPLETE" } });
    return { trainingDue: status.due, reasons: status.reasons, thresholds: status.thresholds,
             note: "queued for the controlled training scheduler; no model was retrained by this trade" };
  });
}

async function notify(ctx: StageCtx) {
  const tradeId = String(ctx.input.tradeId);
  return runStage(tradeId, "NOTIFY", async () => {
    const analysis = ctx.outputs.ANALYZE as any;
    const ds = ctx.outputs.UPDATE_DATASET as any;
    const mem = ctx.outputs.MEMORY_REVIEW as any;
    const important = analysis?.quadrant === "POOR_PROCESS_PROFIT"
      || (analysis?.repeatableFlags ?? []).length > 0;
    if (important) {
      await postNoticeboard({
        kind: "PERFORMANCE", source: "SYSTEM", dataLabel: "SIMULATED",
        title: `Trade learned with process flags — ${tradeId.slice(0, 8)}`,
        body: [
          `Quadrant: ${analysis.quadrant} (process ${analysis.processQuality}, outcome ${analysis.financialOutcome}).`,
          (analysis.repeatableFlags ?? []).length ? `Rule flags: ${analysis.repeatableFlags.join(", ")}.` : "",
          "The trade updated experience memory, semantic findings and the research dataset. " +
            "No strategy or risk policy was changed; a profitable outcome with a poor process is not treated as a good decision.",
        ].filter(Boolean).join("\n"),
        payload: { tradeId, experienceId: analysis.experienceId, quadrant: analysis.quadrant },
      }).catch(() => {});
    }
    return { notified: important, quadrant: analysis?.quadrant ?? null,
             dataset: ds?.fingerprint ?? null, skillProposals: mem?.skillProposals ?? 0 };
  });
}

/* ─────────────────────────── registration ─────────────────────────── */

let registered = false;

/** Adapt a stage function to the workflow engine's StepResult contract. */
function step(name: string, fn: (ctx: StageCtx) => Promise<Record<string, unknown>>, maxAttempts: number) {
  return {
    name,
    maxAttempts,
    handler: async (ctx: any) => ({ output: (await fn(ctx as StageCtx)) as Record<string, unknown> }),
  };
}

export function ensureLearningKindsRegistered(): void {
  if (registered) return;
  registered = true;
  registerWorkflowKind(KIND, [
    step("RECONCILE", reconcile as any, 2),
    step("SAVE_EXPERIENCE", save as any, 3),
    step("CALCULATE_LABELS", labels as any, 2),
    step("ANALYZE", analyze as any, 2),
    step("EXTRACT_LESSONS", extractLessons as any, 2),
    step("UPDATE_DATASET", updateDataset as any, 2),
    step("MEMORY_REVIEW", memoryReview as any, 1),
    step("ML_PIPELINE", mlPipeline as any, 2),
    step("NOTIFY", notify as any, 1),
  ]);
}

export type QueueResult = {
  workflowId: string | null;
  duplicate: boolean;
  status: string;
  detail?: string;
};

/**
 * Enqueue + execute learning for one closed trade. Safe to call from the fill
 * path: it never throws into the financial code, and the unique workflow key
 * makes duplicate calls harmless.
 */
export async function queueTradeLearning(tradeId: string, opts: { trigger?: string; wait?: boolean } = {}): Promise<QueueResult> {
  ensureLearningKindsRegistered();
  try {
    const created = await createWorkflow(KIND, { tradeId }, {
      idemKey: `learning:trade:${tradeId}`,
      trigger: opts.trigger ?? "SYSTEM",
    });
    if (!created.created) {
      const existing = await db.workflow.findUnique({ where: { id: created.workflowId } });
      if (existing && ["FAILED", "DEAD_LETTERED"].includes(existing.status)) {
        const rq = await requeueWorkflow(existing.id, opts.trigger ?? "SYSTEM");
        if (opts.wait !== false) await executeWorkflow(existing.id).catch(() => {});
        return { workflowId: existing.id, duplicate: true, status: rq.status };
      }
      return { workflowId: existing?.id ?? created.workflowId, duplicate: true, status: existing?.status ?? "DUPLICATE" };
    }
    if (opts.wait === false) {
      // Fire-and-forget is only for the post-commit hook; the scheduler sweep
      // retries anything a process restart interrupted.
      void executeWorkflow(created.workflowId).catch(() => {});
      return { workflowId: created.workflowId, duplicate: false, status: "QUEUED" };
    }
    const res = await executeWorkflow(created.workflowId);
    return { workflowId: created.workflowId, duplicate: false, status: res.status };
  } catch (e: any) {
    await audit("SYSTEM", "TRADE_LEARNING_QUEUE_FAILED", "PaperTrade", tradeId,
      `learning pipeline could not be queued: ${String(e?.message ?? e).slice(0, 240)}`, {}).catch(() => {});
    return { workflowId: null, duplicate: false, status: "FAILED", detail: String(e?.message ?? e).slice(0, 240) };
  }
}

/** Sweep: every reconciled closed trade gets learned exactly once. */
export async function sweepUnlearnedTrades(limit = 10) {
  ensureLearningKindsRegistered();
  const trades = await db.paperTrade.findMany({ orderBy: { exitAt: "desc" }, take: 400 });
  if (!trades.length) return { scanned: 0, queued: 0, results: [] };
  const learned = await db.tradeExperience.findMany({
    where: { tradeId: { in: trades.map((t) => t.id) } }, select: { tradeId: true },
  });
  const known = new Set(learned.map((l) => l.tradeId));
  const missing = trades.filter((t) => !known.has(t.id)).slice(0, limit);
  const results: Array<{ tradeId: string; status: string; reason?: string }> = [];
  for (const t of missing) {
    const res = await queueTradeLearning(t.id, { trigger: "SCHEDULER" });
    results.push({ tradeId: t.id, status: res.status, reason: res.detail });
    if (res.status === "COMPLETED" || res.duplicate) continue;
  }
  return { scanned: trades.length, queued: missing.length, results };
}

export async function ensureLearningSeeded() {
  ensureLearningKindsRegistered();
  return seedSkills();
}
