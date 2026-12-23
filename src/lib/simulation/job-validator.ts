/** Simulation JOB contract validation — Alpha OS Phase 2B.
 *  Rejects missing/invalid fields, non-SIMULATION_ONLY jobs, unsupported
 *  instruments and any capital above the owner-approved budget. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  NAUTILUS_ENGINE,
  NAUTILUS_VERSION,
  SIMULATION_ENVIRONMENT,
  MAX_SIMULATION_BUDGET_INR,
} from "./types";

export const NAUTILUS_ROOT = path.join(process.cwd(), "experiments", "nautilus_poc");
export const FIXTURES_DIR = path.join(NAUTILUS_ROOT, "fixtures");

const REQUIRED_TOP = [
  "job_id", "strategy_id", "strategy_version", "engine", "engine_version",
  "dataset", "strategy", "initial_capital", "currency", "owner_approved_budget",
  "position_sizing", "costs", "slippage", "execution", "risk", "config_hash", "environment",
];
const REQUIRED_DATASET = [
  "dataset_id", "path", "source", "provenance", "exchange", "instrument",
  "instrument_type", "frequency", "start", "end", "classification",
];
const JOB_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$/;

export interface JobValidation {
  ok: boolean;
  errors: string[];
  warnings: string[];
}

/** Deterministic hash of the execution-relevant fields, excluding config_hash itself. */
export function computeConfigHash(job: Record<string, any>): string {
  const clone: Record<string, any> = { ...job };
  delete clone.config_hash;
  const canonical = JSON.stringify(clone, Object.keys(clone).sort());
  // stable stringify (handles nested objects deterministically)
  const stable = (v: any): any => {
    if (Array.isArray(v)) return v.map(stable);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])]));
    }
    return v;
  };
  void canonical;
  return crypto.createHash("sha256").update(JSON.stringify(stable(clone))).digest("hex").slice(0, 16);
}

