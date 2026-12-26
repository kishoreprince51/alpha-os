import "server-only";

/**
 * Local-first embedding provider abstraction.
 *
 * Providers:
 *  - local  (default, zero cost, no network): deterministic feature-hashing
 *           embedding over stemmed word tokens, bigrams and character trigrams
 *           with a small domain synonym normaliser. It is a real, reproducible
 *           lexical-semantic model ("local-hash-v1"), not a neural model, and
 *           is always labelled as such in stored metadata.
 *  - ollama (optional local neural model through Ollama HTTP API):
 *           POST /api/embed (fallback /api/embeddings per text).
 *  - openai (optional OpenAI-compatible /embeddings endpoint, e.g. a local
 *           llama.cpp server; no paid provider is required or bundled).
 *  - disabled (explicit keyword-only mode).
 *
 * A failure NEVER produces invented vectors: embedTextsStrict returns
 * { ok: false, code } and callers must stop ingestion or report the failure.
 */

export type EmbeddingProvider = "local" | "ollama" | "openai" | "disabled";

export type EmbeddingConfig = {
  enabled: boolean;
  provider: EmbeddingProvider;
  url: string;
  model: string;
  version: string;
  dimension: number;
  batchSize: number;
  retries: number;
  timeoutMs: number;
};

const LOCAL_MODEL = "local-hash-v1";
const LOCAL_DIM = 384;

function envStr(key: string, fallback: string): string {
  const v = (process.env[key] ?? "").trim();
  return v === "" ? fallback : v;
}

function envInt(key: string, fallback: number, min: number, max: number): number {
  const n = Number(process.env[key]);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

export function embeddingConfig(): EmbeddingConfig {
  const flag = (process.env.ALPHA_EMBEDDING_ENABLED ?? "").trim().toLowerCase();
  const url = (process.env.ALPHA_EMBEDDING_URL ?? process.env.OLLAMA_URL ?? "").trim();
  const rawProvider = (process.env.ALPHA_EMBEDDING_PROVIDER ?? "").trim().toLowerCase();

  let provider: EmbeddingProvider;
  if (rawProvider === "local" || rawProvider === "ollama" || rawProvider === "openai" || rawProvider === "disabled") {
    provider = rawProvider;
  } else if (flag === "false") {
    provider = "disabled";
  } else if (flag === "true" && url) {
    provider = /11434|ollama/i.test(url) ? "ollama" : "openai";
  } else {
    provider = "local";
  }
  if (flag === "false" && !rawProvider) provider = "disabled";

  const defaultModel = provider === "ollama" ? "qwen3-embedding:0.6b" : provider === "openai" ? "bge-small-en-v1.5" : LOCAL_MODEL;
  const defaultDim = provider === "ollama" ? 1024 : LOCAL_DIM;
  const model = envStr("ALPHA_EMBEDDING_MODEL", defaultModel);
  const dim = envInt("ALPHA_EMBEDDING_DIM", defaultDim, 8, 8192);
  const version = envStr("ALPHA_EMBEDDING_VERSION", provider === "local" ? "2" : model);
  const enabled = provider !== "disabled";

  return {
    enabled,
    provider,
    url,
    model,
    version,
    dimension: dim,
    batchSize: envInt("ALPHA_EMBEDDING_BATCH", 16, 1, 128),
    retries: envInt("ALPHA_EMBEDDING_RETRIES", 2, 0, 5),
    timeoutMs: envInt("ALPHA_EMBEDDING_TIMEOUT_MS", 30_000, 1_000, 120_000),
  };
}

/** Stable identity of the embedding model + vector dimension. Stored with every chunk. */
export function embeddingFingerprint(cfg: EmbeddingConfig = embeddingConfig()): string {
  return `${cfg.provider}:${cfg.model}:${cfg.dimension}:${cfg.version}`;
}

/* ─────────────────────────── local deterministic model ─────────────────────────── */

const STOP = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "is", "are", "was", "were",
  "be", "been", "with", "by", "at", "from", "as", "that", "this", "it", "its", "we", "our",
  "you", "your", "they", "their", "what", "which", "how", "why", "when", "where", "do",
  "does", "did", "can", "could", "should", "would", "will", "about", "into", "than", "then",
]);

