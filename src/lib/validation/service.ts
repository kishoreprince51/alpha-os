/** Persistence + revalidation service for the Strategy Validation Pipeline.
 *  Reuses the EXISTING Prisma models (PipelineRun, PipelineStage, EvidenceRecord,
 *  ResearchExperiment, AuditLog). Never writes to StrategyRegistry, capital,
 *  OMS, risk or broker records. Old records are never mutated except that
 *  affected EvidenceRecords are marked STALE after a material change. */
import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import {
  detectRevalidationTriggers,
  snapshotFromRecord,
  type RevalidationCheck,
} from "./revalidation";
import type { RevalidationInfo, StageStatus, StoredValidationRun, ValidationRecord } from "./types";
import { STAGE_DEFINITIONS, VALIDATION_LABEL } from "./types";

export function mapStageStatusToPipeline(status: StageStatus): string {
  switch (status) {
    case "PASSED": return "COMPLETED";
    case "FAILED": return "FAILED";
    case "BLOCKED": return "SKIPPED";
    case "REQUIRES_REVIEW": return "PENDING";
    case "RUNNING": return "RUNNING";
    default: return "PENDING";
  }
}

function evidenceStateForStage(status: StageStatus): string {
  if (status === "PASSED") return "VERIFIED";
  if (status === "FAILED") return "REJECTED";
  return "UNVERIFIED";
}

function evidenceStateForDecision(decision: string): string {
  if (decision === "REJECTED" || decision === "REQUIRES_REMEDIATION" || decision === "PAPER_TRADING_FAILED") return "REJECTED";
  if (decision === "PAPER_TRADING_ELIGIBLE" || decision === "QUALIFIED_FOR_SEPARATE_OWNER_REVIEW") return "VERIFIED";
  return "UNVERIFIED";
}

