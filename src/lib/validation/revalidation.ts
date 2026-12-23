/** Revalidation trigger detection (Phase 3 §10).
 *  A material change invalidates affected previous approvals. Old records stay
 *  immutable: callers mark their EvidenceRecords STALE instead of editing them. */
import type { RevalidationTrigger } from "./types";

export type MaterialSnapshot = {
  strategy_id: string | null;
  strategy_version: string | null;
  engine_strategy: string | null;
  params: Record<string, any>;
  indicators: string[];
  dataset_fingerprint: string | null;
  dataset_provider: string | null;
  instrument: string | null;
  exchange: string | null;
  execution_model: Record<string, any>;
  ml_model_version: string | null;
};

function stable(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  return `{${Object.keys(v as Record<string, unknown>).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
}

export function snapshotFromRecord(record: any): MaterialSnapshot {
  const snap = record?.fingerprints?.snapshot ?? {};
  const strategy = record?.strategy ?? {};
  return {
    strategy_id: snap.strategy_id ?? strategy.strategy_id ?? null,
    strategy_version: snap.strategy_version ?? strategy.version ?? null,
    engine_strategy: snap.engine_strategy ?? strategy.engine_strategy ?? null,
    params: snap.params ?? strategy.params ?? {},
    indicators: Array.isArray(snap.indicators) ? snap.indicators : [],
    dataset_fingerprint: snap.dataset_fingerprint ?? record?.fingerprints?.dataset_fingerprint ?? null,
    dataset_provider: snap.dataset_provider ?? record?.dataset?.provider ?? null,
    instrument: snap.instrument ?? record?.dataset?.instrument ?? null,
    exchange: snap.exchange ?? record?.dataset?.exchange ?? null,
    execution_model: snap.execution_model ?? {},
    ml_model_version: snap.ml_model_version ?? null,
  };
}

export type RevalidationCheck = {
  required: boolean;
  triggers: RevalidationTrigger[];
  notes: string[];
};

/** Compare the previous approved/saved snapshot with a new one.
 *  opts.performanceDeteriorated / opts.dataQualityProblem are explicit signals
 *  raised by monitoring or the owner (not inferred from returns alone). */
export function detectRevalidationTriggers(
  previous: MaterialSnapshot | null,
  next: MaterialSnapshot,
  opts: { performanceDeteriorated?: boolean; dataQualityProblem?: boolean; executionPolicyChanged?: boolean } = {},
): RevalidationCheck {
  const triggers: RevalidationTrigger[] = [];
  const notes: string[] = [];
  if (previous) {
    if (previous.strategy_id !== next.strategy_id) {
      triggers.push("strategy_logic_changed");
      notes.push(`strategy identity changed: ${previous.strategy_id} → ${next.strategy_id}`);
    } else {
      if (previous.engine_strategy !== next.engine_strategy) {
        triggers.push("strategy_logic_changed");
        notes.push(`engine strategy changed: ${previous.engine_strategy} → ${next.engine_strategy}`);
      }
      if (stable(previous.params) !== stable(next.params)) {
        triggers.push("parameter_changed");
        notes.push("strategy parameters changed");
      }
      if (stable([...previous.indicators].sort()) !== stable([...next.indicators].sort())) {
        triggers.push("indicator_changed");
        notes.push(`indicators changed: ${previous.indicators.join(",")} → ${next.indicators.join(",")}`);
      }
    }
    if (previous.dataset_fingerprint !== next.dataset_fingerprint) {
      triggers.push("dataset_changed");
      notes.push("dataset fingerprint changed (bars or dataset metadata changed)");
    }
    if (previous.dataset_provider !== next.dataset_provider) {
      triggers.push("data_provider_changed");
      notes.push(`data provider changed: ${previous.dataset_provider} → ${next.dataset_provider}`);
    }
    if (previous.instrument !== next.instrument || previous.exchange !== next.exchange) {
      triggers.push("instrument_changed");
      notes.push(`instrument/exchange changed: ${previous.instrument}@${previous.exchange} → ${next.instrument}@${next.exchange}`);
    }
    if (stable(previous.execution_model) !== stable(next.execution_model)) {
      triggers.push("execution_model_changed");
      notes.push("execution model assumptions changed");
    }
    if ((previous.ml_model_version ?? null) !== (next.ml_model_version ?? null)) {
      triggers.push("ml_model_changed");
      notes.push(`ML model version changed: ${previous.ml_model_version ?? "none"} → ${next.ml_model_version ?? "none"}`);
    }
  }
  if (opts.performanceDeteriorated) {
    triggers.push("performance_deterioration");
    notes.push("material performance deterioration reported");
  }
  if (opts.dataQualityProblem) {
    triggers.push("data_quality_problem");
    notes.push("newly discovered data-quality problem reported");
  }
  if (opts.executionPolicyChanged && !triggers.includes("execution_model_changed")) {
    triggers.push("execution_model_changed");
    notes.push("execution policy changed");
  }
  return { required: triggers.length > 0, triggers: [...new Set(triggers)], notes };
}
