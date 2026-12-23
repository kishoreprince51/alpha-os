/** Owner-only API for the 13-stage Strategy Validation Pipeline (Phase 3).
 *  RESEARCH / PAPER QUALIFICATION ONLY — NOT LIVE TRADING.
 *  No live execution, broker credentials, strategy auto-promotion, capital or
 *  OMS controls exist on this route. Every submission, rejection and failure
 *  is written to the append-only audit trail. */
import { ownerGuard } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { fail, handleError, ok, readJson } from "@/lib/api";
import {
  FINAL_DECISIONS,
  REVALIDATION_TRIGGERS,
  STAGE_DEFINITIONS,
  STAGE_STATUSES,
  VALIDATION_LABEL,
} from "@/lib/validation/types";
import { buildTestOnlyPreset, validateValidationRequest } from "@/lib/validation/request-validator";
import {
  loadTestOnlyFixture,
  runValidationEngine,
  validateValidationOutput,
  validationEngineAvailable,
} from "@/lib/validation/runner";
import { getValidationRun, listValidationRuns, persistValidationRun } from "@/lib/validation/service";

export async function GET(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const url = new URL(req.url);
    const runId = url.searchParams.get("runId");
    if (runId) {
      const run = await getValidationRun(runId);
      if (!run) return fail("VALIDATION_RUN_NOT_FOUND", "no validation run with that id", 404);
      return ok({ run, label: VALIDATION_LABEL });
    }
    const runs = await listValidationRuns(Number(url.searchParams.get("limit") ?? 30));
    return ok({
      runs,
      latest: runs[0] ?? null,
      label: VALIDATION_LABEL,
      engine: validationEngineAvailable(),
      stageDefinitions: STAGE_DEFINITIONS,
      statuses: STAGE_STATUSES,
      decisions: FINAL_DECISIONS,
      revalidationTriggers: REVALIDATION_TRIGGERS,
      presetAvailable: loadTestOnlyFixture() !== null,
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  const body = await readJson(req);
  const action = String(body.action ?? "run");

  try {
    if (action === "run") {
      let payload: Record<string, any>;
      let presetUsed: string | null = null;
      if (body.payload && typeof body.payload === "object") {
        payload = body.payload;
      } else {
        // Only the synthetic TEST_ONLY fixture can be started from the UI preset.
        const fixture = loadTestOnlyFixture();
        if (!fixture) {
          await audit("OWNER", "VALIDATION_REQUEST_REJECTED", "PipelineRun", null, "validation preset unavailable", { reason: "TEST_ONLY fixture missing or invalid" });
          return fail("VALIDATION_PRESET_UNAVAILABLE", "TEST_ONLY fixture is not available", 422);
        }
        const strategyKey = body.preset === "TEST_ONLY_SMA_5_15_LS" ? "SMA_5_15_LS" : "BREAKOUT_10_LS";
        presetUsed = String(body.preset ?? "TEST_ONLY_BREAKOUT_10_LS");
        payload = buildTestOnlyPreset(fixture, { strategyKey });
      }

      const check = validateValidationRequest(payload);
      if (!check.ok) {
        await audit("OWNER", "VALIDATION_REQUEST_REJECTED", "PipelineRun", null, "validation request rejected before execution", {
          errors: check.errors.slice(0, 10), preset: presetUsed,
        });
        return fail("VALIDATION_REQUEST_REJECTED", check.errors.join("; "), 422, { errors: check.errors, label: VALIDATION_LABEL });
      }

      await audit("OWNER", "VALIDATION_RUN_STARTED", "PipelineRun", null, `strategy validation started: ${payload.strategy.strategy_id} v${payload.strategy.version}`, {
        strategy_id: payload.strategy.strategy_id,
        strategy_version: payload.strategy.version,
        engine_strategy: payload.strategy.engine_strategy,
        dataset_classification: payload.dataset.classification,
        rows: payload.bars.length,
        preset: presetUsed,
        live_trading_authorized: false,
      });

      let record;
      let rawTookMs: number | null = null;
      try {
        const res = await runValidationEngine(payload, 180_000);
        record = res.record;
        rawTookMs = res.rawTookMs;
      } catch (e) {
        const message = String((e as Error)?.message ?? e).slice(0, 400);
        await audit("SYSTEM", "VALIDATION_RUN_FAILED", "PipelineRun", null, "validation engine call failed", { error: message, preset: presetUsed });
        return fail("VALIDATION_ENGINE_FAILED", message, 422, { label: VALIDATION_LABEL });
      }

      // defence in depth: reject engine output that claims live authorisation or auto-promotion
      const shape = validateValidationOutput(record);
      if (!shape.ok) {
        await audit("SYSTEM", "VALIDATION_OUTPUT_REJECTED", "PipelineRun", null, "engine output failed independent shape validation", { errors: shape.errors });
        return fail("VALIDATION_OUTPUT_REJECTED", shape.errors.join("; "), 502, { label: VALIDATION_LABEL });
      }

      const persisted = await persistValidationRun(record, {
        trigger: presetUsed ? "OWNER_PRESET" : "OWNER",
        performanceDeteriorated: body.performanceDeteriorated === true,
        dataQualityProblem: body.dataQualityProblem === true,
        executionPolicyChanged: body.executionPolicyChanged === true,
      });

      const stored = await getValidationRun(persisted.runId);
      return ok({
        runId: persisted.runId,
        pipelineRunId: persisted.runId,
        evidenceIds: persisted.evidenceIds,
        experimentId: persisted.experimentId,
        revalidation: persisted.revalidation,
        staleEvidenceCount: persisted.staleEvidenceCount,
        engineTookMs: rawTookMs,
        record,
        stored,
        label: VALIDATION_LABEL,
      }, { status: 200 });
    }

    if (action === "status") {
      const runId = String(body.runId ?? "");
      const run = await getValidationRun(runId);
      if (!run) return fail("VALIDATION_RUN_NOT_FOUND", "no validation run with that id", 404);
      return ok({ run, label: VALIDATION_LABEL });
    }

    return fail("UNKNOWN_ACTION", `unsupported action: ${action}`, 400);
  } catch (e) {
    await audit("SYSTEM", "VALIDATION_API_ERROR", "PipelineRun", null, "validation API error", {
      action, error: String((e as Error)?.message ?? e).slice(0, 300),
    });
    return handleError(e);
  }
}
