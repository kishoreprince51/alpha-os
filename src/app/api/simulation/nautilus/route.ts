/** Owner-only API for the NautilusTrader simulation experiment.
 *  SIMULATION_ONLY. No live trading, broker execution, capital or OMS controls.
 *  Every submission, retrieval, cancellation and failure is written to the audit trail. */
import { NextResponse } from "next/server";
import { ownerGuard } from "@/lib/auth";
import { audit, redact } from "@/lib/audit";
import { fail, handleError, ok, readJson } from "@/lib/api";
import { validateSimulationJob, sha256File, NAUTILUS_ROOT } from "@/lib/simulation/job-validator";
import { validateSimulationResult } from "@/lib/simulation/result-validator";
import {
  buildSimulationJob,
  cancelSimulationJob,
  getSimulationHealth,
  readJobState,
  savedResultPath,
  submitSimulationJob,
} from "@/lib/simulation/nautilus-adapter";
import { attachSimulationEvidence, evaluateSimulationStage } from "@/lib/simulation/pipeline";
import type { SimulationJob } from "@/lib/simulation/types";
import { SIMULATION_LABEL } from "@/lib/simulation/types";
import fs from "node:fs";
import path from "node:path";

/** Read the latest same-dataset comparison (static Phase 2B artifact) if present. */
function readComparisonArtifact(): Record<string, any> | null {
  try {
    const file = path.join(NAUTILUS_ROOT, "out", "phase2b_comparison.json");
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return data?.environment === "SIMULATION_ONLY" ? data : null;
  } catch {
    return null;
  }
}

/** Server-side preset builder: only the TEST_ONLY synthetic fixture can be selected in the UI. */
function buildPresetJob(body: Record<string, any>): Record<string, any> | null {
  if (body.preset !== "TEST_ONLY_SMA_CROSS") return null;
  const fixture = path.join(NAUTILUS_ROOT, "fixtures", "test_only_RELIANCE_daily_240.csv");
  if (!fs.existsSync(fixture)) return null;
  const sha = sha256File(fixture);
  const rows = fs.readFileSync(fixture, "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#") && !l.startsWith("ts,")).length;
  const requested = Number(body.initialCapital ?? 100000);
  const capital = Number.isFinite(requested) ? Math.min(100000, Math.max(1, Math.round(requested))) : 100000;
  return buildSimulationJob({
    job_id: String(body.jobId ?? ""),
    strategy_id: "ALPHA-SMA-CROSS",
    strategy_version: "1.0.0",
    dataset_id: sha.slice(0, 16),
    dataset_path: "fixtures/test_only_RELIANCE_daily_240.csv",
    dataset_rows: rows,
    strategy_type: "SMA_CROSS",
    strategy_params: { fast: 20, slow: 50 },
    initial_capital: capital,
    owner_approved_budget: 100000,
    quantity: 10,
    fee_per_fill: 20,
    start: "2025-01-01",
    end: "2026-01-01",
  });
}

