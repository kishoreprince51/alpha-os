/**
 * MODEL LIFECYCLE — champion/challenger registry integration.
 *
 * Two separate processes, exactly as the specification requires:
 *   IMMEDIATE LEARNING  (pipeline.ts)  — every trade updates memory/statistics;
 *   CONTROLLED TRAINING (here)         — training runs only when pre-declared
 *                                        thresholds are met, on a leak-checked
 *                                        chronological dataset.
 *
 * A challenger NEVER becomes champion automatically. Training registers an
 * EXPERIMENTAL/VALIDATED version with its evaluation + gate result; promotion
 * requires the owner, an eligible gate and an explicit confirmation token.
 * Rollback restores the most recent previous champion and is audited. No
 * function here can change RiskConfig, a stop, a position size or live-trading
 * configuration — that surface does not exist in this module.
 */
import "server-only";
import { db } from "@/lib/db";
import { runEngine } from "@/lib/engine";
import { audit } from "@/lib/audit";
import { datasetForTraining, LEARNING_PY } from "./dataset";

export const MODEL_IDS = ["OUTCOME", "REGIME", "SETUP_QUALITY", "STOP_LOSS", "EXIT", "SIZING"] as const;
export type ModelId = (typeof MODEL_IDS)[number];

export const TRAINING_THRESHOLDS = {
  minNewObservations: Number(process.env.LEARNING_MIN_NEW_OBS ?? 25),
  minElapsedHours: Number(process.env.LEARNING_RETRAIN_HOURS ?? 24 * 7),
  minRows: LEARNING_PY.minRows,
};

function jp<T>(s: string | null | undefined, fb: T): T {
  try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; }
}

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Reduce a model's full result to the metrics the promotion gate compares. */
export function primaryMetrics(modelId: string, result: any): Record<string, any> {
  const base = { model_id: modelId, status: result?.status ?? "OK" };
  if (modelId === "OUTCOME") {
    const c = result?.net_positive ?? {};
    return { ...base,
      out_of_sample: c.out_of_sample ?? false,
      auc: num(c.auc), brier: num(c.brier), accuracy: num(c.accuracy),
      calibration_error: num(c.calibration_error), auc_std: num(c.auc_std),
      n_out_of_sample: num(c.n_out_of_sample) ?? 0,
      expected_shortfall_r: num(result?.expected_shortfall_r),
      expectancy_r: num(result?.realized_expectancy_r),
      method: c.method ?? null,
    };
  }
  if (modelId === "REGIME" || modelId === "SETUP_QUALITY" || modelId === "STOP_LOSS") {
    const c = result?.classifier ?? result ?? {};
    return { ...base,
      out_of_sample: c.out_of_sample ?? false,
      auc: num(c.auc), brier: num(c.brier), accuracy: num(c.accuracy),
      calibration_error: num(c.calibration_error), auc_std: num(c.auc_std),
      n_out_of_sample: num(c.n_out_of_sample) ?? 0,
      method: c.method ?? null,
    };
  }
  // EXIT / SIZING are descriptive research models — no out-of-sample claim.
  return { ...base, out_of_sample: false, n_out_of_sample: num(result?.n) ?? 0,
           descriptive_only: true };
}

async function nextVersion(modelId: string): Promise<string> {
  const count = await db.learningModel.count({ where: { modelId } });
  let patch = count + 1;
  for (let i = 0; i < 50; i++) {
    const v = `1.0.${patch + i}`;
    if (!(await db.learningModel.findUnique({ where: { modelId_version: { modelId, version: v } } }))) return v;
  }
  return `1.0.${Date.now()}`;
}

export type TrainResult = {
  status: "OK" | "INSUFFICIENT_DATA" | "FAILED";
  detail?: string;
  dataset?: { fingerprint: string; rows: number; train: number; validation: number; test: number; warnings: string[] };
  created?: Array<{ modelId: string; version: string; state: string; gate: string | null; metrics: Record<string, any> }>;
  skipped?: Array<{ modelId: string; reason: string }>;
  championUntouched: true;
};

