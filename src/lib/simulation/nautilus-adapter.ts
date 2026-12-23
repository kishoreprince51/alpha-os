/** Local-process adapter from Alpha OS (Next.js/TS) to the isolated
 *  NautilusTrader service (WSL2 Python 3.14 venv). SIMULATION_ONLY.
 *  No broker credentials, no network calls, writes only under experiments/nautilus_poc/out. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  NAUTILUS_ROOT,
  computeConfigHash,
  validateSimulationJob,
} from "./job-validator";
import { validateSimulationResult } from "./result-validator";
import type { SimulationJob, SimulationState, SimulationSubmissionResult } from "./types";
import { NAUTILUS_ENGINE, NAUTILUS_VERSION, SIMULATION_ENVIRONMENT } from "./types";

const PYTHON = process.env.NAUTILUS_PYTHON || "/home/maste/nautilus_poc/venv/bin/python";
const WSL_DISTRO = process.env.NAUTILUS_WSL_DISTRO || "Ubuntu";
const DEFAULT_TIMEOUT_MS = Number(process.env.NAUTILUS_TIMEOUT_MS || 120_000);
const OUT_DIR = path.join(NAUTILUS_ROOT, "out");
const JOBS_DIR = path.join(OUT_DIR, "jobs");

export function toWslPath(p: string): string {
  const norm = p.replace(/\\/g, "/");
  if (norm.startsWith("/")) return norm;
  const m = /^([A-Za-z]):\/(.*)$/.exec(norm);
  if (m) return `/mnt/${m[1].toLowerCase()}/${m[2]}`;
  return norm;
}

const shQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

function ensureDirs() {
  fs.mkdirSync(JOBS_DIR, { recursive: true });
}

export function statePath(jobId: string) {
  return path.join(JOBS_DIR, `${jobId}.state.json`);
}
export function savedResultPath(jobId: string) {
  return path.join(JOBS_DIR, `${jobId}.result.json`);
}

export function readJobState(jobId: string): Record<string, any> | null {
  try {
    return JSON.parse(fs.readFileSync(statePath(jobId), "utf8"));
  } catch {
    return null;
  }
}

function writeJobState(jobId: string, state: Record<string, any>) {
  ensureDirs();
  const file = statePath(jobId);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(tmp, file);
}

export interface AdapterOptions {
  timeoutMs?: number;
  /** internal: skip idempotency check (used by tests only) */
  force?: boolean;
}

