/** LLM provider layer — server-only.
 *  Providers: nvidia (NVIDIA NIM, OpenAI-compatible) | zai (Z.ai GLM) | ollama | none.
 *  Circuit breaker + per-session call budget + strict JSON outputs.
 *  If the LLM is unavailable or misbehaving, callers fall back to deterministic
 *  template narratives — the committee never stops because an LLM did — but
 *  every call site LABELS its output (source: LLM|TEMPLATE/FALLBACK) and
 *  /api/health + testLlm() report the honest provider state. Nothing is ever
 *  presented as successful AI processing when the model was not invoked.
 *
 *  Z.ai notes (env-based init — no config file required):
 *  - Credential source 1 (preferred): ZAI_API_KEY (+ optional ZAI_BASE_URL)
 *    environment variables. The SDK's ZAI class exposes a public constructor
 *    taking a config object, so `new ZAI({ baseUrl, apiKey })` initialises
 *    directly from the environment (verified against z-ai-web-dev-sdk
 *    0.0.18: dist/index.js constructor(config)).
 *  - Credential source 2 (fallback): ZAI.create() reads .z-ai-config from
 *    cwd / ~ / /etc — kept for environments that already have the file.
 *  - Every SDK call is wrapped in a timeout (ZAI_TIMEOUT_MS, default 90 s)
 *    because the SDK's internal fetch has none — a hung request would
 *    otherwise pin the caller forever.
 *
 *  NVIDIA NIM notes:
 *  - OpenAI-compatible endpoint: `${NVIDIA_BASE_URL}/chat/completions`
 *    (default base https://integrate.api.nvidia.com/v1).
 *  - NVIDIA_API_KEY is read from SERVER-side env only (this module imports
 *    "server-only", so the bundler hard-fails any client import). The key is
 *    never logged and never returned to the client. Never put it in
 *    NEXT_PUBLIC_* variables.
 *  - Model comes from NVIDIA_MODEL (default nvidia/nemotron-3-ultra-550b-a55b).
 *  - Reliability: per-request timeout (NVIDIA_TIMEOUT_MS, default 60s) and a
 *    bounded retry limit (NVIDIA_MAX_RETRIES, default 2). Only 429 / 5xx /
 *    network / timeout are retried (exponential backoff + Retry-After
 *    honouring, capped). 400/401/403/404 are configuration errors and are
 *    NEVER retried. There is no unbounded retry loop.
 *  - Env vars are read dynamically at call time (never build-time inlined),
 *    so a server restart picks up .env changes.
 */
import "server-only";
import { db } from "@/lib/db";

const PROVIDERS = ["nvidia", "zai", "ollama", "none"] as const;
export type Provider = (typeof PROVIDERS)[number];

const NVIDIA_DEFAULT_BASE = "https://integrate.api.nvidia.com/v1";
const NVIDIA_DEFAULT_MODEL = "nvidia/nemotron-3-ultra-550b-a55b";
const ZAI_DEFAULT_BASE = "https://internal-api.z.ai/v1";
/** Minimum spacing between z-ai SDK init attempts (prevents spin). */
const ZAI_INIT_RETRY_MS = 60_000;

/** Runtime env read with a dynamic key so the bundler can never inline it. */
function envStr(name: string, fallback = ""): string {
  const v = (process.env as Record<string, string | undefined>)[name];
  return v && v.trim() ? v.trim() : fallback;
}
function envInt(name: string, fallback: number, min: number, max: number): number {
  const v = Number((process.env as Record<string, string | undefined>)[name]);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(v)));
}

let zaiInstance: any = null;
let zaiTried = 0; // timestamp (ms) of last init attempt — init is retried after a cooldown
let zaiInitError: string | null = null;
let zaiSource: "env" | "config-file" | "none" = "none";

/** Drop the cached SDK client so the next call re-reads configuration.
 *  Needed because both the environment (ZAI_API_KEY via .env) and the config
 *  file (/etc/.z-ai-config, ~/.z-ai-config, .z-ai-config) can change while
 *  the server runs; a client created from stale credentials 401s forever. */
export function resetZaiClient() {
  zaiInstance = null;
  zaiTried = 0;
}

/** Per-provider diagnostics for zai (key-free, safe for /api/health). */
const zaiStats = {
  calls: 0, successes: 0,
  lastStatus: null as null | "OK" | "ERROR",
  lastErrorCode: null as string | null,
  lastLatencyMs: null as number | null,
  lastError: null as string | null,
  lastAt: null as string | null,
};