/** Run one controlled training cycle. Never promotes. */
export async function runTraining(opts: { trigger?: string; actor?: string; config?: Record<string, any> } = {}): Promise<TrainResult> {
  const actor = opts.actor ?? "AGENT:ML_RESEARCHER";
  let dataset: any;
  try {
    dataset = await datasetForTraining(opts.config);
  } catch (e) {
    return { status: "FAILED", detail: `dataset build failed: ${String((e as Error)?.message ?? e).slice(0, 240)}`, championUntouched: true };
  }
  if (dataset.insufficient_data || !dataset.rows) {
    return {
      status: "INSUFFICIENT_DATA",
      detail: `dataset has ${dataset.rows ?? 0} usable rows; minimum is ${LEARNING_PY.minRows}. No model was trained and no champion changed.`,
      dataset: { fingerprint: dataset.fingerprint ?? "", rows: dataset.rows ?? 0,
                 train: dataset.train_rows ?? 0, validation: dataset.validation_rows ?? 0,
                 test: dataset.test_rows ?? 0, warnings: dataset.warnings ?? [] },
      championUntouched: true,
    };
  }

  // Persist the dataset BEFORE any model references it (lineage is mandatory).
  const version = `ds-${String(dataset.fingerprint).slice(0, 12)}`;
  await db.learningDataset.upsert({
    where: { fingerprint: dataset.fingerprint },
    create: {
      fingerprint: dataset.fingerprint, version,
      featureVersion: dataset.feature_version ?? "v1", rows: dataset.rows,
      windowStart: dataset.window_start ? new Date(dataset.window_start) : null,
      windowEnd: dataset.window_end ? new Date(dataset.window_end) : null,
      labelsJson: JSON.stringify(dataset.labels ?? []),
      featureNamesJson: JSON.stringify(dataset.feature_names ?? []),
      leakageChecksJson: JSON.stringify(dataset.leakage_checks ?? {}),
      trainRows: dataset.train_rows ?? 0, validationRows: dataset.validation_rows ?? 0,
      testRows: dataset.test_rows ?? 0,
    },
    update: {},
  }).catch(() => {});

  let trained: any;
  try {
    trained = await runEngine<any>("learning.train", { dataset, config: {
      min_rows: LEARNING_PY.minRows, seed: LEARNING_PY.seed, folds: LEARNING_PY.folds,
      purge_days: LEARNING_PY.purgeDays, ...(opts.config ?? {}),
    } }, 300_000);
  } catch (e) {
    await audit(actor, "LEARNING_TRAINING_FAILED", "LearningDataset", dataset.fingerprint,
      `training failed: ${String((e as Error)?.message ?? e).slice(0, 200)}`, {});
    return { status: "FAILED", detail: String((e as Error)?.message ?? e).slice(0, 300), championUntouched: true };
  }

  const created: TrainResult["created"] = [];
  const skipped: TrainResult["skipped"] = [];

  for (const modelId of MODEL_IDS) {
    const result = trained?.models?.[modelId];
    if (!result || result.status === "INSUFFICIENT_DATA") {
      skipped.push({ modelId, reason: result?.detail ?? "insufficient labelled rows" });
      continue;
    }
    const metrics = primaryMetrics(modelId, result);
    const champion = await db.learningModel.findFirst({ where: { modelId, isChampion: true }, orderBy: { trainedAt: "desc" } });
    let gate: any = null;
    if (metrics.out_of_sample) {
      gate = await runEngine<any>("learning.challenger", {
        challenger: { metrics },
        champion: champion ? { metrics: jp(champion.metricsJson, {}), evaluation: jp(champion.evaluationJson, {}) } : null,
        criteria: { primary_metric: "auc", margin: 0.02, min_samples: 30 },
      }, 60_000).catch((e) => ({ decision: "GATE_ERROR", reasons: [String(e?.message ?? e).slice(0, 200)] }));
    }
    const state = metrics.out_of_sample ? "VALIDATED" : "EXPERIMENTAL";
    const version = await nextVersion(modelId);
    const row = await db.learningModel.create({
      data: {
        modelId, version, state, isChampion: false,
        datasetFingerprint: dataset.fingerprint, featureVersion: dataset.feature_version ?? "v1",
        trainingConfigJson: JSON.stringify({ ...LEARNING_PY, ...(opts.config ?? {}), trigger: opts.trigger ?? "MANUAL" }),
        metricsJson: JSON.stringify(metrics),
        evaluationJson: JSON.stringify({ out_of_sample: metrics.out_of_sample, full_result: result, gate,
                                         dataset: { fingerprint: dataset.fingerprint, rows: dataset.rows,
                                                    train: dataset.train_rows, validation: dataset.validation_rows,
                                                    test: dataset.test_rows,
                                                    leakage_checks: dataset.leakage_checks },
                                         registered_by: actor }),
        trainedAt: new Date(),
        notes: `trained on ${dataset.rows} leak-checked rows (${dataset.train_rows}/${dataset.validation_rows}/${dataset.test_rows})`,
      },
    });
    await db.learningModelEvent.create({
      data: { modelId, version, event: "REGISTERED", actor,
              detail: `${modelId} ${version} registered as ${state}; gate ${gate?.decision ?? "not run"}`,
              payloadJson: JSON.stringify({ metrics, gate: gate?.decision ?? null }) },
    });
    if (metrics.out_of_sample) {
      await db.learningModelEvent.create({
        data: { modelId, version, event: "VALIDATED", actor,
                detail: `out-of-sample evidence recorded (${metrics.n_out_of_sample} rows); validation is NOT promotion` },
      });
    }
    created.push({ modelId, version, state, gate: gate?.decision ?? null, metrics });
  }

  await audit(actor, "LEARNING_TRAINING_RUN", "LearningDataset", dataset.fingerprint,
    `trained ${created.length} model(s), skipped ${skipped.length}; champions unchanged`,
    { trigger: opts.trigger ?? "MANUAL", created: created.map((c) => `${c.modelId}@${c.version}:${c.state}:${c.gate}`) });

  return {
    status: "OK",
    dataset: { fingerprint: dataset.fingerprint, rows: dataset.rows, train: dataset.train_rows,
               validation: dataset.validation_rows, test: dataset.test_rows, warnings: dataset.warnings ?? [] },
    created, skipped, championUntouched: true,
  };
}