export async function submitSimulationJob(
  rawJob: unknown,
  opts: AdapterOptions = {},
): Promise<SimulationSubmissionResult> {
  const jobCheck = validateSimulationJob(rawJob);
  const preJobId = String((rawJob as any)?.job_id ?? "unknown");
  if (!jobCheck.ok) {
    return {
      state: "REJECTED",
      jobId: preJobId,
      errors: jobCheck.errors,
      validation: { state: "REJECTED", valid: false, errors: jobCheck.errors, warnings: jobCheck.warnings, checks: [] },
    };
  }
  const job = rawJob as SimulationJob;
  ensureDirs();
  const jobFile = path.join(OUT_DIR, `job_${job.job_id}.request.json`);
  const jobJson = JSON.stringify(job, null, 2);
  const existing = readJobState(job.job_id);
  const existingRequest = fs.existsSync(jobFile) ? fs.readFileSync(jobFile, "utf8").trim() : null;

  if (!opts.force && existing) {
    // duplicate job id: same config → idempotent replay; different config → reject
    if (existing.config_hash !== job.config_hash) {
      return {
        state: "REJECTED",
        jobId: job.job_id,
        errors: ["DUPLICATE_JOB_CONFLICT: job_id already exists with a different configuration"],
      };
    }
    if (existing.state === "COMPLETED" || existing.state === "INVALID_RESULT") {
      let saved: Record<string, any> | null = null;
      try {
        saved = JSON.parse(fs.readFileSync(savedResultPath(job.job_id), "utf8"));
      } catch {
        saved = null;
      }
      const validation = saved ? validateSimulationResult(job, saved) : null;
      return {
        state: validation ? validation.state : existing.state,
        jobId: job.job_id,
        idempotentReplay: true,
        result: saved,
        validation,
        errors: validation?.errors ?? [],
        durationMs: 0,
      };
    }
    if (existing.state === "CANCELLED" || existing.state === "FAILED" || existing.state === "REJECTED") {
      return {
        state: existing.state as SimulationState,
        jobId: job.job_id,
        idempotentReplay: true,
        result: null,
        validation: null,
        errors: [existing.error || `job already in terminal state ${existing.state}; submit a new job_id`],
      };
    }
    if (existing.state === "RUNNING" || existing.state === "QUEUED") {
      const started = Date.parse(existing.started_at ?? "");
      const stale = !Number.isFinite(started) || Date.now() - started > 180_000;
      if (stale) {
        writeJobState(job.job_id, {
          ...existing,
          state: "FAILED",
          finished_at: new Date().toISOString(),
          error: "STALE_RUNNING_JOB_RECOVERED",
        });
        return {
          state: "FAILED",
          jobId: job.job_id,
          errors: ["STALE_RUNNING_JOB_RECOVERED: previous attempt did not finish; submit a new job_id"],
        };
      }
    }
    return {
      state: existing.state as SimulationState,
      jobId: job.job_id,
      idempotentReplay: true,
      errors: ["job already submitted"],
    };
  }
  void existingRequest;

  // persist request + RUNNING state before execution
  writeJobState(job.job_id, {
    job_id: job.job_id,
    config_hash: job.config_hash,
    state: "RUNNING",
    started_at: new Date().toISOString(),
    environment: SIMULATION_ENVIRONMENT,
    engine: NAUTILUS_ENGINE,
    engine_version: NAUTILUS_VERSION,
  });
  fs.writeFileSync(jobFile, jobJson, "utf8");

  const wslRoot = toWslPath(NAUTILUS_ROOT);
  const wslJobFile = toWslPath(jobFile);
  const cmd = `cd ${shQuote(wslRoot)} && ${shQuote(PYTHON)} service.py ${shQuote(wslJobFile)} 2>/dev/null`;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const startedAt = Date.now();

  const execResult = await new Promise<{ code: number | null; timedOut: boolean; stdout: string; stderr: string }>((resolve) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const child = spawn("wsl.exe", ["-d", WSL_DISTRO, "--", "bash", "-lc", cmd], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill("SIGKILL"); } catch { /* ignore */ }
      try {
        spawn("wsl.exe", ["-d", WSL_DISTRO, "--", "bash", "-lc", `pkill -f ${shQuote(`service.py ${wslJobFile}`)} || true`], { windowsHide: true });
      } catch { /* ignore */ }
    }, timeoutMs);
    child.stdout.on("data", (d) => { stdout += String(d); });
    child.stderr.on("data", (d) => { stderr += String(d); });
    child.on("error", (e) => { clearTimeout(timer); resolve({ code: -1, timedOut, stdout, stderr: `${stderr}${String(e)}` }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, timedOut, stdout, stderr }); });
  });

  const durationMs = Date.now() - startedAt;
  if (execResult.timedOut) {
    writeJobState(job.job_id, {
      job_id: job.job_id, config_hash: job.config_hash, state: "FAILED",
      started_at: new Date(startedAt).toISOString(), finished_at: new Date().toISOString(),
      error: "SIMULATION_TIMEOUT", duration_ms: durationMs,
    });
    return { state: "FAILED", jobId: job.job_id, errors: ["SIMULATION_TIMEOUT"], durationMs };
  }

  const resultPathWin = path.join(OUT_DIR, `job_${job.job_id}_result.json`);
  if (!fs.existsSync(resultPathWin)) {
    const stateName: SimulationState = execResult.code === 2 ? "REJECTED" : "FAILED";
    const reason = execResult.code === 0
      ? "SERVICE_RESULT_MISSING"
      : `SERVICE_EXIT_${execResult.code ?? "ERROR"}`;
    const cancelled = readJobState(job.job_id)?.state === "CANCELLED";
    if (cancelled) {
      return { state: "CANCELLED", jobId: job.job_id, errors: ["CANCELLED_BY_OWNER"], durationMs };
    }
    writeJobState(job.job_id, {
      job_id: job.job_id, config_hash: job.config_hash, state: stateName,
      started_at: new Date(startedAt).toISOString(), finished_at: new Date().toISOString(),
      error: reason, duration_ms: durationMs,
    });
    return {
      state: stateName,
      jobId: job.job_id,
      errors: [reason, execResult.stderr.trim().slice(0, 300)].filter(Boolean),
      durationMs,
    };
  }

  let rawResult: unknown;
  try {
    rawResult = JSON.parse(fs.readFileSync(resultPathWin, "utf8"));
  } catch {
    writeJobState(job.job_id, {
      job_id: job.job_id, config_hash: job.config_hash, state: "FAILED",
      started_at: new Date(startedAt).toISOString(), finished_at: new Date().toISOString(),
      error: "CORRUPTED_OUTPUT", duration_ms: durationMs,
    });
    return { state: "FAILED", jobId: job.job_id, errors: ["CORRUPTED_OUTPUT"], durationMs };
  }

  const priorState = readJobState(job.job_id);
  if (priorState?.state === "CANCELLED") {
    // cancellation is authoritative: the late result is kept for audit only
    return {
      state: "CANCELLED",
      jobId: job.job_id,
      result: rawResult as Record<string, any>,
      validation: null,
      errors: ["CANCELLED_BY_OWNER"],
      durationMs,
    };
  }
  const validation = validateSimulationResult(job, rawResult);
  const engineStatus = (rawResult as any)?.status;
  let finalState: SimulationState;
  if (engineStatus === "REJECTED" && !validation.valid) finalState = "REJECTED";
  else if (engineStatus === "FAILED" && !validation.valid) finalState = "FAILED";
  else finalState = validation.state;

  try {
    fs.writeFileSync(savedResultPath(job.job_id), JSON.stringify(rawResult, null, 2), "utf8");
  } catch {
    // storage failure must not corrupt the authoritative system; report it
  }
  writeJobState(job.job_id, {
    job_id: job.job_id,
    config_hash: job.config_hash,
    state: finalState,
    started_at: new Date(startedAt).toISOString(),
    finished_at: new Date().toISOString(),
    duration_ms: durationMs,
    run_id: (rawResult as any)?.run_id ?? null,
    validation_errors: validation.errors,
    warnings: validation.warnings,
    error: !validation.valid ? validation.errors[0] : undefined,
  });

  return {
    state: finalState,
    jobId: job.job_id,
    result: rawResult as Record<string, any>,
    validation,
    errors: validation.errors,
    durationMs,
  };
}