async function zaiClient(): Promise<any> {
  if (zaiInstance) return zaiInstance;
  // Retry init at most once per minute — never spins, never caches failure forever.
  if (zaiTried && Date.now() - zaiTried < ZAI_INIT_RETRY_MS) return null;
  zaiTried = Date.now();
  try {
    const mod = await import("z-ai-web-dev-sdk");
    const ZAI = (mod as any).default ?? mod;

    // ── Source 1: environment (preferred — no config file needed). ──
    // The SDK sends Authorization: Bearer <apiKey> plus optional X-Token /
    // X-Chat-Id / X-User-Id headers from the same config object, so all four
    // values are accepted from the environment (ZAI_TOKEN is what this
    // backend checks as "X-Token"; without it the endpoint answers 401).
    const envKey = envStr("ZAI_API_KEY");
    if (envKey) {
      const base = envStr("ZAI_BASE_URL", ZAI_DEFAULT_BASE).replace(/\/+$/, "");
      const envToken = envStr("ZAI_TOKEN");
      if (!envToken) {
        console.warn("[llm] ZAI_API_KEY is set but ZAI_TOKEN is not — this backend requires the X-Token header; expect 401 unless your endpoint differs");
      }
      zaiInstance = new ZAI({
        baseUrl: base,
        apiKey: envKey,
        token: envToken || undefined,
        chatId: envStr("ZAI_CHAT_ID") || undefined,
        userId: envStr("ZAI_USER_ID") || undefined,
      });
      zaiSource = "env";
      zaiInitError = null;
      return zaiInstance;
    }

    // ── Source 2: ZAI.create() reads .z-ai-config (cwd → ~ → /etc). ──
    zaiInstance = await ZAI.create();
    zaiSource = "config-file";
    zaiInitError = null;
    return zaiInstance;
  } catch (e) {
    zaiInstance = null;
    zaiSource = envStr("ZAI_API_KEY") ? "env" : "none";
    zaiInitError = (e as Error).message?.slice(0, 200) ?? "unknown error";
    const hint = envStr("ZAI_API_KEY")
      ? `ZAI_API_KEY is set — check ZAI_BASE_URL (using ${envStr("ZAI_BASE_URL", ZAI_DEFAULT_BASE)}) and ZAI_TOKEN (the X-Token header this backend requires)`
      : "no ZAI_API_KEY in the environment and no readable .z-ai-config (project root, home dir or /etc). Set ZAI_API_KEY + ZAI_TOKEN in .env, or create .z-ai-config with {\"baseUrl\",\"apiKey\",\"token\"}";
    console.error(`[llm] z-ai init failed, will retry in 60s: ${zaiInitError} (${hint})`);
    return null;
  }
}

// simple in-process circuit breaker
const breaker = { failures: 0, openUntil: 0, successes: 0 };

// per-provider diagnostics (key-free, safe to expose via /api/health)
const nvidiaStats = {
  calls: 0, successes: 0,
  lastStatus: null as null | "OK" | "ERROR",
  lastErrorCode: null as string | null,
  lastHttpStatus: null as number | null,
  lastLatencyMs: null as number | null,
  lastError: null as string | null,
  lastAt: null as string | null,
};
const lastAttempt = {
  provider: null as Provider | null,
  ok: false,
  code: null as string | null,
  at: null as string | null,
};

export type LlmResult = { text: string; provider: Provider; callsUsed: number };

/** Classified LLM error: code for programmatic handling, retriable flag for
 *  the bounded retry loop, human-safe message (never contains the API key). */
class LlmError extends Error {
  code: string;
  httpStatus: number | null;
  retriable: boolean;
  retryAfterMs: number | null;
  constructor(code: string, message: string, opts: { httpStatus?: number | null; retriable?: boolean; retryAfterMs?: number | null } = {}) {
    super(message);
    this.name = "LlmError";
    this.code = code;
    this.httpStatus = opts.httpStatus ?? null;
    this.retriable = !!opts.retriable;
    this.retryAfterMs = opts.retryAfterMs ?? null;
  }
}

