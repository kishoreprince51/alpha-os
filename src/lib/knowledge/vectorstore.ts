import "server-only";

// Vector storage is OPTIONAL. Configure via env:
//   ALPHA_VECTOR_DB_URL  (e.g. http://localhost:6333 for Qdrant)
//   ALPHA_VECTOR_DB_KEY  (optional API key)
//   ALPHA_VECTOR_DB_COLLECTION (default "alpha_knowledge")
// If not configured, search falls back to in-process cosine over SQLite-stored embeddings.

export type VectorPoint = {
  id: string;
  vector: number[];
  payload: Record<string, any>;
};

export function vectorDbConfig() {
  const url = (process.env.ALPHA_VECTOR_DB_URL ?? "").trim();
  const key = (process.env.ALPHA_VECTOR_DB_KEY ?? "").trim();
  const collection = (process.env.ALPHA_VECTOR_DB_COLLECTION ?? "alpha_knowledge").trim();
  return { url, key, collection, enabled: url !== "" };
}

export async function vectorStatus() {
  const cfg = vectorDbConfig();
  if (!cfg.enabled) {
    return { enabled: false, url: cfg.url, collection: cfg.collection, state: "DISABLED", message: "Vector database disabled or not configured." };
  }
  try {
    const res = await fetch(`${cfg.url.replace(/\/$/, "")}/collections/${cfg.collection}`, {
      headers: cfg.key ? { "api-key": cfg.key } : {},
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 404) {
      return { enabled: true, url: cfg.url, collection: cfg.collection, state: "COLLECTION_MISSING", message: "Qdrant reachable; collection not created yet." };
    }
    if (!res.ok) return { enabled: true, url: cfg.url, collection: cfg.collection, state: "DEGRADED", message: `HTTP ${res.status}` };
    return { enabled: true, url: cfg.url, collection: cfg.collection, state: "READY", message: "Qdrant collection reachable." };
  } catch (e) {
    return { enabled: true, url: cfg.url, collection: cfg.collection, state: "UNAVAILABLE", message: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

async function qdrantEnsureCollection(dim: number) {
  const cfg = vectorDbConfig();
  if (!cfg.enabled) return false;
  try {
    const check = await fetch(`${cfg.url.replace(/\/$/, "")}/collections/${cfg.collection}`, {
      headers: cfg.key ? { "api-key": cfg.key } : {},
      signal: AbortSignal.timeout(5000),
    });
    if (check.ok) return true;
    const res = await fetch(`${cfg.url.replace(/\/$/, "")}/collections/${cfg.collection}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...(cfg.key ? { "api-key": cfg.key } : {}) },
      body: JSON.stringify({ vectors: { size: dim, distance: "Cosine" } }),
      signal: AbortSignal.timeout(10000),
    });
    return res.ok;
  } catch { return false; }
}

export async function upsertVectors(points: VectorPoint[]): Promise<{ ok: boolean; count: number; error?: string }> {
  const cfg = vectorDbConfig();
  if (!cfg.enabled || !points.length) return { ok: !cfg.enabled, count: 0 };
  const dim = points[0].vector.length;
  const ensured = await qdrantEnsureCollection(dim);
  if (!ensured) return { ok: false, count: 0, error: "could not ensure collection" };
  try {
    const res = await fetch(`${cfg.url.replace(/\/$/, "")}/collections/${cfg.collection}/points?wait=true`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...(cfg.key ? { "api-key": cfg.key } : {}) },
      body: JSON.stringify({ points: points.map((p) => ({ id: p.id, vector: p.vector, payload: p.payload })) }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) return { ok: false, count: 0, error: `HTTP ${res.status}` };
    return { ok: true, count: points.length };
  } catch (e) {
    return { ok: false, count: 0, error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

export async function searchVectors(vector: number[], topK: number, filter?: Record<string, any>): Promise<{ id: string; score: number; payload: any }[]> {
  const cfg = vectorDbConfig();
  if (!cfg.enabled) return [];
  try {
    const body: any = { vector, limit: topK, with_payload: true };
    if (filter && Object.keys(filter).length) {
      // Qdrant filter: must match
      const must: any[] = [];
      for (const [k, v] of Object.entries(filter)) {
        must.push({ key: k, match: { value: v } });
      }
      body.filter = { must };
    }
    const res = await fetch(`${cfg.url.replace(/\/$/, "")}/collections/${cfg.collection}/points/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(cfg.key ? { "api-key": cfg.key } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return [];
    const json: any = await res.json().catch(() => null);
    const pts = json?.result ?? [];
    return pts.map((p: any) => ({ id: String(p.id), score: Number(p.score ?? 0), payload: p.payload ?? {} }));
  } catch { return []; }
}

export async function deleteVectors(ids: string[]): Promise<void> {
  const cfg = vectorDbConfig();
  if (!cfg.enabled || !ids.length) return;
  try {
    await fetch(`${cfg.url.replace(/\/$/, "")}/collections/${cfg.collection}/points/delete?wait=true`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(cfg.key ? { "api-key": cfg.key } : {}) },
      body: JSON.stringify({ points: ids }),
      signal: AbortSignal.timeout(15000),
    });
  } catch { /* ignore */ }
}
