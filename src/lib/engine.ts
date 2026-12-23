/**
 * Engine transport — talks to the deterministic Python kernel.
 * ENGINE_MODE=cli (default): python3 engine/cli.py <cmd> with JSON on stdin.
 * ENGINE_MODE=http: POST http://127.0.0.1:${ENGINE_PORT}/<cmd> (engine/api.py).
 * Never uses shell interpolation; payload is passed via stdin.
 *
 * SERVER-ONLY: this module spawns OS processes (node:child_process) and is
 * therefore restricted to the Node.js server runtime. `import "server-only"`
 * makes any accidental import from a client component fail at build time
 * (Next.js aliases the marker to a throwing stub for client compilations)
 * instead of crashing the browser bundle on `node:child_process`.
 */
import "server-only";
import { execFile, execFileSync } from "node:child_process";
import path from "node:path";

export class EngineError extends Error {
  code: string;
  detail: string;
  constructor(code: string, detail = "") {
    super(detail ? `${code}: ${detail}` : code);
    this.code = code;
    this.detail = detail;
  }
}

type EngineResult<T> = { ok: boolean; data?: T; error?: string; detail?: string };

const CLI = path.join(process.cwd(), "engine", "cli.py");

/** Only these transports exist. Anything else is a configuration error — the
 *  old code silently fell back to CLI for unknown values (AOS-03). */
export const ENGINE_MODES = ["cli", "http"] as const;
export type EngineMode = (typeof ENGINE_MODES)[number];

export function resolveEngineMode(): EngineMode {
  const raw = (process.env.ENGINE_MODE ?? "").trim().toLowerCase();
  const mode = raw === "" ? "cli" : raw;
  if (!(ENGINE_MODES as readonly string[]).includes(mode)) {
    throw new EngineError(
      "ENGINE_MODE_UNSUPPORTED",
      `ENGINE_MODE="${process.env.ENGINE_MODE}" is not supported; use cli (default) or http`,
    );
  }
  return mode as EngineMode;
}

/* Real transport health: updated by every actual engine call — the office
 * state endpoint surfaces this instead of a hardcoded true. */
let lastEngineCall: { ok: boolean; at: string; command: string; error?: string } = {
  ok: false, at: "never-invoked", command: "—",
};
export function engineTransportHealth() {
  return { ...lastEngineCall };
}
export function markEngineProbe(ok: boolean, command: string, error?: string) {
  lastEngineCall = { ok, at: new Date().toISOString(), command, error };
}

async function callEngineHttp<T>(command: string, payload: Record<string, unknown>, timeoutMs: number): Promise<EngineResult<T>> {
  const port = process.env.ENGINE_PORT || "8810";
  const res = await fetch(`http://127.0.0.1:${port}/${command}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  return (await res.json()) as EngineResult<T>;
}

/**
 * Resolve the Python interpreter portably. `python3` does not exist on a
 * standard Windows install (it is `python` / `py`), so a hard-coded default
 * broke every engine call on the target OS. ENGINE_PYTHON still wins if set.
 * Resolution is cached for the process lifetime.
 */
let resolvedPython: string | null = null;
function resolvePython(): string {
  const explicit = process.env.ENGINE_PYTHON?.trim();
  if (explicit) return explicit;
  if (resolvedPython) return resolvedPython;
  const candidates = process.platform === "win32"
    ? ["python", "python3", "py"]
    : ["python3", "python"];
  for (const candidate of candidates) {
    try {
      execFileSync(candidate, ["--version"], { stdio: "ignore", timeout: 5000 });
      resolvedPython = candidate;
      return candidate;
    } catch {
      /* try the next candidate */
    }
  }
  resolvedPython = process.platform === "win32" ? "python" : "python3";
  return resolvedPython;
}

async function callEngineCli<T>(command: string, payload: Record<string, unknown>, timeoutMs: number): Promise<EngineResult<T>> {
  return new Promise<EngineResult<T>>((resolve, reject) => {
    const child = execFile(
      resolvePython(),
      [CLI, command],
      { timeout: timeoutMs, maxBuffer: 1 << 28, encoding: "utf8" },
      (err, stdout) => {
        if (err && !stdout) {
          return reject(new EngineError("ENGINE_SPAWN_FAILED", String(err.message)));
        }
        try {
          resolve(JSON.parse(stdout || "{}"));
        } catch {
          reject(new EngineError("ENGINE_BAD_OUTPUT", stdout?.slice(0, 200)));
        }
      },
    );
    try {
      child.stdin?.write(JSON.stringify(payload));
      child.stdin?.end();
    } catch (e) {
      reject(new EngineError("ENGINE_STDIN_FAILED", String(e)));
    }
  });
}

export async function runEngine<T = any>(
  command: string,
  payload: Record<string, unknown> = {},
  timeoutMs = 30_000,
): Promise<T> {
  const mode = resolveEngineMode();
  let raw: EngineResult<T>;
  try {
    raw = mode === "http"
      ? await callEngineHttp<T>(command, payload, timeoutMs)
      : await callEngineCli<T>(command, payload, timeoutMs);
  } catch (e) {
    markEngineProbe(false, command, String((e as Error)?.message ?? e).slice(0, 200));
    throw e;
  }
  if (!raw.ok) {
    markEngineProbe(false, command, raw.error || "ENGINE_ERROR");
    throw new EngineError(raw.error || "ENGINE_ERROR", raw.detail || "");
  }
  markEngineProbe(true, command);
  return raw.data as T;
}