/** Is a controlled training run due? Thresholds are explicit, not magic numbers. */
export async function trainingStatus() {
  const latestChampion = await db.learningModel.findFirst({ where: { isChampion: true }, orderBy: { trainedAt: "desc" } });
  const totalExperiences = await db.tradeExperience.count();
  const since = latestChampion?.trainedAt ?? new Date(0);
  const newObservations = await db.tradeExperience.count({ where: { exitAt: { gt: since } } });
  const reasons: string[] = [];
  if (!latestChampion && totalExperiences >= TRAINING_THRESHOLDS.minRows) reasons.push("NO_CHAMPION_WITH_ENOUGH_DATA");
  if (newObservations >= TRAINING_THRESHOLDS.minNewObservations) reasons.push(`NEW_OBSERVATIONS_${newObservations}`);
  if (latestChampion) {
    const hours = (Date.now() - latestChampion.trainedAt.getTime()) / 3600000;
    if (hours >= TRAINING_THRESHOLDS.minElapsedHours && newObservations > 0) reasons.push(`ELAPSED_${Math.round(hours)}H`);
  }
  if (totalExperiences < TRAINING_THRESHOLDS.minRows) reasons.push(`DATASET_TOO_SMALL_${totalExperiences}`);
  return {
    due: reasons.some((r) => !r.startsWith("DATASET_TOO_SMALL")) && totalExperiences >= TRAINING_THRESHOLDS.minRows,
    reasons, thresholds: TRAINING_THRESHOLDS, totalExperiences, newObservations,
    champion: latestChampion ? { modelId: latestChampion.modelId, version: latestChampion.version, trainedAt: latestChampion.trainedAt } : null,
    automaticPromotion: false,
  };
}

