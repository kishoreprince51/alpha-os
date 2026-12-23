/** Strategy-validation pipeline integration for NautilusTrader simulations.
 *  Attaches evidence to the EXISTING pipeline state model (PipelineRun,
 *  PipelineStage, EvidenceRecord). It never promotes a strategy and never
 *  writes to capital, OMS, risk or broker records. SIMULATION_ONLY. */
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import type { SimulationJob, SimulationValidationResult } from "./types";

export interface SimulationEvidenceInput {
  runId?: string | null;
  job: SimulationJob;
  result: Record<string, any> | null;
  validation: SimulationValidationResult;
  state: string;
}

export interface SimulationStageDecision {
  /** Maps onto the existing RESEARCH → VALIDATE stage vocabulary. */
  mappedStage: "VALIDATE";
  status: "COMPLETED" | "FAILED";
  passed: boolean;
  /** Always false: progression is controlled by the existing pipeline and owner. */
  autoPromote: false;
  progression: "AWAITING_EXISTING_PIPELINE_REVIEW";
  reasons: string[];
}

/** Pure decision: a positive return never advances the strategy on its own. */
export function evaluateSimulationStage(
  validation: SimulationValidationResult,
  result: Record<string, any> | null,
): SimulationStageDecision {
  const reasons: string[] = [];
  const passed = validation.valid && validation.state === "COMPLETED" && result?.status === "COMPLETED";
  if (!passed) reasons.push(...(validation.errors.length ? validation.errors : ["result not valid"]));
  if (passed) reasons.push("simulation result independently validated by Alpha OS");
  if (passed) reasons.push("progression requires existing pipeline review; positive returns never auto-promote");
  return {
    mappedStage: "VALIDATE",
    status: passed ? "COMPLETED" : "FAILED",
    passed,
    autoPromote: false,
    progression: "AWAITING_EXISTING_PIPELINE_REVIEW",
    reasons,
  };
}

/** Attach simulation evidence to the existing pipeline/evidence tables. */
export async function attachSimulationEvidence(input: SimulationEvidenceInput) {
  const { job, result, validation, state } = input;
  const decision = evaluateSimulationStage(validation, result);
  const detail = {
    environment: "SIMULATION_ONLY",
    engine: job.engine,
    engine_version: job.engine_version,
    job_id: job.job_id,
    run_id: result?.run_id ?? null,
    strategy_id: job.strategy_id,
    strategy_version: job.strategy_version,
    dataset_id: job.dataset.dataset_id,
    dataset_classification: job.dataset.classification,
    config_hash: job.config_hash,
    state,
    result_validation: { valid: validation.valid, errors: validation.errors, warnings: validation.warnings },
    stage_decision: decision,
    metrics: result
      ? {
          initial_capital: result.initial_capital,
          final_equity: result.final_equity,
          net_pnl: result.net_pnl,
          max_drawdown: result.max_drawdown,
          trade_count: result.trade_count,
          order_count: result.order_count,
        }
      : null,
    label: "SIMULATION — NOT LIVE TRADING",
    persisted_at: new Date().toISOString(),
  };

  let evidenceId: string | null = null;
  let stageId: string | null = null;
  try {
    const ev = await db.evidenceRecord.create({
      data: {
        claim: `NautilusTrader simulation ${job.job_id}: ${state} (strategy ${job.strategy_id} v${job.strategy_version})`,
        source: `NAUTILUS:${job.engine_version}`,
        sourceType: "SIMULATION",
        state: decision.passed ? "VERIFIED" : "REJECTED",
        detailJson: JSON.stringify(detail).slice(0, 8000),
      },
    });
    evidenceId = ev.id;

    const runId = input.runId || null;
    if (runId) {
      const run = await db.pipelineRun.findUnique({ where: { id: runId } });
      if (run) {
        // extend the existing pipeline state model with a stage row, mapped to VALIDATE
        const stage = await db.pipelineStage.create({
          data: {
            runId,
            name: "VALIDATE_SIMULATION",
            status: decision.status,
            startedAt: new Date(),
            finishedAt: new Date(),
            detailJson: JSON.stringify({ mapped_stage: "VALIDATE", ...detail }).slice(0, 8000),
            error: decision.passed ? null : decision.reasons.join("; ").slice(0, 500),
          },
        });
        stageId = stage.id;
      }
    }
  } catch (e) {
    // evidence persistence failure is reported, never allowed to mutate trading records
    await audit("SYSTEM", "SIMULATION_EVIDENCE_PERSIST_FAILED", "EvidenceRecord", job.job_id, "simulation evidence could not be persisted", {
      job_id: job.job_id,
      error: String((e as Error)?.message ?? e).slice(0, 300),
    });
  }

  await audit("SYSTEM", "SIMULATION_EVIDENCE_ATTACHED", "EvidenceRecord", evidenceId ?? job.job_id, `simulation ${job.job_id} evidence attached (state ${state})`, {
    job_id: job.job_id,
    evidence_id: evidenceId,
    stage_id: stageId,
    passed: decision.passed,
    auto_promote: false,
    environment: "SIMULATION_ONLY",
  });

  return { evidenceId, stageId, decision };
}
