import { ownerGuard } from "@/lib/auth";
/**
 * SELF-LEARNING INTELLIGENCE API.
 *
 * GET  — dashboard bundle (overview, analytics, lessons, skills, models,
 *        research, timeline). Read-only.
 * POST — bounded actions. Learning can never change risk policy, stops,
 *        position size, capital or live-trading configuration: no such action
 *        exists here. Promotion/activation/rollback require the OWNER actor and
 *        an explicit confirmation token; agent actors are refused by the
 *        libraries themselves.
 */
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { learningOverview, learningAnalytics, learningTimeline } from "@/lib/learning/analytics";
import { listLessons, transitionLesson, expireLessons, LESSON_STATUSES, type LessonStatus } from "@/lib/learning/lessons";
import { listSkills, seedSkills, proposeSkillUpdate, activateSkillVersion, rollbackSkill } from "@/lib/learning/skills";
import { listModels, runTraining, promoteModel, rollbackModel, driftCheck, trainingStatus } from "@/lib/learning/ml";
import { listResearch, createHypothesis, runExperiment } from "@/lib/learning/research";
import { queueTradeLearning, sweepUnlearnedTrades, ensureLearningSeeded } from "@/lib/learning/pipeline";
import { learningTick } from "@/lib/learning/scheduler";
import { appendCorrection, getExperience } from "@/lib/learning/experience";
import { reindexAllExperiences, similarTrades, searchExperiences } from "@/lib/learning/memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function jp<T>(s: string | null | undefined, fb: T): T {
  try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; }
}

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const view = url.searchParams.get("view");
    if (view === "experiences") {
      const res = await searchExperiences({
        q: url.searchParams.get("q") ?? undefined,
        strategy: url.searchParams.get("strategy") ?? undefined,
        regime: url.searchParams.get("regime") ?? undefined,
        setup: url.searchParams.get("setup") ?? undefined,
        symbol: url.searchParams.get("symbol") ?? undefined,
        direction: url.searchParams.get("direction") ?? undefined,
        quadrant: url.searchParams.get("quadrant") ?? undefined,
        exitReason: url.searchParams.get("exitReason") ?? undefined,
        limit: Number(url.searchParams.get("limit") ?? 50),
      });
      return ok(res);
    }
    if (view === "timeline") return ok(await learningTimeline());
    if (view === "models") return ok({ ...(await listModels()), training: await trainingStatus() });

    // Default bundle — dashboard payload.
    const [overview, analytics, lessons, skills, models, research, timeline, drafts, runs] = await Promise.all([
      learningOverview(),
      learningAnalytics(),
      listLessons(),
      listSkills(),
      listModels(),
      listResearch(30),
      learningTimeline(60),
      db.trainingProgram.findMany({ orderBy: { startedAt: "desc" }, take: 5 }).catch(() => []),
      db.learningRun.findMany({ orderBy: { startedAt: "desc" }, take: 30 }),
    ]);
    return ok({
      overview, analytics,
      lessons: lessons.map((l) => ({ ...l,
        sourceTradeIds: jp<string[]>(l.sourceTradeIdsJson, []),
        contradictingTradeIds: jp<string[]>(l.contradictingTradeIdsJson, []) })),
      skills, models, research, timeline,
      training: await trainingStatus(),
      runs: runs.map((r) => ({ ...r, detail: jp<any>(r.detailJson, {}) })),
      trainingPrograms: drafts,
      safety: {
        liveTradingEnabled: false,
        automaticModelPromotion: false,
        learningCanModifyRiskPolicy: false,
        learningCanPlaceOrders: false,
        ownerApprovalRequiredFor: ["model promotion", "model rollback", "skill activation", "skill rollback", "lesson ACTIVE"],
      },
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  const body = await readJson(req);
  const action = String(body.action ?? "");
  const actor = String(body.actor ?? "OWNER_WEB");
  if (actor.startsWith("AGENT:") && ["promote_model", "rollback_model", "activate_skill", "rollback_skill", "transition_lesson"].includes(action) && body.status === "ACTIVE") {
    return fail("HUMAN_APPROVAL_REQUIRED", "an agent cannot promote models or activate procedures", 403);
  }
  try {
    switch (action) {
      /* ── ingestion / pipeline ── */
      case "ingest_trade": {
        const tradeId = String(body.tradeId ?? "");
        if (!tradeId) return fail("TRADE_ID_REQUIRED", "", 422);
        const res = await queueTradeLearning(tradeId, { trigger: "MANUAL" });
        return ok(res);
      }
      case "sweep": {
        const res = await sweepUnlearnedTrades(Number(body.limit ?? 10));
        return ok(res);
      }
      case "tick": {
        const res = await learningTick({ force: true });
        return ok(res);
      }
      case "seed_skills": return ok(await ensureLearningSeeded());
      case "reindex": return ok(await reindexAllExperiences(Number(body.limit ?? 500)));

      /* ── experience reads + append-only corrections ── */
      case "get_experience": {
        const exp = await getExperience(String(body.id ?? ""));
        return exp ? ok(exp) : fail("EXPERIENCE_NOT_FOUND", "", 404);
      }
      case "correct_experience": {
        const res = await appendCorrection(String(body.id ?? ""), actor, String(body.detail ?? ""), body.payload ?? {});
        return ok(res);
      }
      case "retrieve_similar": {
        const res = await similarTrades(body.context ?? {}, { limit: Number(body.limit ?? 20) });
        return ok(res);
      }

      /* ── memory ── */
      case "transition_lesson": {
        const status = String(body.status ?? "") as LessonStatus;
        if (!LESSON_STATUSES.includes(status)) return fail("UNKNOWN_STATUS", status, 422);
        const res = await transitionLesson(String(body.id ?? ""), status, actor, body.note);
        return res.ok ? ok(res) : fail(res.error, (res as any).detail ?? "", 409);
      }
      case "expire_lessons": return ok({ expired: await expireLessons() });

      /* ── procedural skills ── */
      case "propose_skill": {
        const res = await proposeSkillUpdate({
          slug: String(body.slug ?? ""), changeSummary: String(body.changeSummary ?? ""),
          procedure: Array.isArray(body.procedure) ? body.procedure.map(String) : undefined,
          whenToApply: body.whenToApply ? String(body.whenToApply) : undefined,
          riskConditions: Array.isArray(body.riskConditions) ? body.riskConditions.map(String) : undefined,
          limitations: body.limitations ? String(body.limitations) : undefined,
          sourceLessonIds: Array.isArray(body.sourceLessonIds) ? body.sourceLessonIds.map(String) : [],
          evidence: Array.isArray(body.evidence) ? body.evidence : [],
          actor,
        });
        return res.ok ? ok(res) : fail(res.error, (res as any).detail ?? "", 422);
      }
      case "activate_skill": {
        const res = await activateSkillVersion(String(body.skillId ?? ""), Number(body.version ?? 0), actor, body.confirmToken);
        return res.ok ? ok(res) : fail(res.error, (res as any).detail ?? "", 409);
      }
      case "rollback_skill": {
        const res = await rollbackSkill(String(body.skillId ?? ""), Number(body.toVersion ?? 0), actor);
        return res.ok ? ok(res) : fail(res.error, (res as any).detail ?? "", 409);
      }

      /* ── ML lifecycle ── */
      case "train": {
        const res = await runTraining({ trigger: "MANUAL", actor });
        return res.status === "FAILED" ? fail("TRAINING_FAILED", res.detail ?? "", 500) : ok(res);
      }
      case "promote_model": {
        const res = await promoteModel(String(body.modelId ?? ""), String(body.version ?? ""), actor, body.confirmToken);
        return res.ok ? ok(res) : fail(res.error, (res as any).detail ?? "", 409);
      }
      case "rollback_model": {
        const res = await rollbackModel(String(body.modelId ?? ""), actor, body.confirmToken);
        return res.ok ? ok(res) : fail(res.error, (res as any).detail ?? "", 409);
      }
      case "drift": {
        const res = await driftCheck(String(body.modelId ?? "OUTCOME"));
        return res.ok ? ok(res) : fail(res.error, (res as any).detail ?? "", 409);
      }

      /* ── research ── */
      case "create_hypothesis": {
        const res = await createHypothesis({
          statement: String(body.statement ?? ""), rationale: String(body.rationale ?? ""),
          supportingTradeIds: Array.isArray(body.supportingTradeIds) ? body.supportingTradeIds.map(String) : [],
          contradictingTradeIds: Array.isArray(body.contradictingTradeIds) ? body.contradictingTradeIds.map(String) : [],
          featureDefs: body.featureDefs ?? {}, validationMethod: body.validationMethod,
          createdBy: actor,
        });
        return res.ok ? ok(res) : fail(res.error, (res as any).detail ?? "", 422);
      }
      case "run_experiment": {
        const res = await runExperiment({
          hypothesisId: body.hypothesisId ? String(body.hypothesisId) : undefined,
          kind: String(body.kind ?? ""), variables: body.variables ?? {},
          rules: body.rules ?? {}, name: body.name ? String(body.name) : undefined, createdBy: actor,
        });
        return res.ok ? ok(res) : fail(res.error, (res as any).detail ?? "", 422);
      }

      default:
        return fail("UNKNOWN_ACTION", action, 400);
    }
  } catch (e) {
    return handleError(e);
  }
}