/** Cancel a job: a short-lived process is killed if still tracked; terminal jobs are not cancelled. */
export function cancelSimulationJob(jobId: string): { state: SimulationState; errors: string[] } {
  const existing = readJobState(jobId);
  if (!existing) return { state: "REJECTED", errors: ["JOB_NOT_FOUND"] };
  if (["COMPLETED", "FAILED", "REJECTED", "INVALID_RESULT", "CANCELLED"].includes(existing.state)) {
    return { state: existing.state as SimulationState, errors: [`job already terminal (${existing.state})`] };
  }
  const wslRoot = toWslPath(NAUTILUS_ROOT);
  const wslJobFile = toWslPath(path.join(OUT_DIR, `job_${jobId}.request.json`));
  try {
    const { spawnSync } = require("node:child_process") as typeof import("node:child_process");
    spawnSync("wsl.exe", ["-d", WSL_DISTRO, "--", "bash", "-lc", `cd ${shQuote(wslRoot)} && pkill -f ${shQuote(wslJobFile)} || true`], { windowsHide: true });
  } catch { /* ignore */ }
  writeJobState(jobId, { ...existing, state: "CANCELLED", finished_at: new Date().toISOString(), error: "CANCELLED_BY_OWNER" });
  return { state: "CANCELLED", errors: [] };
}

export interface SimulationHealth {
  service: "nautilus_trader";
  environment: "SIMULATION_ONLY";
  python_version: string | null;
  nautilus_version: string | null;
  engine_available: boolean;
  active_job_count: number;
  completed_job_count: number;
  failed_job_count: number;
  invalid_result_count: number;
  rejected_job_count: number;
  cancelled_job_count: number;
  avg_duration_ms: number | null;
  disk_usage_mb: number | null;
  checked_at: string;
}