/** Strip API keys from any string that might reach logs or the client. */
function sanitizeMsg(s: string): string {
  let out = String(s ?? "").slice(0, 300);
  for (const envName of ["NVIDIA_API_KEY", "ZAI_API_KEY", "ZAI_TOKEN", "GITHUB_TOKEN"] as const) {
    const key = envStr(envName);
    if (key && key.length > 8) out = out.split(key).join("***");
  }
  return out;
}

export async function getProvider(): Promise<Provider> {
  const row = await db.setting.findUnique({ where: { key: "llm_provider" } });
  const fromDb = row?.value as Provider | undefined;
  if (fromDb && (PROVIDERS as readonly string[]).includes(fromDb)) return fromDb;
  const fromEnv = envStr("LLM_PROVIDER") as Provider;
  return (PROVIDERS as readonly string[]).includes(fromEnv) ? fromEnv : "zai";
}

async function callZai(system: string, user: string, maxTokensHint: number): Promise<string> {
  let client = await zaiClient();
  if (!client) {
    throw new LlmError("ZAI_UNAVAILABLE",
      zaiInitError
        ? `Z.ai SDK unavailable: ${zaiInitError}. Fix ZAI_API_KEY / ZAI_BASE_URL in .env (or provide .z-ai-config), then retry from Settings → Test.`
        : "Z.ai SDK unavailable");
  }
  try {
    return await zaiChat(client, system, user);
  } catch (e: any) {
    // A client created from stale credentials fails auth forever — rebuild it
    // from the current env/config and retry exactly once.
    const msg = String(e?.message ?? e);
    if (/401|missing X-Token|unauthorized/i.test(msg)) {
      resetZaiClient();
      client = await zaiClient();
      if (!client) throw e;
      return await zaiChat(client, system, user);
    }
    throw e;
  }
}

async function zaiChat(client: any, system: string, user: string): Promise<string> {
  // The SDK's internal fetch has NO timeout — race it so a hung upstream
  // cannot pin the caller forever (reported honestly as ZAI_TIMEOUT).
  const timeoutMs = envInt("ZAI_TIMEOUT_MS", 90_000, 5_000, 600_000);
  const t0 = Date.now();
  try {
    const completion = await Promise.race([
      client.chat.completions.create({
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        thinking: { type: "disabled" },
      }),
      new Promise((_, rej) =>
        setTimeout(() => rej(new LlmError("ZAI_TIMEOUT", `Z.ai did not answer within ${timeoutMs}ms`)), timeoutMs).unref?.(),
      ),
    ]);
    const text = completion?.choices?.[0]?.message?.content;
    if (!text || !text.trim()) throw new LlmError("EMPTY_RESPONSE", "Z.ai returned an empty response");
    zaiStats.calls += 1;
    zaiStats.successes += 1;
    zaiStats.lastStatus = "OK";
    zaiStats.lastErrorCode = null;
    zaiStats.lastLatencyMs = Date.now() - t0;
    zaiStats.lastError = null;
    zaiStats.lastAt = new Date().toISOString();
    return text;
  } catch (e) {
    const err = e instanceof LlmError ? e : new LlmError("ZAI_HTTP", sanitizeMsg(String((e as any)?.message ?? e)));
    zaiStats.calls += 1;
    zaiStats.lastStatus = "ERROR";
    zaiStats.lastErrorCode = err.code;
    zaiStats.lastLatencyMs = Date.now() - t0;
    zaiStats.lastError = sanitizeMsg(err.message);
    zaiStats.lastAt = new Date().toISOString();
    throw err;
  }
}

async function callOllama(system: string, user: string): Promise<string> {
  const base = envStr("OLLAMA_URL", "http://127.0.0.1:11434");
  const model = envStr("OLLAMA_MODEL", "llama3.1");
  const timeoutMs = envInt("OLLAMA_TIMEOUT_MS", 60_000, 1_000, 600_000);
  let res: Response;
  try {
    res = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, stream: false, messages: [
        { role: "system", content: system }, { role: "user", content: user },
      ] }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e: any) {
    const isAbort = e?.name === "AbortError" || e?.name === "TimeoutError";
    throw new LlmError(isAbort ? "OLLAMA_TIMEOUT" : "OLLAMA_NETWORK",
      isAbort ? `Ollama did not answer within ${timeoutMs}ms (${base})` : `Ollama unreachable at ${base}: ${sanitizeMsg(e?.message ?? e)}`);
  }
  if (!res.ok) throw new LlmError(`OLLAMA_HTTP_${res.status}`, `Ollama HTTP ${res.status} (${base})`, { httpStatus: res.status });
  const data = await res.json().catch(() => { throw new LlmError("OLLAMA_MALFORMED_JSON", "Ollama replied with non-JSON body"); });
  const text = data?.message?.content;
  if (!text || !String(text).trim()) throw new LlmError("EMPTY_RESPONSE", "Ollama returned an empty response");
  return String(text);
}