/** Owner-only promotion to PAPER_SHADOW champion. Live trading is untouched. */
export async function promoteModel(modelId: string, version: string, actor: string, confirmToken?: string) {
  if (!["OWNER_WEB", "OWNER_TELEGRAM"].includes(actor)) {
    return { ok: false as const, error: "HUMAN_APPROVAL_REQUIRED", detail: "only the owner may promote a model" };
  }
  if (confirmToken !== "PROMOTE") {
    return { ok: false as const, error: "CONFIRMATION_REQUIRED", detail: "promotion requires the explicit PROMOTE token" };
  }
  const model = await db.learningModel.findUnique({ where: { modelId_version: { modelId, version } } });
  if (!model) return { ok: false as const, error: "MODEL_NOT_FOUND" };
  const evaluation = jp<any>(model.evaluationJson, {});
  if (!evaluation.out_of_sample) {
    return { ok: false as const, error: "NOT_VALIDATED", detail: "model has no out-of-sample evidence" };
  }
  const gateDecision = evaluation.gate?.decision;
  if (gateDecision && !["ELIGIBLE_FOR_REVIEW"].includes(gateDecision)) {
    return { ok: false as const, error: "GATE_REJECTED", detail: `promotion gate: ${gateDecision}`,
             reasons: evaluation.gate?.reasons ?? [] };
  }
  if (!gateDecision) {
    return { ok: false as const, error: "NO_GATE_EVIDENCE", detail: "champion/challenger gate was never evaluated" };
  }

  await db.$transaction(async (tx) => {
    await tx.learningModel.updateMany({ where: { modelId, isChampion: true }, data: { isChampion: false } });
    await tx.learningModel.update({
      where: { id: model.id },
      data: { isChampion: true, state: "PAPER_SHADOW", promotedAt: new Date() },
    });
  });
  await db.learningModelEvent.create({
    data: { modelId, version, event: "PROMOTED", actor,
            detail: `promoted to PAPER_SHADOW champion by owner; live trading remains disabled`,
            payloadJson: JSON.stringify({ gate: evaluation.gate }) },
  });
  await audit(actor, "LEARNING_MODEL_PROMOTED", "LearningModel", model.id,
    `${modelId}@${version} is now PAPER_SHADOW champion`, { gate: gateDecision });
  return { ok: true as const, modelId, version, state: "PAPER_SHADOW",
           note: "champion is a research/paper reference only — no live trading and no risk-policy change" };
}

/** Owner-only rollback to the previous champion. */
export async function rollbackModel(modelId: string, actor: string, confirmToken?: string) {
  if (!["OWNER_WEB", "OWNER_TELEGRAM"].includes(actor)) {
    return { ok: false as const, error: "HUMAN_APPROVAL_REQUIRED" };
  }
  if (confirmToken !== "ROLLBACK") {
    return { ok: false as const, error: "CONFIRMATION_REQUIRED", detail: "rollback requires the explicit ROLLBACK token" };
  }
  const versions = await db.learningModel.findMany({
    where: { modelId }, orderBy: { trainedAt: "desc" },
  });
  const mapped = versions.map((v) => ({
    version: v.version, is_champion: v.isChampion, current: v.isChampion,
    discovered: v.promotedAt?.toISOString() ?? v.trainedAt.toISOString(),
  }));
  // The engine picks the newest previously-promoted version, excluding current.
  const prior = versions.filter((v) => !v.isChampion && v.promotedAt != null)
    .sort((a, b) => b.promotedAt!.getTime() - a.promotedAt!.getTime())[0];
  const engineRes = prior
    ? { ok: true, version: prior.version, state: prior.state }
    : await runEngine<any>("learning.rollback_target", { versions: mapped }, 30_000).catch(() => ({ ok: false, error: "ENGINE_UNAVAILABLE" }));
  if (!engineRes?.ok) {
    return { ok: false as const, error: engineRes?.error ?? "NO_PRIOR_CHAMPION",
             detail: engineRes?.detail ?? "no earlier promoted version exists to roll back to" };
  }
  const target = versions.find((v) => v.version === engineRes.version);
  if (!target) return { ok: false as const, error: "VERSION_NOT_FOUND" };

  await db.$transaction(async (tx) => {
    await tx.learningModel.updateMany({ where: { modelId }, data: { isChampion: false } });
    await tx.learningModel.update({
      where: { id: target.id },
      data: { isChampion: true, state: "PAPER_SHADOW", promotedAt: new Date() },
    });
  });
  await db.learningModelEvent.create({
    data: { modelId, version: target.version, event: "ROLLED_BACK", actor,
            detail: `rollback to previous champion ${target.version}`, payloadJson: JSON.stringify({ from: mapped.find((m) => m.is_champion)?.version ?? null }) },
  });
  await audit(actor, "LEARNING_MODEL_ROLLED_BACK", "LearningModel", target.id,
    `${modelId} rolled back to ${target.version}`, {});
  return { ok: true as const, modelId, version: target.version, state: "PAPER_SHADOW" };
}