export function sha256File(filePath: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

export function validateSimulationJob(raw: unknown): JobValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["job must be a JSON object"], warnings };
  }
  const job = raw as Record<string, any>;

  for (const k of REQUIRED_TOP) {
    if (job[k] === undefined || job[k] === null || job[k] === "") errors.push(`missing field: ${k}`);
  }
  if (errors.length > 0) return { ok: false, errors, warnings };

  if (!JOB_ID_RE.test(String(job.job_id))) errors.push("job_id must match [A-Za-z0-9][A-Za-z0-9._-]{2,79}");
  if (job.environment !== SIMULATION_ENVIRONMENT) errors.push("environment must be SIMULATION_ONLY");
  if (job.engine !== NAUTILUS_ENGINE) errors.push("engine must be nautilus_trader");
  if (job.engine_version !== NAUTILUS_VERSION) errors.push(`engine_version must be ${NAUTILUS_VERSION}`);

  const ds = job.dataset;
  if (!ds || typeof ds !== "object" || Array.isArray(ds)) {
    errors.push("dataset must be an object");
  } else {
    for (const k of REQUIRED_DATASET) {
      if (ds[k] === undefined || ds[k] === null || ds[k] === "") errors.push(`missing dataset field: ${k}`);
    }
    if (ds.instrument_type !== "EQUITY") {
      errors.push(`unsupported instrument_type: ${String(ds.instrument_type)} (only EQUITY is activated)`);
    }
    if (ds.frequency !== "1D") errors.push(`unsupported frequency: ${String(ds.frequency)}`);
    if (typeof ds.path !== "string" || !ds.path.endsWith(".csv") || !ds.path.startsWith("fixtures/")) {
      errors.push("dataset.path must be a fixtures/*.csv file");
    } else {
      const resolved = path.resolve(NAUTILUS_ROOT, ds.path);
      const rootResolved = path.resolve(FIXTURES_DIR);
      if (!resolved.startsWith(rootResolved + path.sep)) {
        errors.push("dataset.path escapes fixtures directory");
      } else if (!fs.existsSync(resolved)) {
        errors.push("dataset.path does not exist");
      } else if (typeof ds.dataset_id === "string") {
        const sha = sha256File(resolved);
        if (!sha.startsWith(ds.dataset_id)) errors.push("dataset_id does not match fixture content hash");
      }
    }
    const start = Date.parse(ds.start);
    const end = Date.parse(ds.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
      errors.push("dataset date range is invalid");
    }
  }

  if (!Number.isFinite(Number(job.initial_capital)) || Number(job.initial_capital) <= 0) {
    errors.push("initial_capital must be a positive number");
  }
  const budget = Number(job.owner_approved_budget);
  if (!Number.isFinite(budget) || budget <= 0) errors.push("owner_approved_budget must be positive");
  if (budget > MAX_SIMULATION_BUDGET_INR) {
    errors.push(`owner_approved_budget exceeds the hard simulation ceiling of ${MAX_SIMULATION_BUDGET_INR}`);
  }
  if (Number(job.initial_capital) > budget) {
    errors.push("initial_capital exceeds the owner-approved simulation budget");
  }
  if (job.currency !== "INR") errors.push("currency must be INR");

  const strat = job.strategy;
  if (!strat || typeof strat !== "object" || !["BUY_HOLD", "SMA_CROSS"].includes(strat.type)) {
    errors.push(`unsupported strategy.type: ${String(strat?.type)}`);
  }
  if (!strat || typeof strat.params !== "object" || strat.params === null || Array.isArray(strat.params)) {
    errors.push("strategy.params must be an object");
  }

  const sizing = job.position_sizing;
  if (!sizing || sizing.mode !== "FIXED_QTY") errors.push("unsupported position_sizing.mode");
  if (!sizing || !Number.isInteger(sizing.quantity) || sizing.quantity <= 0) {
    errors.push("position_sizing.quantity must be a positive integer");
  }
  const costs = job.costs;
  if (!costs || costs.fee_model !== "FIXED_PER_FILL") errors.push("unsupported costs.fee_model");
  if (!costs || !Number.isFinite(Number(costs.fee_per_fill)) || Number(costs.fee_per_fill) < 0) {
    errors.push("costs.fee_per_fill must be >= 0");
  }
  const slip = job.slippage;
  if (!slip || slip.model !== "NONE") errors.push("unsupported slippage.model (only NONE is validated)");
  if (!job.execution || job.execution.model !== "BAR_MARKET") errors.push("unsupported execution.model");
  if (!job.risk || typeof job.risk.snapshot !== "object" || job.risk.snapshot === null) {
    errors.push("risk.snapshot must be an object");
  }

  // config_hash must be recomputable by Alpha OS — the engine never chooses it
  if (typeof job.config_hash !== "string" || job.config_hash.length < 8) {
    errors.push("config_hash must be a non-empty string");
  } else if (job.config_hash !== computeConfigHash(job)) {
    errors.push("config_hash does not match canonical job configuration");
  }

  // explicit unsupported instrument guard (options / F&O are never silently mapped)
  const instrument = String(ds?.instrument ?? "");
  const instrumentTokens = instrument.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  const isDerivative = instrumentTokens.some((t) => ["CE", "PE", "FUT", "OPT", "FNO", "OPTION", "OPTIONS", "FUTURE", "FUTURES"].includes(t))
    || /OPTION|FUTURE/.test(instrument.toUpperCase());
  if (isDerivative) {
    errors.push("unsupported instrument: options/F&O simulations are not activated");
  }
  if (typeof ds?.classification === "string" && ds.classification !== "TEST_ONLY" && ds.classification !== "VERIFIED_EOD") {
    warnings.push(`dataset classification ${ds.classification} is not TEST_ONLY/VERIFIED_EOD`);
  }

  return { ok: errors.length === 0, errors, warnings };
}
