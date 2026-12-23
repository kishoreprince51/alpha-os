import "server-only";

// Embedding generation is INDEPENDENT of Rizzo Flow / ADIE.
// Configure via env: ALPHA_EMBEDDING_URL (OpenAI-compatible /embeddings or Ollama /api/embeddings),
// ALPHA_EMBEDDING_MODEL (label only), ALPHA_EMBEDDING_ENABLED ("true"/"false").

export type EmbeddingConfig = {
  enabled: boolean;
  url: string;
  model: string;
  dimension: number;
};

export function embeddingConfig(): EmbeddingConfig {
  const enabledFlag = (process.env.ALPHA_EMBEDDING_ENABLED ?? "").trim().toLowerCase();
  const url = (process.env.ALPHA_EMBEDDING_URL ?? "").trim();
  const model = (process.env.ALPHA_EMBEDDING_MODEL ?? "bge-small-en-v1.5").trim();
  const dim = Number(process.env.ALPHA_EMBEDDING_DIM ?? 384);
  const enabled = enabledFlag === "true" || (enabledFlag === "" && url !== "");
  return { enabled, url, model, dimension: Number.isFinite(dim) && dim > 0 ? dim : 384 };
}

export async function embeddingStatus() {
  const cfg = embeddingConfig();
  if (!cfg.enabled || !cfg.url) {
    return { enabled: false, url: cfg.url, model: cfg.model, dimension: cfg.dimension, state: "DISABLED", message: "Embedding service disabled or not configured." };
  }
  try {
    const res = await fetch(normalizeUrl(cfg.url, "/embeddings"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: ["health check"], model: cfg.model }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      // Try Ollama-style endpoint
      const res2 = await fetch(normalizeUrl(cfg.url, "/api/embeddings"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "health check", model: cfg.model }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res2.ok) return { enabled: cfg.enabled, url: cfg.url, model: cfg.model, dimension: cfg.dimension, state: "DEGRADED", message: `HTTP ${res.status}` };
      return { enabled: true, url: cfg.url, model: cfg.model, dimension: cfg.dimension, state: "READY", message: "Ollama-style endpoint reachable." };
    }
    return { enabled: true, url: cfg.url, model: cfg.model, dimension: cfg.dimension, state: "READY", message: "Embedding endpoint reachable." };
  } catch (e) {
    return { enabled: cfg.enabled, url: cfg.url, model: cfg.model, dimension: cfg.dimension, state: "UNAVAILABLE", message: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

function normalizeUrl(base: string, path: string): string {
  const b = base.replace(/\/$/, "");
  if (b.endsWith(path)) return b;
  return `${b}${path}`;
}

// Returns embeddings (array of number[]) or null if unavailable. Never throws.
export async function embedTexts(texts: string[]): Promise<number[][] | null> {
  const cfg = embeddingConfig();
  if (!cfg.enabled || !cfg.url || !texts.length) return null;
  const clean = texts.map((t) => String(t ?? "").slice(0, 4000));
  // Try OpenAI-compatible first
  try {
    const res = await fetch(normalizeUrl(cfg.url, "/embeddings"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: clean, model: cfg.model }),
      signal: AbortSignal.timeout(30000),
    });
    if (res.ok) {
      const json: any = await res.json().catch(() => null);
      const data = json?.data;
      if (Array.isArray(data) && data.length === clean.length) {
        const out = data.map((d: any) => (Array.isArray(d?.embedding) ? d.embedding.map(Number) : null));
        if (out.every((e) => Array.isArray(e))) return out as number[][];
      }
    }
  } catch { /* fall through */ }
  // Try Ollama-style per-text
  try {
    const out: number[][] = [];
    for (const t of clean) {
      const res = await fetch(normalizeUrl(cfg.url, "/api/embeddings"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: t, model: cfg.model }),
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) return null;
      const json: any = await res.json().catch(() => null);
      if (!Array.isArray(json?.embedding)) return null;
      out.push(json.embedding.map(Number));
    }
    if (out.length === clean.length) return out;
  } catch { /* unavailable */ }
  return null;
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