/** Observability snapshot: service health, versions, job counters, avg duration, disk use. */
export async function getSimulationHealth(): Promise<SimulationHealth> {
  ensureDirs();
  const states: Record<string, any>[] = [];
  let diskUsageMb: number | null = null;
  try {
    for (const f of fs.readdirSync(JOBS_DIR)) {
      if (f.endsWith(".state.json")) {
        try { states.push(JSON.parse(fs.readFileSync(path.join(JOBS_DIR, f), "utf8"))); } catch { /* skip */ }
      }
    }
    let bytes = 0;
    const dirSize = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) dirSize(p); else bytes += fs.statSync(p).size;
      }
    };
    dirSize(OUT_DIR);
    diskUsageMb = Math.round((bytes / (1024 * 1024)) * 100) / 100;
  } catch { /* ignore */ }

  // probe isolated interpreter + nautilus version (no simulation run)
  const probe = await new Promise<string>((resolve) => {
    const child = spawn("wsl.exe", ["-d", WSL_DISTRO, "--", "bash", "-lc", `${shQuote(PYTHON)} -c "import sys, nautilus_trader; print(sys.version.split()[0]); print(nautilus_trader.__version__)"`], { windowsHide: true });
    let out = "";
    child.stdout.on("data", (d) => { out += String(d); });
    child.on("error", () => resolve(""));
    child.on("close", () => resolve(out.trim()));
  });
  const [py, nv] = probe.split(/\r?\n/).map((s) => s.trim());
  const count = (s: string) => states.filter((x) => x.state === s).length;
  const durations = states.map((x) => Number(x.duration_ms)).filter((n) => Number.isFinite(n) && n > 0);
  return {
    service: "nautilus_trader",
    environment: SIMULATION_ENVIRONMENT,
    python_version: py || null,
    nautilus_version: nv || null,
    engine_available: Boolean(py && nv),
    active_job_count: count("QUEUED") + count("RUNNING"),
    completed_job_count: count("COMPLETED"),
    failed_job_count: count("FAILED"),
    invalid_result_count: count("INVALID_RESULT"),
    rejected_job_count: count("REJECTED"),
    cancelled_job_count: count("CANCELLED"),
    avg_duration_ms: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
    disk_usage_mb: diskUsageMb,
    checked_at: new Date().toISOString(),
  };
}

/** Build a job from minimal owner input with canonical config_hash computed in Alpha OS. */
export function buildSimulationJob(input: {
  job_id: string;
  strategy_id: string;
  strategy_version: string;
  dataset_id: string;
  dataset_path: string;
  dataset_rows?: number;
  strategy_type: "BUY_HOLD" | "SMA_CROSS";
  strategy_params: Record<string, unknown>;
  initial_capital: number;
  owner_approved_budget: number;
  quantity: number;
  fee_per_fill: number;
  start?: string;
  end?: string;
  risk_snapshot?: Record<string, unknown>;
}): Record<string, any> {
  const start = input.start ?? "2025-01-01";
  const end = input.end ?? "2026-01-01";
  const job: Record<string, any> = {
    job_id: input.job_id,
    strategy_id: input.strategy_id,
    strategy_version: input.strategy_version,
    engine: NAUTILUS_ENGINE,
    engine_version: NAUTILUS_VERSION,
    dataset: {
      dataset_id: input.dataset_id,
      path: input.dataset_path,
      source: "SYNTHETIC_DETERMINISTIC_FIXTURE",
      provenance: "Phase 2B deterministic TEST_ONLY generator (not market data)",
      exchange: "XNSE",
      instrument: "RELIANCE",
      instrument_type: "EQUITY",
      frequency: "1D",
      start,
      end,
      classification: "TEST_ONLY",
      rows: input.dataset_rows,
    },
    strategy: { type: input.strategy_type, params: input.strategy_params },
    initial_capital: input.initial_capital,
    currency: "INR",
    owner_approved_budget: input.owner_approved_budget,
    position_sizing: { mode: "FIXED_QTY", quantity: input.quantity },
    costs: { fee_model: "FIXED_PER_FILL", fee_per_fill: input.fee_per_fill },
    slippage: { model: "NONE" },
    execution: { model: "BAR_MARKET" },
    risk: { snapshot: input.risk_snapshot ?? { max_deploy_pct: 90, owner_limit_unchanged: true } },
    environment: SIMULATION_ENVIRONMENT,
  };
  job.config_hash = computeConfigHash(job);
  return job;
}