function describeNvidiaHttp(status: number, bodySnippet: string): string {
  const b = bodySnippet ? ` Response: ${bodySnippet}` : "";
  switch (status) {
    case 400: return `NVIDIA rejected the request (400) — check NVIDIA_MODEL / message sizes.${b}`;
    case 401: return `Unauthorized (401): NVIDIA_API_KEY is missing, invalid or expired.${b}`;
    case 403: return `Forbidden (403): this NVIDIA_API_KEY lacks access to the requested model.${b}`;
    case 404: return `Not found (404): model or endpoint not found — check NVIDIA_MODEL and NVIDIA_BASE_URL.${b}`;
    case 429: return `Rate limited (429): too many requests or quota exceeded.${b}`;
    default: return `NVIDIA server error (${status}).${b}`;
  }
}

function parseRetryAfter(v: string | null): number | null {
  if (!v) return null;
  const s = Number(v);
  if (Number.isFinite(s) && s >= 0) return s * 1000;
  const d = Date.parse(v);
  return Number.isFinite(d) ? Math.max(0, d - Date.now()) : null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Bounded backoff: honour Retry-After (capped 30s), else exponential
 *  0.5s → 1s → 2s → 4s → 8s (cap) with jitter. */
async function backoffDelay(attempt: number, retryAfterMs: number | null) {
  let ms: number;
  if (retryAfterMs != null) ms = Math.min(30_000, Math.max(0, retryAfterMs));
  else ms = Math.min(8_000, 500 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 250);
  await sleep(ms);
}

/**
 * NVIDIA NIM call — OpenAI-compatible POST {base}/chat/completions.
 * Validates configuration BEFORE any request; bounded retries for
 * 429/5xx/network/timeout only; never retries 400/401/403/404.
 */
async function callNvidia(system: string, user: string, maxTokensHint: number): Promise<string> {
  const base = envStr("NVIDIA_BASE_URL", NVIDIA_DEFAULT_BASE).replace(/\/+$/, "");
  const model = envStr("NVIDIA_MODEL", NVIDIA_DEFAULT_MODEL);
  const key = envStr("NVIDIA_API_KEY");
  if (!key) {
    throw new LlmError("NVIDIA_CONFIG",
      "NVIDIA_API_KEY is not configured. Add it to the server-side .env and restart (never in NEXT_PUBLIC_*).");
  }
  const timeoutMs = envInt("NVIDIA_TIMEOUT_MS", 60_000, 1_000, 600_000);
  const maxRetries = envInt("NVIDIA_MAX_RETRIES", 2, 0, 5);

  let attempt = 0;
   
  while (true) {
    attempt += 1;
    const t0 = Date.now();
    try {
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
          temperature: 0.2,
          max_tokens: maxTokensHint,
          stream: false,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const body = sanitizeMsg((await res.text().catch(() => "")).slice(0, 220));
        const retriable = res.status === 429 || res.status >= 500;
        const retryAfterMs = res.status === 429 ? parseRetryAfter(res.headers.get("retry-after")) : null;
        throw new LlmError(`NVIDIA_HTTP_${res.status}`, describeNvidiaHttp(res.status, body), {
          httpStatus: res.status, retriable, retryAfterMs,
        });
      }
      const data = await res.json().catch(() => {
        throw new LlmError("NVIDIA_MALFORMED_JSON", "NVIDIA replied with a non-JSON body", { retriable: true });
      });
      const text = data?.choices?.[0]?.message?.content;
      if (typeof text !== "string" || !text.trim()) {
        throw new LlmError("NVIDIA_EMPTY_RESPONSE", `NVIDIA returned an empty message (finish reason: ${data?.choices?.[0]?.finish_reason ?? "unknown"})`, { retriable: true });
      }
      nvidiaStats.calls += 1;
      nvidiaStats.successes += 1;
      nvidiaStats.lastStatus = "OK";
      nvidiaStats.lastErrorCode = null;
      nvidiaStats.lastHttpStatus = res.status;
      nvidiaStats.lastLatencyMs = Date.now() - t0;
      nvidiaStats.lastError = null;
      nvidiaStats.lastAt = new Date().toISOString();
      return text;
    } catch (e) {
      let err: LlmError;
      if (e instanceof LlmError) err = e;
      else {
        const isAbort = (e as any)?.name === "AbortError" || (e as any)?.name === "TimeoutError";
        err = new LlmError(isAbort ? "NVIDIA_TIMEOUT" : "NVIDIA_NETWORK",
          isAbort ? `NVIDIA request timed out after ${timeoutMs}ms (attempt ${attempt})` : `Network failure reaching ${base}: ${sanitizeMsg((e as Error)?.message ?? String(e))}`,
          { retriable: true });
      }
      if (err.retriable && attempt <= maxRetries) {
        await backoffDelay(attempt, err.retryAfterMs);
        continue; // bounded: attempt grows, maxRetries is capped at 5
      }
      nvidiaStats.calls += 1;
      nvidiaStats.lastStatus = "ERROR";
      nvidiaStats.lastErrorCode = err.code;
      nvidiaStats.lastHttpStatus = err.httpStatus;
      nvidiaStats.lastLatencyMs = Date.now() - t0;
      nvidiaStats.lastError = sanitizeMsg(err.message);
      nvidiaStats.lastAt = new Date().toISOString();
      throw err;
    }
  }
}