const SYNONYM_GROUPS: string[][] = [
  ["loss", "losses", "drawdown", "decline", "fall", "drop", "downside", "damage"],
  ["risk", "risks", "exposure", "danger", "hazard", "protect", "protection", "safe", "safety", "guard", "hedge"],
  ["rule", "rules", "policy", "policies", "guideline", "guidelines", "governance", "constitution", "regulation"],
  ["profit", "profits", "gain", "gains", "return", "returns", "earning", "earnings", "income", "reward"],
  ["stock", "stocks", "equity", "equities", "share", "shares", "scrip", "instrument", "security"],
  ["price", "prices", "quote", "quotes", "ltp", "level", "valuation"],
  ["buy", "buying", "long", "entry", "enter", "purchase"],
  ["sell", "selling", "short", "exit", "close", "square"],
  ["strategy", "strategies", "system", "setup", "playbook", "model"],
  ["backtest", "backtesting", "simulation", "historical", "replay", "test"],
  ["momentum", "trend", "trending", "breakout", "breakouts", "rally"],
  ["volatility", "volatile", "swing", "range", "fluctuation", "atr"],
  ["position", "positions", "size", "sizing", "quantity", "qty", "allocation"],
  ["order", "orders", "trade", "trades", "trading", "execution", "fill"],
  ["capital", "budget", "funds", "money", "balance", "cash", "allocation"],
  ["journal", "log", "record", "records", "diary", "notes", "report", "reports"],
  ["market", "markets", "nifty", "sensex", "index", "exchange", "bourse"],
  ["stop", "stoploss", "exit", "floor"],
  ["indicator", "indicators", "signal", "signals", "oscillator", "rsi", "macd"],
  ["portfolio", "holdings", "book", "exposure"],
  ["document", "documents", "doc", "file", "files", "paper", "research", "knowledge"],
  ["decision", "decisions", "resolution", "verdict", "call"],
  ["agent", "agents", "ceo", "manager", "department", "team"],
];

const SYNONYM: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const group of SYNONYM_GROUPS) {
    const canonical = group[0];
    for (const w of group) m.set(w, canonical);
  }
  return m;
})();

/** Light, deterministic English stemmer — sufficient for retrieval recall. */
export function lightStem(w: string): string {
  let s = w;
  if (s.length > 5 && s.endsWith("ies")) s = s.slice(0, -3) + "y";
  else if (s.length > 5 && s.endsWith("ing")) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith("ed")) s = s.slice(0, -2);
  else if (s.length > 4 && s.endsWith("es")) s = s.slice(0, -2);
  else if (s.length > 3 && s.endsWith("s") && !s.endsWith("ss")) s = s.slice(0, -1);
  if (s.length > 4 && s.endsWith("e")) s = s.slice(0, -1);
  return s;
}