/** Feature-drift check against an earlier dataset window. Read-only. */
export async function driftCheck(modelId: string) {
  const champion = await db.learningModel.findFirst({ where: { modelId, isChampion: true }, orderBy: { trainedAt: "desc" } });
  if (!champion) return { ok: false as const, error: "NO_CHAMPION" };
  const dataset = await datasetForTraining();
  const rows = dataset.rows_data ?? [];
  if (rows.length < 20) return { ok: false as const, error: "INSUFFICIENT_DATA", detail: `${rows.length} rows` };
  const cut = Math.floor(rows.length * 0.7);
  const pick = (r: any, k: string) => rows.map((x: any) => x[k]).filter((v: any) => typeof v === "number");
  const ref = { metrics: jp<any>(champion.metricsJson, {}),
                features: { atr_pct: pick(null, "atr_pct").slice(0, cut), adx: pick(null, "adx").slice(0, cut),
                            spread_bps: pick(null, "spread_bps").slice(0, cut) } };
  const recent = { metrics: {}, features: { atr_pct: pick(null, "atr_pct").slice(cut), adx: pick(null, "adx").slice(cut),
                                             spread_bps: pick(null, "spread_bps").slice(cut) } };
  const res = await runEngine<any>("learning.drift", {
    reference: ref, recent, config: { primary_metric: "auc", metric_tolerance: 0.05 },
  }, 60_000).catch((e) => ({ status: "UNAVAILABLE", error: String(e?.message ?? e).slice(0, 200) }));
  if (res.status === "DRIFT" || res.status === "WATCH") {
    await db.learningModelEvent.create({
      data: { modelId, version: champion.version, event: res.status === "DRIFT" ? "DRIFT_DETECTED" : "DRIFT_WATCH",
              actor: "AGENT:MODEL_DRIFT_ANALYST", detail: `drift check: ${res.status} (${(res.reasons ?? []).join("; ").slice(0, 300)})`,
              payloadJson: JSON.stringify(res) },
    }).catch(() => {});
  }
  return { ok: true as const, status: res.status, result: res, champion: { modelId, version: champion.version },
           action: res.action ?? "champion stays in place until a validated challenger passes the gate" };
}

export async function listModels() {
  const models = await db.learningModel.findMany({ orderBy: [{ modelId: "asc" }, { trainedAt: "desc" }], take: 200 });
  const events = await db.learningModelEvent.findMany({ orderBy: { ts: "desc" }, take: 100 });
  return {
    models: models.map((m) => ({
      id: m.id, modelId: m.modelId, version: m.version, state: m.state, isChampion: m.isChampion,
      datasetFingerprint: m.datasetFingerprint, featureVersion: m.featureVersion,
      metrics: jp(m.metricsJson, {}), gate: jp<any>(m.evaluationJson, {}).gate ?? null,
      trainedAt: m.trainedAt, promotedAt: m.promotedAt, notes: m.notes,
    })),
    events,
    champion: Object.fromEntries(MODEL_IDS.map((id) => {
      const c = models.find((m) => m.modelId === id && m.isChampion);
      return [id, c ? { version: c.version, state: c.state, trainedAt: c.trainedAt } : null];
    })),
    automaticPromotion: false,
  };
}