function callProvider(provider: Provider, system: string, user: string, maxTokensHint: number): Promise<string> {
  if (provider === "nvidia") return callNvidia(system, user, maxTokensHint);
  if (provider === "ollama") return callOllama(system, user);
  return callZai(system, user, maxTokensHint);
}

/** Extract the first JSON object from an LLM reply (strips markdown fences,
 *  prose around the object). Returns null when nothing parseable is found. */
function extractJson<T>(raw: string): T | null {
  try {
    const cleaned = raw.replace(/```json|```/g, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    return JSON.parse(cleaned.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

/** Detailed outcome of one LLM attempt — lets callers (the CEO chat, health)
 *  report WHY inference did not happen instead of silently degrading. */
export type LlmAttemptStatus = {
  ok: boolean;
  provider: Provider | null;
  code?: string;
  message?: string;
  breakerOpen?: boolean;
  budgetExhausted?: boolean;
  disabled?: boolean;
  at?: string;
};

/**
 * llmJson + honest status. Same budget/breaker semantics, but the caller can
 * distinguish: provider disabled (none) / budget exhausted / breaker open /
 * real provider error (code+message) from success. Never fabricates success.
 */
export async function llmJsonWithStatus<T>(
  session: { budgetLeft: number; callsUsed: number },
  system: string,
  user: string,
  opts: { maxChars?: number } = {},
): Promise<{ value: T | null; status: LlmAttemptStatus }> {
  if (session.budgetLeft <= 0) {
    return { value: null, status: { ok: false, provider: null, budgetExhausted: true, message: "session LLM call budget exhausted" } };
  }
  if (Date.now() < breaker.openUntil) {
    return { value: null, status: { ok: false, provider: null, breakerOpen: true, message: `circuit breaker open until ${new Date(breaker.openUntil).toISOString()} after repeated failures` } };
  }
  const provider = await getProvider();
  if (provider === "none") {
    return { value: null, status: { ok: false, provider, disabled: true, message: "LLM provider is 'none' (disabled by the operator)" } };
  }
  session.budgetLeft -= 1;
  session.callsUsed += 1;
  const sys = `${system}\n\nSTRICT OUTPUT RULES: respond with a single valid JSON object and nothing else. No markdown fences, no commentary. You may ONLY use facts present in the provided evidence; if evidence is insufficient, say so inside the JSON ("sufficient_evidence": false). Never invent numbers, prices, dates or events.`;
  try {
    const raw = await callProvider(provider, sys, user, opts.maxChars ?? 1200);
    const parsed = extractJson<T>(raw);
    if (!parsed) throw new LlmError("NOT_JSON", "provider reply contained no JSON object");
    breaker.failures = 0;
    breaker.successes += 1;
    lastAttempt.provider = provider;
    lastAttempt.ok = true;
    lastAttempt.code = null;
    lastAttempt.at = new Date().toISOString();
    return { value: parsed, status: { ok: true, provider, at: lastAttempt.at } };
  } catch (e) {
    const err = e instanceof LlmError ? e : new LlmError("LLM_UNKNOWN", sanitizeMsg((e as Error)?.message ?? String(e)));
    breaker.failures += 1;
    lastAttempt.provider = provider;
    lastAttempt.ok = false;
    lastAttempt.code = err.code;
    lastAttempt.at = new Date().toISOString();
    console.error(`[llm] ${provider} call failed: ${err.code}: ${sanitizeMsg(err.message)}`);
    if (breaker.failures >= 3) {
      breaker.openUntil = Date.now() + 10 * 60 * 1000; // 10-minute cooldown
      console.error("[llm] circuit breaker OPEN for 10 minutes");
    }
    return { value: null, status: { ok: false, provider, code: err.code, message: sanitizeMsg(err.message), at: lastAttempt.at } };
  }
}

/**
 * Run a strict-JSON LLM call. Returns parsed JSON or null (caller must fall back).
 * Budget: sessionBudget counts down; breaker opens after 3 consecutive failures.
 * Callers can distinguish LLM vs deterministic fallback by the null return —
 * every call site labels its output accordingly (source: LLM|TEMPLATE).
 */
export async function llmText(
  session: { budgetLeft: number; callsUsed: number },
  system: string,
  user: string,
  opts: { maxChars?: number } = {},
): Promise<string | null> {
  if (session.budgetLeft <= 0) return null;
  if (Date.now() < breaker.openUntil) return null;
  const provider = await getProvider();
  if (provider === "none") return null;
  session.budgetLeft -= 1;
  session.callsUsed += 1;
  try {
    const raw = await callProvider(provider, system, user, opts.maxChars ?? 1200);
    breaker.failures = 0;
    breaker.successes += 1;
    lastAttempt.provider = provider;
    lastAttempt.ok = true;
    lastAttempt.code = null;
    lastAttempt.at = new Date().toISOString();
    return raw;
  } catch (e) {
    const err = e instanceof LlmError ? e : new LlmError("LLM_UNKNOWN", sanitizeMsg((e as Error)?.message ?? String(e)));
    breaker.failures += 1;
    lastAttempt.provider = provider;
    lastAttempt.ok = false;
    lastAttempt.code = err.code;
    lastAttempt.at = new Date().toISOString();
    console.error(`[llm] ${provider} call failed: ${err.code}: ${sanitizeMsg(err.message)}`);
    if (breaker.failures >= 3) {
      breaker.openUntil = Date.now() + 10 * 60 * 1000;
      console.error("[llm] circuit breaker OPEN for 10 minutes");
    }
    return null;
  }
}

export async function llmJson<T>(
  session: { budgetLeft: number; callsUsed: number },
  system: string,
  user: string,
  opts: { maxChars?: number } = {},
): Promise<T | null> {
  if (session.budgetLeft <= 0) return null;
  if (Date.now() < breaker.openUntil) return null;
  const provider = await getProvider();
  if (provider === "none") return null;
  session.budgetLeft -= 1;
  session.callsUsed += 1;
  const sys = `${system}\n\nSTRICT OUTPUT RULES: respond with a single valid JSON object and nothing else. No markdown fences, no commentary. You may ONLY use facts present in the provided evidence; if evidence is insufficient, say so inside the JSON ("sufficient_evidence": false). Never invent numbers, prices, dates or events.`;
  try {
    const raw = await callProvider(provider, sys, user, opts.maxChars ?? 1200);
    const parsed = extractJson<T>(raw);
    if (!parsed) throw new LlmError("NOT_JSON", "provider reply contained no JSON object");
    breaker.failures = 0;
    breaker.successes += 1;
    lastAttempt.provider = provider;
    lastAttempt.ok = true;
    lastAttempt.code = null;
    lastAttempt.at = new Date().toISOString();
    return parsed;
  } catch (e) {
    const err = e instanceof LlmError ? e : new LlmError("LLM_UNKNOWN", sanitizeMsg((e as Error)?.message ?? String(e)));
    breaker.failures += 1;
    lastAttempt.provider = provider;
    lastAttempt.ok = false;
    lastAttempt.code = err.code;
    lastAttempt.at = new Date().toISOString();
    console.error(`[llm] ${provider} call failed: ${err.code}: ${sanitizeMsg(err.message)}`);
    if (breaker.failures >= 3) {
      breaker.openUntil = Date.now() + 10 * 60 * 1000; // 10-minute cooldown
      console.error("[llm] circuit breaker OPEN for 10 minutes");
    }
    return null;
  }
}

/** Real connectivity probe — makes an actual call through the selected (or
 *  given) provider and reports the honest result. Never fabricates success,
 *  never includes the API key. Does NOT change the persisted selection. */
export async function testLlm(override?: Provider): Promise<{
  ok: boolean; provider: Provider; model?: string; latencyMs: number; code?: string; detail?: string; sample?: string;
}> {
  let provider: Provider = "zai";
  if (override && (PROVIDERS as readonly string[]).includes(override)) provider = override;
  else provider = await getProvider();
  if (provider === "zai") {
    // An explicit operator test justifies an immediate re-init (bypasses the
    // 60 s cooldown) — e.g. right after ZAI_API_KEY was added to .env.
    resetZaiClient();
  }
  if (provider === "none") {
    return { ok: false, provider, latencyMs: 0, code: "PROVIDER_DISABLED", detail: "Provider is 'none' — the LLM layer is disabled by the operator." };
  }
  const model = provider === "nvidia" ? envStr("NVIDIA_MODEL", NVIDIA_DEFAULT_MODEL)
    : provider === "ollama" ? envStr("OLLAMA_MODEL", "llama3.1") : undefined;
  const t0 = Date.now();
  try {
    const raw = await callProvider(provider,
      "You are a connectivity probe for Project Alpha OS. Respond with a single valid JSON object and nothing else.",
      'Return exactly this JSON object (you may change the note): {"status":"ok","note":"connectivity verified"}',
      200);
    const parsed = extractJson<any>(raw);
    if (!parsed) throw new LlmError("NOT_JSON", "provider replied, but not with a JSON object");
    return { ok: true, provider, model, latencyMs: Date.now() - t0, sample: sanitizeMsg(raw.slice(0, 140)) };
  } catch (e) {
    const err = e instanceof LlmError ? e : new LlmError("LLM_UNKNOWN", sanitizeMsg((e as Error)?.message ?? String(e)));
    return { ok: false, provider, model, latencyMs: Date.now() - t0, code: err.code, detail: sanitizeMsg(err.message) };
  }
}

export function llmStatus() {
  return {
    breakerOpen: Date.now() < breaker.openUntil,
    openUntil: breaker.openUntil || null,
    consecutiveFailures: breaker.failures,
    successesSinceReset: breaker.successes,
    lastAttempt: { ...lastAttempt },
    providers: {
      nvidia: {
        label: "NVIDIA NIM",
        model: envStr("NVIDIA_MODEL", NVIDIA_DEFAULT_MODEL),
        baseUrl: envStr("NVIDIA_BASE_URL", NVIDIA_DEFAULT_BASE),
        configured: !!envStr("NVIDIA_API_KEY"), // boolean only — the key itself never leaves the server
        timeoutMs: envInt("NVIDIA_TIMEOUT_MS", 60_000, 1_000, 600_000),
        maxRetries: envInt("NVIDIA_MAX_RETRIES", 2, 0, 5),
        ...nvidiaStats,
      },
      zai: {
        label: "Z.ai GLM",
        sdkLoaded: !!zaiInstance,
        credentialSource: zaiSource, // env | config-file | none (never the key itself)
        // "configured" = credentials are PRESENT (env key set, or an init
        // attempt already succeeded via the config file). Functional state
        // is reported separately through lastStatus/lastError below.
        configured: zaiSource !== "none" || !!envStr("ZAI_API_KEY"),
        baseUrl: envStr("ZAI_BASE_URL", ZAI_DEFAULT_BASE),
        timeoutMs: envInt("ZAI_TIMEOUT_MS", 90_000, 5_000, 600_000),
        initError: zaiInitError,
        ...zaiStats,
      },
      ollama: {
        label: "Ollama (local)",
        url: envStr("OLLAMA_URL", "http://127.0.0.1:11434"),
        model: envStr("OLLAMA_MODEL", "llama3.1"),
        timeoutMs: envInt("OLLAMA_TIMEOUT_MS", 60_000, 1_000, 600_000),
      },
    },
  };
}