export async function GET() {
  const denied = await ownerGuard();
  if (denied) return denied;
  try {
    const health = await getSimulationHealth();
    return ok({ health, comparison: readComparisonArtifact(), label: SIMULATION_LABEL });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const denied = await ownerGuard();
  if (denied) return denied;
  const body = await readJson(req);
  const action = String(body.action ?? "submit");

  try {
    if (action === "status") {
      const jobId = String(body.jobId ?? "");
      const state = readJobState(jobId);
      if (!state) return fail("JOB_NOT_FOUND", "no simulation job with that id", 404);
      let result: unknown = null;
      let validation: ReturnType<typeof validateSimulationResult> | null = null;
      try {
        result = JSON.parse(fs.readFileSync(savedResultPath(jobId), "utf8"));
      } catch {
        result = null;
      }
      if (result && body.job) {
        const jobCheck = validateSimulationJob(body.job);
        if (jobCheck.ok) validation = validateSimulationResult(body.job as SimulationJob, result);
      }
      await audit("OWNER", "SIMULATION_STATUS_RETRIEVED", "SimulationJob", jobId, `simulation status ${state.state}`, {
        state: state.state,
        run_id: state.run_id ?? null,
      });
      return ok({ state: state.state, job: state, result, validation, label: SIMULATION_LABEL });
    }

    if (action === "cancel") {
      const jobId = String(body.jobId ?? "");
      const res = cancelSimulationJob(jobId);
      await audit("OWNER", "SIMULATION_CANCELLED", "SimulationJob", jobId, `simulation cancel requested → ${res.state}`, {
        state: res.state,
        errors: res.errors,
      });
      if (res.state === "REJECTED") return fail("CANCEL_REJECTED", res.errors.join("; "), 409);
      return ok({ state: res.state, errors: res.errors, label: SIMULATION_LABEL });
    }

    if (action === "health") {
      const health = await getSimulationHealth();
      await audit("OWNER", "SIMULATION_HEALTH_READ", "SimulationHealth", null, "simulation health read", redact(health) as unknown as Record<string, unknown>);
      return ok({ health, label: SIMULATION_LABEL });
    }

    if (action === "submit") {
      const job = body.job ?? buildPresetJob(body);
      if (!job) {
        await audit("OWNER", "SIMULATION_JOB_REJECTED", "SimulationJob", String(body?.jobId ?? "unknown"),
          "simulation preset or job missing", { reason: "no job payload or unknown preset" });
        return fail("SIMULATION_JOB_REJECTED", "job payload or known TEST_ONLY preset is required", 422, {
          state: "REJECTED", label: SIMULATION_LABEL,
        });
      }
      const jobCheck = validateSimulationJob(job);
      if (!jobCheck.ok) {
        await audit("OWNER", "SIMULATION_JOB_REJECTED", "SimulationJob", String(job?.job_id ?? "unknown"),
          "simulation job rejected before execution", { errors: jobCheck.errors });
        return fail("SIMULATION_JOB_REJECTED", jobCheck.errors.join("; "), 422, {
          state: "REJECTED", errors: jobCheck.errors, label: SIMULATION_LABEL,
        });
      }
      const submission = await submitSimulationJob(job);
      await audit("OWNER", "SIMULATION_JOB_SUBMITTED", "SimulationJob", submission.jobId,
        `simulation job ${submission.jobId} → ${submission.state}`, {
          state: submission.state,
          idempotent_replay: submission.idempotentReplay ?? false,
          engine: (job as SimulationJob).engine,
          engine_version: (job as SimulationJob).engine_version,
          dataset_id: (job as SimulationJob).dataset.dataset_id,
          warnings: submission.validation?.warnings ?? [],
          errors: submission.errors,
        });

      let evidence: Awaited<ReturnType<typeof attachSimulationEvidence>> | null = null;
      if (submission.result && submission.validation) {
        const stageDecision = evaluateSimulationStage(submission.validation, submission.result);
        if (body.attachEvidence !== false && submission.state === "COMPLETED") {
          try {
            evidence = await attachSimulationEvidence({
              runId: typeof body.runId === "string" ? body.runId : null,
              job: job as SimulationJob,
              result: submission.result,
              validation: submission.validation,
              state: submission.state,
            });
          } catch (e) {
            await audit("SYSTEM", "SIMULATION_EVIDENCE_FAILED", "SimulationJob", submission.jobId,
              "evidence attach failed", { error: String((e as Error)?.message ?? e).slice(0, 200) });
          }
        }
        return ok({
          state: submission.state,
          jobId: submission.jobId,
          idempotentReplay: submission.idempotentReplay ?? false,
          result: submission.result,
          validation: submission.validation,
          stageDecision,
          evidence,
          durationMs: submission.durationMs,
          label: SIMULATION_LABEL,
        }, { status: submission.state === "COMPLETED" ? 200 : 422 });
      }
      return NextResponse.json({
        ok: submission.state !== "FAILED" && submission.state !== "REJECTED",
        state: submission.state,
        jobId: submission.jobId,
        idempotentReplay: submission.idempotentReplay ?? false,
        errors: submission.errors,
        durationMs: submission.durationMs,
        label: SIMULATION_LABEL,
      }, { status: submission.state === "FAILED" || submission.state === "REJECTED" ? 422 : 202 });
    }

    return fail("UNKNOWN_ACTION", `unsupported action: ${action}`, 400);
  } catch (e) {
    await audit("SYSTEM", "SIMULATION_API_ERROR", "SimulationJob", String(body?.job?.job_id ?? "unknown"),
      "simulation API error", { action, error: String((e as Error)?.message ?? e).slice(0, 300) });
    return handleError(e);
  }
}