function fnv1a(str: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function addFeature(acc: Float64Array, feature: string, weight: number, dim: number) {
  const h = fnv1a(feature);
  const idx = h % dim;
  const sign = (h & 0x80000000) !== 0 ? -1 : 1;
  acc[idx] += sign * weight;
}

/** Deterministic local embedding for one text. Exported for tests. */
export function embedLocalOne(text: string, dim = LOCAL_DIM): number[] {
  const acc = new Float64Array(dim);
  const raw = String(text ?? "").toLowerCase().replace(/[^a-z0-9₹.%\s-]/g, " ");
  const tokens = raw.split(/\s+/).filter((t) => t.length >= 2 && t !== "-");
  const norm: string[] = [];
  for (const t of tokens) {
    if (STOP.has(t)) continue;
    const base = t.replace(/^[-.]+|[-.]+$/g, "");
    if (!base) continue;
    const stem = lightStem(base);
    normalizedPush(norm, stem);
    const syn = SYNONYM.get(stem) ?? SYNONYM.get(base);
    if (syn) normalizedPush(norm, lightStem(syn));
    // char trigrams inside tokens give fuzzy/partial-word tolerance
    if (stem.length >= 4) {
      for (let i = 0; i + 3 <= stem.length; i++) addFeature(acc, `c3:${stem.slice(i, i + 3)}`, 0.28, dim);
    }
  }
  for (let i = 0; i < norm.length; i++) {
    addFeature(acc, `w:${norm[i]}`, 1.0, dim);
    if (i + 1 < norm.length) addFeature(acc, `b:${norm[i]}_${norm[i + 1]}`, 0.45, dim);
  }
  // L2 normalise
  let n = 0;
  for (let i = 0; i < dim; i++) n += acc[i] * acc[i];
  const denom = Math.sqrt(n) || 1;
  const out = new Array<number>(dim);
  for (let i = 0; i < dim; i++) out[i] = Number((acc[i] / denom).toFixed(6));
  return out;
}

function normalizedPush(arr: string[], v: string) {
  if (v && v.length >= 2) arr.push(v);
}

/** Query expansion tokens for keyword search (stemmed + domain synonyms). */
export function queryTokens(query: string, max = 14): string[] {
  const raw = String(query ?? "").toLowerCase().replace(/[^a-z0-9\s-]/g, " ");
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (t: string) => { if (t.length >= 2 && !seen.has(t) && out.length < max) { seen.add(t); out.push(t); } };
  for (const t of raw.split(/\s+/)) {
    if (!t || STOP.has(t)) continue;
    const base = t.replace(/^[-]+|[-]+$/g, "");
    if (!base) continue;
    const stem = lightStem(base);
    push(stem);
    const syn = SYNONYM.get(stem) ?? SYNONYM.get(base);
    if (syn) { push(lightStem(syn)); push(syn); }
  }
  return out;
}

/* ─────────────────────────── remote local providers ─────────────────────────── */

function normalizeUrl(base: string, path: string): string {
  const b = base.replace(/\/$/, "");
  if (b.endsWith(path)) return b;
  return `${b}${path}`;
}

function validVector(v: unknown): v is number[] {
  return Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "number" && Number.isFinite(x));
}

async function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }

