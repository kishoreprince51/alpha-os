/** Server-only runner for the deterministic Python Strategy Validation kernel.
 *  Uses an isolated Python venv (experiments/alpha_engine_venv) because the
 *  validation kernel needs numpy/pandas/scikit-learn. Passes JSON via stdin;
 *  never uses shell interpolation. SIMULATION / RESEARCH ONLY. */
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { FINAL_DECISIONS, STAGE_DEFINITIONS, STAGE_STATUSES, type ValidationRecord } from "./types";

const CLI = path.join(process.cwd(), "engine", "cli.py");

/** Resolve the validation Python interpreter: VALIDATION_PYTHON, ENGINE_PYTHON,
 *  then the isolated venv, then system python. */
export function resolveValidationPython(): string {
  // 1. dedicated override, 2. isolated venv (has numpy/pandas/scikit-learn),
  // 3. ENGINE_PYTHON, 4. system python.
  const explicit = process.env.VALIDATION_PYTHON?.trim();
  if (explicit) return explicit;
  const venv = process.platform === "win32"
    ? path.join(process.cwd(), "experiments", "alpha_engine_venv", "Scripts", "python.exe")
    : path.join(process.cwd(), "experiments", "alpha_engine_venv", "bin", "python");
  if (fs.existsSync(venv)) return venv;
  const enginePython = process.env.ENGINE_PYTHON?.trim();
  if (enginePython) return enginePython;
  return process.platform === "win32" ? "python" : "python3";
}

export function validationEngineAvailable(): { available: boolean; python: string; detail: string } {
  const python = resolveValidationPython();
  if (path.isAbsolute(python) && !fs.existsSync(python)) {
    return { available: false, python, detail: "isolated validation venv not found" };
  }
  if (!fs.existsSync(CLI)) return { available: false, python, detail: "engine/cli.py not found" };
  return { available: true, python, detail: "isolated Python venv with numpy/pandas/scikit-learn" };
}

/** Independent shape verification of engine output (fail closed). */
export function validateValidationOutput(data: unknown): { ok: boolean; errors: string[]; record: ValidationRecord | null } {
  const errors: string[] = [];
  if (!data || typeof data !== "object") return { ok: false, errors: ["engine returned no data"], record: null };
  const r = data as Record<string, any>;
  if (r.phase !== "PHASE_3") errors.push("phase must be PHASE_3");
  if (r.environment !== "VALIDATION_ONLY") errors.push("environment must be VALIDATION_ONLY");
  if (!r.run_id || typeof r.run_id !== "string") errors.push("run_id missing");
  if (r.live_trading_authorized !== false) errors.push("FAIL CLOSED: live_trading_authorized must be false");
  if (r.automatic_promotion !== false) errors.push("FAIL CLOSED: automatic_promotion must be false");
  if (r.owner_authority_required !== true) errors.push("owner_authority_required must be true");
  if (!FINAL_DECISIONS.includes(r.decision)) errors.push(`invalid final decision: ${r.decision}`);
  if (!Array.isArray(r.stages) || r.stages.length !== 13) {
    errors.push("exactly 13 stage results are required");
  } else {
    for (const def of STAGE_DEFINITIONS) {
      const st = r.stages.find((x: any) => x?.id === def.id);
      if (!st) { errors.push(`missing stage ${def.id}`); continue; }
      if (st.key !== def.key) errors.push(`stage ${def.id} key mismatch`);
      if (!(STAGE_STATUSES as readonly string[]).includes(st.status)) errors.push(`stage ${def.id} invalid status ${st.status}`);
      if (!Array.isArray(st.criteria) || st.criteria.length === 0) errors.push(`stage ${def.id} has no criteria`);
    }
  }
  if (!r.fingerprints?.dataset_fingerprint || !r.fingerprints?.strategy_fingerprint) errors.push("fingerprints missing");
  if (!Array.isArray(r.audit) || r.audit.length < 13) errors.push("audit trail incomplete");
  return { ok: errors.length === 0, errors, record: errors.length === 0 ? (r as ValidationRecord) : null };
}

export async function runValidationEngine(payload: Record<string, unknown>, timeoutMs = 180_000): Promise<{ record: ValidationRecord; rawTookMs: number | null }> {
  const python = resolveValidationPython();
  const raw = await new Promise<{ ok: boolean; data?: unknown; error?: string; detail?: string; took_ms?: number }>((resolve, reject) => {
    const child = execFile(
      python,
      [CLI, "strategy_validation"],
      { timeout: timeoutMs, maxBuffer: 1 << 28, encoding: "utf8", cwd: process.cwd() },
      (err, stdout, stderr) => {
        if (err && !stdout) {
          return reject(new Error(`VALIDATION_ENGINE_SPAWN_FAILED: ${err.message} ${String(stderr || "").slice(0, 200)}`));
        }
        try {
          resolve(JSON.parse(stdout || "{}"));
        } catch {
          reject(new Error(`VALIDATION_ENGINE_BAD_OUTPUT: ${String(stdout || "").slice(0, 200)}`));
        }
      },
    );
    try {
      child.stdin?.write(JSON.stringify(payload));
      child.stdin?.end();
    } catch (e) {
      reject(new Error(`VALIDATION_ENGINE_STDIN_FAILED: ${String(e)}`));
    }
  });
  if (!raw.ok) throw new Error(`${raw.error ?? "VALIDATION_ENGINE_ERROR"}${raw.detail ? `: ${raw.detail}` : ""}`);
  const check = validateValidationOutput(raw.data);
  if (!check.ok || !check.record) throw new Error(`VALIDATION_OUTPUT_REJECTED: ${check.errors.join("; ")}`);
  return { record: check.record, rawTookMs: raw.took_ms ?? null };
}

/** Load the deterministic TEST_ONLY fixture from disk (never market data). */
export function loadTestOnlyFixture(): { rows: { ts: string; o: number; h: number; l: number; c: number; v: number }[]; meta: Record<string, any> } | null {
  const dir = path.join(process.cwd(), "experiments", "validation", "fixtures");
  const csvPath = path.join(dir, "test_only_regime_daily.csv");
  const metaPath = path.join(dir, "test_only_regime_daily.meta.json");
  try {
    if (!fs.existsSync(csvPath) || !fs.existsSync(metaPath)) return null;
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    if (meta.classification !== "TEST_ONLY") return null;
    const lines = fs.readFileSync(csvPath, "utf8").split(/\r?\n/).filter((l) => l.trim().length > 0);
    const header = lines[0].split(",").map((h) => h.trim());
    if (header.join(",") !== "ts,o,h,l,c,v") return null;
    const rows = lines.slice(1).map((line) => {
      const [ts, o, h, l, c, v] = line.split(",");
      return { ts, o: Number(o), h: Number(h), l: Number(l), c: Number(c), v: Number(v) };
    });
    if (rows.length === 0 || rows.some((r) => !r.ts || ![r.o, r.h, r.l, r.c, r.v].every(Number.isFinite))) return null;
    return { rows, meta };
  } catch {
    return null;
  }
}