function parseJson(text: string | null | undefined): any {
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

export function parseValidationRecord(detailJson: string | null | undefined): ValidationRecord | null {
  const d = parseJson(detailJson);
  const rec = d?.record ?? d;
  if (rec && rec.phase === "PHASE_3" && Array.isArray(rec.stages) && rec.stages.length === 13) return rec as ValidationRecord;
  return null;
}

/** Pure helper: detect revalidation triggers against the latest prior record. */
export function revalidationCheckFor(previousRecord: ValidationRecord | null, nextRecord: ValidationRecord, opts: { performanceDeteriorated?: boolean; dataQualityProblem?: boolean; executionPolicyChanged?: boolean } = {}): RevalidationCheck {
  const prevSnap = previousRecord ? snapshotFromRecord(previousRecord) : null;
  const nextSnap = snapshotFromRecord(nextRecord);
  return detectRevalidationTriggers(prevSnap, nextSnap, opts);
}

export type PersistOptions = {
  trigger?: string;
  performanceDeteriorated?: boolean;
  dataQualityProblem?: boolean;
  executionPolicyChanged?: boolean;
};

export type PersistResult = {
  runId: string;
  evidenceIds: string[];
  experimentId: string | null;
  revalidation: RevalidationInfo;
  staleEvidenceCount: number;
  previousRunId: string | null;
};

/** Persist a validation run, invalidating affected prior evidence on material
 *  change (old PipelineRun/PipelineStage rows remain untouched). */
export async function persistValidationRun(record: ValidationRecord, opts: PersistOptions = {}): Promise<PersistResult> {
  const previous = await db.pipelineRun.findFirst({
    where: { kind: "STRATEGY_VALIDATION" },
    orderBy: { createdAt: "desc" },
  });
  const previousRecord = previous ? parseValidationRecord(previous.detailJson) : null;
  const check = revalidationCheckFor(previousRecord, record, opts);
  const invalidatedIds: string[] = [];
  let staleEvidenceCount = 0;

  if (previous && previousRecord && check.required) {
    invalidatedIds.push(previous.id);
    // mark affected prior evidence STALE — never delete or alter old stage records
    const candidates = await db.evidenceRecord.findMany({
      where: { state: { in: ["VERIFIED", "UNVERIFIED"] } },
      select: { id: true, detailJson: true, claim: true },
    });
    const affected = candidates.filter((e) => {
      const d = parseJson(e.detailJson);
      return d?.kind === "STRATEGY_VALIDATION" && d?.run_id === previousRecord.run_id;
    });
    if (affected.length > 0) {
      const res = await db.evidenceRecord.updateMany({
        where: { id: { in: affected.map((e) => e.id) } },
        data: { state: "STALE" },
      });
      staleEvidenceCount = res.count;
    }
    await audit("SYSTEM", "VALIDATION_EVIDENCE_STALE", "PipelineRun", previous.id,
      `previous validation evidence marked STALE (${check.triggers.join(", ")})`, {
        invalidated_run_id: previous.id,
        invalidated_validation_run_id: previousRecord.run_id,
        triggers: check.triggers,
        notes: check.notes,
        stale_evidence_count: staleEvidenceCount,
      });
  }

  const revalidation: RevalidationInfo = {
    required: check.required,
    triggers: check.triggers,
    invalidated_previous_run_ids: invalidatedIds,
    notes: check.notes,
  };

  const detail = {
    kind: "STRATEGY_VALIDATION",
    label: VALIDATION_LABEL,
    live_trading_authorized: false,
    automatic_promotion: false,
    revalidation,
    record,
  };
  const run = await db.pipelineRun.create({
    data: {
      kind: "STRATEGY_VALIDATION",
      status: "COMPLETED",
      trigger: opts.trigger ?? "OWNER",
      inputJson: JSON.stringify({
        strategy_id: record.strategy.strategy_id,
        strategy_version: record.strategy.version,
        engine_strategy: record.strategy.engine_strategy,
        dataset_fingerprint: record.fingerprints.dataset_fingerprint,
        dataset_classification: record.dataset.classification,
        config_hash: record.fingerprints.config_hash,
        engine_version: record.engine_version,
      }),
      detailJson: JSON.stringify(detail).slice(0, 400_000),
    },
  });

  for (const def of STAGE_DEFINITIONS) {
    const st = record.stages.find((s) => s.id === def.id);
    if (!st) continue;
    await db.pipelineStage.create({
      data: {
        runId: run.id,
        name: def.key,
        status: mapStageStatusToPipeline(st.status),
        startedAt: st.started_at ? new Date(st.started_at) : null,
        finishedAt: st.finished_at ? new Date(st.finished_at) : null,
        error: st.status === "PASSED" ? null : (st.reasons.join("; ") || st.status).slice(0, 500),
        detailJson: JSON.stringify({
          validation_status: st.status,
          passed: st.passed,
          key: st.key,
          name: st.name,
          mandatory: st.mandatory,
          criteria: st.criteria,
          reasons: st.reasons,
          warnings: st.warnings,
          evidence_label: st.evidence_label,
          metrics: st.metrics,
        }).slice(0, 20_000),
      },
    });
  }

  const evidenceIds: string[] = [];
  for (const st of record.stages) {
    const ev = await db.evidenceRecord.create({
      data: {
        claim: `Strategy validation stage ${st.id} (${st.key}): ${st.status} — ${record.strategy.strategy_id} v${record.strategy.version}`,
        source: `VALIDATION:${record.engine_version}`,
        sourceType: "VALIDATION",
        state: evidenceStateForStage(st.status),
        detailJson: JSON.stringify({
          kind: "STRATEGY_VALIDATION_STAGE",
          run_id: record.run_id,
          pipeline_run_id: run.id,
          stage_id: st.id,
          stage_key: st.key,
          stage_status: st.status,
          criteria: st.criteria,
          reasons: st.reasons,
          warnings: st.warnings,
          dataset_classification: record.dataset.classification,
          dataset_fingerprint: record.fingerprints.dataset_fingerprint,
          strategy_id: record.strategy.strategy_id,
          strategy_version: record.strategy.version,
          evidence_label: st.evidence_label,
          live_trading_authorized: false,
          persisted_at: new Date().toISOString(),
        }).slice(0, 12_000),
      },
    });
    evidenceIds.push(ev.id);
  }
  const overall = await db.evidenceRecord.create({
    data: {
      claim: `Strategy validation decision ${record.decision} — ${record.strategy.strategy_id} v${record.strategy.version} (paper_trading_eligible=${record.paper_trading_eligible}; NOT live authorisation)`,
      source: `VALIDATION:${record.engine_version}`,
      sourceType: "VALIDATION",
      state: evidenceStateForDecision(record.decision),
      detailJson: JSON.stringify({
        kind: "STRATEGY_VALIDATION",
        run_id: record.run_id,
        pipeline_run_id: run.id,
        decision: record.decision,
        decision_reasons: record.decision_reasons,
        stage_summary: record.stage_summary,
        paper_trading_eligible: record.paper_trading_eligible,
        qualified_for_separate_owner_review: record.qualified_for_separate_owner_review,
        live_trading_authorized: false,
        owner_authority_required: true,
        automatic_promotion: false,
        dataset_classification: record.dataset.classification,
        dataset_fingerprint: record.fingerprints.dataset_fingerprint,
        config_hash: record.fingerprints.config_hash,
        revalidation,
        label: VALIDATION_LABEL,
        persisted_at: new Date().toISOString(),
      }).slice(0, 16_000),
    },
  });
  evidenceIds.push(overall.id);

  let experimentId: string | null = null;
  try {
    const exp = await db.researchExperiment.create({
      data: {
        title: `Strategy validation v${record.engine_version}: ${record.strategy.strategy_id} v${record.strategy.version} → ${record.decision}`,
        hypothesis: `Pre-registered validation of ${record.strategy.engine_strategy} under config hash ${record.fingerprints.config_hash}`,
        strategyName: `${record.strategy.strategy_id} v${record.strategy.version}`,
        methodology: "13-stage deterministic Strategy Validation Pipeline (engine/alpha/strategy_validation)",
        dataSource: `${record.dataset.provider} · ${record.dataset.instrument}@${record.dataset.exchange} · ${record.dataset.classification}`,
        resultSummary: `${record.decision}: ${record.decision_reasons.join("; ")}`.slice(0, 1000),
        metricsJson: JSON.stringify({
          run_id: record.run_id,
          pipeline_run_id: run.id,
          decision: record.decision,
          stage_summary: record.stage_summary,
          stages_passed: record.stages_passed,
          stages_failed: record.stages_failed,
          stages_blocked: record.stages_blocked,
          dataset_fingerprint: record.fingerprints.dataset_fingerprint,
          strategy_fingerprint: record.fingerprints.strategy_fingerprint,
          config_hash: record.fingerprints.config_hash,
          paper: record.paper,
          paper_trading_eligible: record.paper_trading_eligible,
          qualified_for_separate_owner_review: record.qualified_for_separate_owner_review,
          live_trading_authorized: false,
          revalidation,
        }).slice(0, 20_000),
        status: record.decision === "REJECTED" ? "REJECTED" : "COMPLETED",
        evidenceLabel: String(record.dataset.classification ?? "TEST_ONLY"),
        validatedBy: null,
        validationNotes: "Independent review is a separate stage (13); nothing is auto-promoted. live_trading_authorized=false",
      },
    });
    experimentId = exp.id;
  } catch (e) {
    await audit("SYSTEM", "VALIDATION_EXPERIMENT_PERSIST_FAILED", "ResearchExperiment", run.id,
      "research experiment record could not be saved (evidence still saved)", { error: String((e as Error)?.message ?? e).slice(0, 200) });
  }

  await audit("SYSTEM", "VALIDATION_RUN_COMPLETED", "PipelineRun", run.id,
    `strategy validation ${record.strategy.strategy_id} v${record.strategy.version} → ${record.decision}`, {
      validation_run_id: record.run_id,
      decision: record.decision,
      stages_passed: record.stages_passed,
      stages_failed: record.stages_failed,
      stages_blocked: record.stages_blocked,
      dataset_classification: record.dataset.classification,
      dataset_fingerprint: record.fingerprints.dataset_fingerprint,
      strategy_fingerprint: record.fingerprints.strategy_fingerprint,
      paper_trading_eligible: record.paper_trading_eligible,
      qualified_for_separate_owner_review: record.qualified_for_separate_owner_review,
      live_trading_authorized: false,
      automatic_promotion: false,
      revalidation,
      evidence_ids: evidenceIds.length,
    });

  return { runId: run.id, evidenceIds, experimentId, revalidation, staleEvidenceCount, previousRunId: previous?.id ?? null };
}

export async function listValidationRuns(limit = 30): Promise<StoredValidationRun[]> {
  const runs = await db.pipelineRun.findMany({
    where: { kind: "STRATEGY_VALIDATION" },
    orderBy: { createdAt: "desc" },
    take: Math.max(1, Math.min(100, limit)),
    include: { stages: { orderBy: { createdAt: "asc" } } },
  });
  const out: StoredValidationRun[] = [];
  for (const run of runs) {
    const d = parseJson(run.detailJson);
    const rec = parseValidationRecord(run.detailJson);
    if (!rec) continue;
    out.push({
      id: run.id,
      createdAt: run.createdAt.toISOString(),
      status: run.status,
      trigger: run.trigger,
      strategy_id: rec.strategy.strategy_id ?? null,
      strategy_version: rec.strategy.version ?? null,
      decision: rec.decision,
      stages_passed: rec.stages_passed,
      live_trading_authorized: false,
      revalidation: d?.revalidation ?? { required: false, triggers: [], invalidated_previous_run_ids: [], notes: [] },
      record: rec,
      stages: run.stages.map((s) => {
        const sd = parseJson(s.detailJson);
        return {
          id: s.id,
          name: s.name,
          status: s.status,
          validation_status: sd?.validation_status ?? null,
          error: s.error,
        };
      }),
    });
  }
  return out;
}

export async function getValidationRun(runId: string): Promise<StoredValidationRun | null> {
  if (!runId || typeof runId !== "string") return null;
  const run = await db.pipelineRun.findFirst({
    where: { id: runId, kind: "STRATEGY_VALIDATION" },
    include: { stages: { orderBy: { createdAt: "asc" } } },
  });
  if (!run) return null;
  const rec = parseValidationRecord(run.detailJson);
  if (!rec) return null;
  const d = parseJson(run.detailJson);
  return {
    id: run.id,
    createdAt: run.createdAt.toISOString(),
    status: run.status,
    trigger: run.trigger,
    strategy_id: rec.strategy.strategy_id ?? null,
    strategy_version: rec.strategy.version ?? null,
    decision: rec.decision,
    stages_passed: rec.stages_passed,
    live_trading_authorized: false,
    revalidation: d?.revalidation ?? { required: false, triggers: [], invalidated_previous_run_ids: [], notes: [] },
    record: rec,
    stages: run.stages.map((s) => {
      const sd = parseJson(s.detailJson);
      return {
        id: s.id,
        name: s.name,
        status: s.status,
        validation_status: sd?.validation_status ?? null,
        error: s.error,
      };
    }),
  };
}
