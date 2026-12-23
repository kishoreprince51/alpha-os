/**
 * LEARNING SCHEDULER — asynchronous background cycles.
 *
 *  • every 60 s: sweep reconciled trades that have no experience (crash/restart
 *    recovery; exact-once via the pipeline's workflow key);
 *  • EOD: daily learning summary (one row per IST day);
 *  • weekly: strategy review — semantic aggregation + skill-draft curation;
 *  • monthly: portfolio-level learning review + model registry status;
 *  • when due: one controlled training run (new observations / elapsed time).
 *
 * Dedupe keys in LearningRun make repeated scheduler ticks harmless. All work
 * is fire-and-forget with logged failures — none of it is on the order path.
 */
import "server-only";
import { db } from "@/lib/db";
import { postNoticeboard } from "@/lib/office/store";
import { audit } from "@/lib/audit";
import { ensureLearningKindsRegistered, sweepUnlearnedTrades } from "./pipeline";
import { aggregateSemanticFindings } from "./memory";
import { seedSkills, reviewLessonsForSkillUpdates } from "./skills";
import { expireLessons } from "./lessons";
import { runTraining, trainingStatus } from "./ml";
import { learningOverview } from "./analytics";

const G = globalThis as unknown as { __alphaLearningTimer?: ReturnType<typeof setInterval>; __alphaLearningBusy?: boolean };

function istDay(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}
function isoWeek(): string {
  const d = new Date();
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((t.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** One deduped scheduled review; returns SKIPPED when already run. */
async function scheduledReview(kind: "EOD" | "WEEKLY" | "MONTHLY", dedupeKey: string) {
  const existing = await db.learningRun.findUnique({ where: { dedupeKey } });
  if (existing?.status === "COMPLETED") return { status: "SKIPPED", detail: JSON.parse(existing.detailJson || "{}") };
  await db.learningRun.upsert({
    where: { dedupeKey },
    create: { stage: `${kind}_REVIEW`, dedupeKey, status: "RUNNING" },
    update: { status: "RUNNING", startedAt: new Date(), finishedAt: null, error: null },
  });
  try {
    const overview = await learningOverview();
    let detail: Record<string, unknown> = { overview };
    if (kind === "WEEKLY") {
      detail.aggregate = await aggregateSemanticFindings();
      detail.skillDrafts = await reviewLessonsForSkillUpdates(30);
    }
    if (kind === "MONTHLY") {
      detail.training = await trainingStatus();
      detail.expired = await expireLessons();
    }
    await db.learningRun.update({
      where: { dedupeKey }, data: { status: "COMPLETED", finishedAt: new Date(), detailJson: JSON.stringify(detail) },
    });
    if (kind !== "EOD") {
      await postNoticeboard({
        kind: "RESEARCH", source: "SYSTEM", dataLabel: "SIMULATED",
        title: `${kind === "WEEKLY" ? "Weekly strategy review" : "Monthly learning review"} — ${overview.experience.total} trades learned`,
        body: [
          `Total learned: ${overview.experience.total}; reviews complete: ${overview.experience.reviewed}; active lessons: ${overview.memory.activeLessons}.`,
          `Champion models: ${Object.entries(overview.models.champions).filter(([, v]) => v).length}/${Object.keys(overview.models.champions).length}.`,
          "This review aggregated research memory and drafted skill updates. Nothing was promoted or applied automatically — owner approval remains required.",
        ].join("\n"),
      }).catch(() => {});
    }
    return { status: "COMPLETED", detail };
  } catch (e: any) {
    await db.learningRun.update({
      where: { dedupeKey }, data: { status: "FAILED", finishedAt: new Date(), error: String(e?.message ?? e).slice(0, 400) },
    }).catch(() => {});
    return { status: "FAILED", error: String(e?.message ?? e).slice(0, 300) };
  }
}

let lastTrainingAttempt = 0;

export async function learningTick(opts: { force?: boolean } = {}) {
  if (G.__alphaLearningBusy) return { skipped: "BUSY" };
  G.__alphaLearningBusy = true;
  try {
    ensureLearningKindsRegistered();
    await seedSkills().catch(() => {});
    const sweep = await sweepUnlearnedTrades(5).catch((e) => ({ error: String(e?.message ?? e) }));
    const day = istDay();
    const eod = await scheduledReview("EOD", `learn:eod:${day}`);
    const weekly = await scheduledReview("WEEKLY", `learn:weekly:${isoWeek()}`);
    const monthly = await scheduledReview("MONTHLY", `learn:monthly:${day.slice(0, 7)}`);

    const status = await trainingStatus();
    let training: unknown = { skipped: true, due: false };
    const hour = 3600_000;
    if (status.due && (opts.force || Date.now() - lastTrainingAttempt > hour)) {
      lastTrainingAttempt = Date.now();
      training = await runTraining({ trigger: "SCHEDULER" }).catch((e) => ({ status: "FAILED", detail: String(e?.message ?? e) }));
    }
    await audit("SYSTEM", "LEARNING_TICK", "LearningRun", day,
      `sweep queued ${(sweep as any).queued ?? "?"}; EOD ${eod.status}; weekly ${weekly.status}; monthly ${monthly.status}; training ${(training as any).status ?? "not-due"}`,
      {}).catch(() => {});
    return { sweep, eod, weekly, monthly, trainingStatus: status, training };
  } finally {
    G.__alphaLearningBusy = false;
  }
}

export function startLearningScheduler(intervalMs = 60_000) {
  if (G.__alphaLearningTimer) return { started: false, reason: "ALREADY_RUNNING" };
  const timer = setInterval(() => { void learningTick().catch((e) => console.error("[learning] tick failed:", e)); }, intervalMs);
  timer.unref?.();
  G.__alphaLearningTimer = timer;
  // Run once shortly after boot so a restart immediately recovers the queue.
  setTimeout(() => { void learningTick().catch(() => {}); }, 8_000).unref?.();
  console.log(`[learning] scheduler started (every ${Math.round(intervalMs / 1000)}s; exact-once trade learning + daily/weekly/monthly reviews)`);
  return { started: true };
}

export function stopLearningScheduler() {
  if (G.__alphaLearningTimer) {
    clearInterval(G.__alphaLearningTimer);
    G.__alphaLearningTimer = undefined;
    return { stopped: true };
  }
  return { stopped: false };
}