async function embedOllama(cfg: EmbeddingConfig, texts: string[]): Promise<EmbedResult> {
  const url = cfg.url || "http://127.0.0.1:11434";
  let lastErr = "";
  for (let attempt = 0; attempt <= cfg.retries; attempt++) {
    try {
      if (attempt > 0) await sleep(200 * 2 ** (attempt - 1));
      const res = await fetch(normalizeUrl(url, "/api/embed"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: cfg.model, input: texts }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      if (res.ok) {
        const json: any = await res.json().catch(() => null);
        const arr = json?.embeddings;
        if (Array.isArray(arr) && arr.length === texts.length && arr.every(validVector)) {
          return validateDimensions(cfg, arr as number[][]);
        }
        lastErr = "OLLAMA_BAD_RESPONSE";
        continue;
      }
      if (res.status === 404) {
        // Model missing on Ollama — report distinctly, do not retry blindly.
        return { ok: false, code: "MODEL_UNAVAILABLE", error: `Ollama model ${cfg.model} unavailable (HTTP 404)` };
      }
      lastErr = `OLLAMA_HTTP_${res.status}`;
    } catch (e) {
      lastErr = String((e as Error)?.message ?? e).slice(0, 200);
    }
  }
  // Legacy per-text /api/embeddings fallback (also local Ollama).
  try {
    const out: number[][] = [];
    for (const t of texts) {
      const res = await fetch(normalizeUrl(url, "/api/embeddings"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: cfg.model, prompt: t }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      if (!res.ok) return { ok: false, code: "EMBEDDING_FAILED", error: `Ollama HTTP ${res.status}: ${lastErr}` };
      const json: any = await res.json().catch(() => null);
      const vec = json?.embedding;
      if (!validVector(vec)) return { ok: false, code: "EMBEDDING_FAILED", error: "Ollama returned malformed embedding" };
      out.push(vec);
    }
    return validateDimensions(cfg, out);
  } catch (e) {
    return { ok: false, code: "EMBEDDING_FAILED", error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

async function embedOpenAi(cfg: EmbeddingConfig, texts: string[]): Promise<EmbedResult> {
  const url = cfg.url;
  if (!url) return { ok: false, code: "EMBEDDING_NOT_CONFIGURED", error: "ALPHA_EMBEDDING_URL is not set" };
  let lastErr = "";
  for (let attempt = 0; attempt <= cfg.retries; attempt++) {
    try {
      if (attempt > 0) await sleep(200 * 2 ** (attempt - 1));
      const res = await fetch(normalizeUrl(url, "/embeddings"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: cfg.model, input: texts }),
        signal: AbortSignal.timeout(cfg.timeoutMs),
      });
      if (!res.ok) { lastErr = `HTTP_${res.status}`; continue; }
      const json: any = await res.json().catch(() => null);
      const data = json?.data;
      if (!Array.isArray(data) || data.length !== texts.length) { lastErr = "BAD_RESPONSE"; continue; }
      const vecs = data.map((d: any) => d?.embedding);
      if (!vecs.every(validVector)) { lastErr = "BAD_VECTOR"; continue; }
      return validateDimensions(cfg, vecs as number[][]);
    } catch (e) {
      lastErr = String((e as Error)?.message ?? e).slice(0, 200);
    }
  }
  return { ok: false, code: "EMBEDDING_FAILED", error: `Embedding endpoint failed: ${lastErr}` };
}

export type EmbedResult =
  | { ok: true; embeddings: number[][]; model: string; version: string; dimension: number; provider: EmbeddingProvider }
  | { ok: false; code: string; error: string };

function validateDimensions(cfg: EmbeddingConfig, vecs: number[][]): EmbedResult {
  const dim = vecs[0]?.length ?? 0;
  for (const v of vecs) {
    if (!validVector(v)) return { ok: false, code: "INVALID_VECTOR", error: "Embedding contains a non-finite value" };
    if (v.length !== dim) return { ok: false, code: "EMBEDDING_DIMENSION_MISMATCH", error: `Mixed dimensions ${v.length} vs ${dim}` };
    if (v.length !== cfg.dimension) {
      return {
        ok: false,
        code: "EMBEDDING_DIMENSION_MISMATCH",
        error: `Model ${cfg.model} returned dimension ${v.length}, configuration expects ${cfg.dimension}. Set ALPHA_EMBEDDING_DIM=${v.length} or use a matching model.`,
      };
    }
  }
  return { ok: true, embeddings: vecs, model: cfg.model, version: cfg.version, dimension: dim, provider: cfg.provider };
}

/** Strict embedding: never fabricates vectors. Use this in ingestion/retrieval. */
export async function embedTextsStrict(texts: string[]): Promise<EmbedResult> {
  const cfg = embeddingConfig();
  const clean = texts.map((t) => String(t ?? "").replace(/\u0000/g, "").trim().slice(0, 8000));
  if (!clean.length) {
    return { ok: false, code: "EMPTY_INPUT", error: "No text supplied for embedding" };
  }
  if (!cfg.enabled || cfg.provider === "disabled") {
    return { ok: false, code: "EMBEDDING_DISABLED", error: "Embedding provider is disabled" };
  }
  if (cfg.provider === "local") {
    try {
      const out = clean.map((t) => embedLocalOne(t, cfg.dimension));
      return { ok: true, embeddings: out, model: cfg.model, version: cfg.version, dimension: cfg.dimension, provider: "local" };
    } catch (e) {
      return { ok: false, code: "EMBEDDING_FAILED", error: String((e as Error)?.message ?? e).slice(0, 200) };
    }
  }
  // Batch remote providers; any failed batch fails the whole call (no partial/fake results).
  const out: number[][] = [];
  for (let i = 0; i < clean.length; i += cfg.batchSize) {
    const slice = clean.slice(i, i + cfg.batchSize);
    const r = cfg.provider === "ollama" ? await embedOllama(cfg, slice) : await embedOpenAi(cfg, slice);
    if (!r.ok) return r;
    out.push(...r.embeddings);
  }
  return {
    ok: true,
    embeddings: out,
    model: cfg.model,
    version: cfg.version,
    dimension: out[0]?.length ?? cfg.dimension,
    provider: cfg.provider,
  };
}

/** Backward-compatible wrapper: returns vectors or null (never throws, never fakes). */
export async function embedTexts(texts: string[]): Promise<number[][] | null> {
  if (!texts.length) return null;
  const r = await embedTextsStrict(texts);
  return r.ok ? r.embeddings : null;
}

export type EmbeddingStatus = {
  enabled: boolean;
  provider: EmbeddingProvider;
  url: string;
  model: string;
  version: string;
  dimension: number;
  state: "ONLINE" | "OFFLINE" | "DEGRADED" | "MODEL_UNAVAILABLE" | "DISABLED" | "UNKNOWN";
  message: string;
  fingerprint: string;
};

export async function embeddingStatus(): Promise<EmbeddingStatus> {
  const cfg = embeddingConfig();
  const base = {
    enabled: cfg.enabled,
    provider: cfg.provider,
    url: cfg.provider === "local" ? "in-process" : cfg.url,
    model: cfg.model,
    version: cfg.version,
    dimension: cfg.dimension,
    fingerprint: embeddingFingerprint(cfg),
  };
  if (!cfg.enabled || cfg.provider === "disabled") {
    return { ...base, state: "DISABLED", message: "Embedding provider disabled (keyword-only mode)." };
  }
  if (cfg.provider === "local") {
    return { ...base, state: "ONLINE", message: `Local deterministic model ${cfg.model} (dim ${cfg.dimension}).` };
  }
  if (cfg.provider === "ollama") {
    const url = cfg.url || "http://127.0.0.1:11434";
    try {
      const res = await fetch(normalizeUrl(url, "/api/tags"), { signal: AbortSignal.timeout(4000) });
      if (!res.ok) return { ...base, state: "DEGRADED", message: `Ollama HTTP ${res.status}` };
      const json: any = await res.json().catch(() => null);
      const models: string[] = (json?.models ?? []).map((m: any) => String(m?.name ?? m?.model ?? ""));
      const found = models.some((m) => m === cfg.model || m.startsWith(cfg.model + ":") || m.split(":")[0] === cfg.model.split(":")[0]);
      if (!found) {
        return { ...base, state: "MODEL_UNAVAILABLE", message: `Ollama is reachable but model "${cfg.model}" is not installed.` };
      }
      return { ...base, state: "ONLINE", message: `Ollama model ${cfg.model} reachable.` };
    } catch (e) {
      return { ...base, state: "OFFLINE", message: String((e as Error)?.message ?? e).slice(0, 200) };
    }
  }
  // openai-compatible
  if (!cfg.url) return { ...base, state: "OFFLINE", message: "ALPHA_EMBEDDING_URL is not configured." };
  try {
    const r = await embedOpenAi(cfg, ["health check"]);
    if (r.ok) return { ...base, state: "ONLINE", message: "Embedding endpoint reachable." };
    if (r.code === "EMBEDDING_DIMENSION_MISMATCH") return { ...base, state: "DEGRADED", message: r.error };
    return { ...base, state: "OFFLINE", message: r.error };
  } catch (e) {
    return { ...base, state: "OFFLINE", message: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

export function cosine(a: number[], b: number[]): number {
  if (!a?.length || !b?.length || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom === 0) return 0;
  return dot / denom;
}
