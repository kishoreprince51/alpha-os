/**
 * DATASET INTEGRATION (TS ↔ Python kernel).
 *
 * Every eligible experience contributes to the research dataset exactly once:
 * the dataset fingerprint is derived from the experience rows themselves, and
 * attaching it to TradeExperience.datasetVersion is idempotent. The Python
 * build performs the leakage checks; this module refuses to pretend it built a
 * dataset when the engine call fails.
 */
import "server-only";
import { db } from "@/lib/db";
import { runEngine } from "@/lib/engine";
import { experienceRowsForDataset } from "./memory";

export const LEARNING_PY = {
  minRows: Number(process.env.LEARNING_MIN_ROWS ?? 30),
  folds: Number(process.env.LEARNING_FOLDS ?? 5),
  purgeDays: Number(process.env.LEARNING_PURGE_DAYS ?? 5),
  seed: Number(process.env.LEARNING_SEED ?? 42),
};

export type DatasetResult = {
  fingerprint: string;
  rows: number;
  insufficient_data: boolean;
  train_rows: number;
  validation_rows: number;
  test_rows: number;
  feature_names: string[];
  leakage_checks: Record<string, unknown>;
  warnings: string[];
  window_start: string | null;
  window_end: string | null;
  persisted: boolean;
  datasetVersion: string | null;
};

export async function buildLearningDataset(opts: {
  persist?: boolean; config?: Record<string, unknown>; markExperiences?: boolean;
} = {}): Promise<DatasetResult & { rows_data?: any[] }> {
  const rows = await experienceRowsForDataset(3000);
  const cfg = {
    min_rows: LEARNING_PY.minRows, folds: LEARNING_PY.folds,
    purge_days: LEARNING_PY.purgeDays, seed: LEARNING_PY.seed,
    ...(opts.config ?? {}),
  };
  const built = await runEngine<any>("learning.dataset", { rows, config: cfg }, 120_000);
  const version = `ds-${built.fingerprint.slice(0, 12)}`;
  let persisted = false;

  if (opts.persist !== false && built.rows > 0) {
    await db.learningDataset.upsert({
      where: { fingerprint: built.fingerprint },
      create: {
        fingerprint: built.fingerprint, version,
        featureVersion: built.feature_version ?? "v1",
        rows: built.rows, windowStart: built.window_start ? new Date(built.window_start) : null,
        windowEnd: built.window_end ? new Date(built.window_end) : null,
        labelsJson: JSON.stringify(built.labels ?? []),
        featureNamesJson: JSON.stringify(built.feature_names ?? []),
        leakageChecksJson: JSON.stringify(built.leakage_checks ?? {}),
        trainRows: built.train_rows ?? 0, validationRows: built.validation_rows ?? 0,
        testRows: built.test_rows ?? 0,
      },
      update: {},
    });
    persisted = true;
    if (opts.markExperiences !== false) {
      const ids = (built.rows_data ?? []).map((r: any) => r.trade_id).filter(Boolean);
      if (ids.length) {
        await db.tradeExperience.updateMany({
          where: { tradeId: { in: ids }, datasetVersion: null },
          data: { datasetVersion: version },
        }).catch(() => {});
      }
    }
  }

  return {
    fingerprint: built.fingerprint, rows: built.rows,
    insufficient_data: !!built.insufficient_data,
    train_rows: built.train_rows, validation_rows: built.validation_rows, test_rows: built.test_rows,
    feature_names: built.feature_names ?? [], leakage_checks: built.leakage_checks ?? {},
    warnings: built.warnings ?? [], window_start: built.window_start, window_end: built.window_end,
    persisted, datasetVersion: persisted ? version : null,
    rows_data: opts.persist === false ? built.rows_data : undefined,
  };
}

/** Full payload for training (contains rows — server-side only). */
export async function datasetForTraining(config?: Record<string, unknown>) {
  const rows = await experienceRowsForDataset(3000);
  const built = await runEngine<any>("learning.dataset", {
    rows, config: { min_rows: LEARNING_PY.minRows, folds: LEARNING_PY.folds,
                    purge_days: LEARNING_PY.purgeDays, seed: LEARNING_PY.seed, ...(config ?? {}) },
  }, 120_000);
  return built;
}
