import "server-only";
import { db } from "@/lib/db";
import { cosine } from "./embeddings";

/**
 * Provider-independent vector storage interface.
 *
 * Primary backend (default): "sqlite" — persistent vectors in the local
 *   SQLite database (VectorCollection + VectorRecord). No extra service, works
 *   on Windows, ₹0 cost, survives restarts and is included in DB backups.
 * Alternative backend: "qdrant" — selected explicitly with
 *   ALPHA_VECTOR_PROVIDER=qdrant (or legacy ALPHA_VECTOR_DB_URL) for larger
 *   deployments. Failures are reported as errors; there is NO silent switch
 *   from the configured backend to another backend.
 */

export type VectorProvider = "sqlite" | "qdrant";

export type VectorDBConfig = {
  provider: VectorProvider;
  url: string;
  key: string;
  collection: string;
  enabled: boolean;
};

export function vectorDbConfig(): VectorDBConfig {
  const raw = (process.env.ALPHA_VECTOR_PROVIDER ?? "").trim().toLowerCase();
  const url = (process.env.ALPHA_VECTOR_DB_URL ?? "").trim();
  const key = (process.env.ALPHA_VECTOR_DB_KEY ?? "").trim();
  const collection = (process.env.ALPHA_VECTOR_DB_COLLECTION ?? "alpha_knowledge").trim() || "alpha_knowledge";
  let provider: VectorProvider;
  if (raw === "qdrant") provider = "qdrant";
  else if (raw === "sqlite") provider = "sqlite";
  else provider = url !== "" ? "qdrant" : "sqlite";
  return { provider, url, key, collection, enabled: true };
}

export type VectorPoint = {
  id: string;
  vector: number[];
  payload: Record<string, any>;
  documentId?: string;
  namespace?: string;
  model?: string;
  version?: string;
};

export type VectorSearchHit = { id: string; score: number; payload: Record<string, any> };

export type VectorFilter = Record<string, string | string[] | number | boolean | null | undefined>;

export type VectorState = "ONLINE" | "OFFLINE" | "DEGRADED" | "INDEX_ERROR" | "UNKNOWN";

export type VectorStatus = {
  provider: VectorProvider;
  enabled: boolean;
  url: string;
  collection: string;
  state: VectorState;
  message: string;
  dimensions: number | null;
  pointCount: number;
  indexVersion: number | null;
  embeddingModel: string | null;
  lastError: string | null;
  collections: Array<{
    name: string; provider: string; dimensions: number; pointCount: number;
    indexVersion: number; embeddingModel: string; embeddingVersion: string;
    status: string; lastError: string | null;
  }>;
};

function qdrantBase(cfg: VectorDBConfig) { return cfg.url.replace(/\/$/, ""); }
function qdrantHeaders(cfg: VectorDBConfig, json = false): Record<string, string> {
  return { ...(json ? { "Content-Type": "application/json" } : {}), ...(cfg.key ? { "api-key": cfg.key } : {}) };
}

function validateVector(v: number[], expectedDim: number): string | null {
  if (!Array.isArray(v) || v.length === 0) return "EMPTY_VECTOR";
  if (v.length !== expectedDim) return `VECTOR_DIMENSION_MISMATCH (${v.length} != ${expectedDim})`;
  if (!v.every((x) => typeof x === "number" && Number.isFinite(x))) return "NON_FINITE_VECTOR";
  return null;
}

/** Create or verify the vector collection metadata row. */
export async function ensureVectorCollection(input: {
  dimensions: number;
  embeddingModel?: string;
  embeddingVersion?: string;
  provider?: VectorProvider;
  name?: string;
}): Promise<{ ok: boolean; error?: string; collection?: any }> {
  const cfg = vectorDbConfig();
  const provider = input.provider ?? cfg.provider;
  const name = input.name ?? cfg.collection;
  if (!Number.isFinite(input.dimensions) || input.dimensions <= 0) {
    return { ok: false, error: "INVALID_DIMENSIONS" };
  }
  let existing = await (db as any).vectorCollection.findUnique({ where: { name } }).catch(() => null);
  if (existing) {
    if (existing.provider !== provider) {
      return { ok: false, error: `VECTOR_PROVIDER_MISMATCH: collection ${name} is ${existing.provider}, configured ${provider}` };
    }
    if (existing.dimensions !== input.dimensions) {
      return { ok: false, error: `VECTOR_DIMENSION_MISMATCH: collection ${name} has ${existing.dimensions} dims, embedding model produces ${input.dimensions}. Re-embed the collection before switching models.` };
    }
    if (provider === "qdrant") {
      const res = await qdrantEnsureCollection(cfg, input.dimensions, name);
      if (!res.ok) {
        await (db as any).vectorCollection.update({ where: { name }, data: { status: "OFFLINE", lastError: res.error ?? "unreachable", lastHealthAt: new Date() } }).catch(() => {});
        return { ok: false, error: res.error ?? "VECTOR_BACKEND_UNAVAILABLE" };
      }
    }
    return { ok: true, collection: existing };
  }
  if (provider === "qdrant") {
    const res = await qdrantEnsureCollection(cfg, input.dimensions, name);
    if (!res.ok) return { ok: false, error: res.error ?? "VECTOR_BACKEND_UNAVAILABLE" };
  }
  existing = await (db as any).vectorCollection.create({
    data: {
      name,
      provider,
      dimensions: input.dimensions,
      distance: "cosine",
      embeddingModel: input.embeddingModel ?? "",
      embeddingVersion: input.embeddingVersion ?? "",
      indexVersion: 1,
      pointCount: 0,
      status: "ONLINE",
      lastHealthAt: new Date(),
    },
  });
  return { ok: true, collection: existing };
}

async function refreshCollectionCounts(name: string, provider: VectorProvider) {
  const count = provider === "sqlite"
    ? await db.vectorRecord.count({ where: { collection: name } }).catch(() => 0)
    : await qdrantCount(vectorDbConfig(), name).catch(() => 0);
  await (db as any).vectorCollection.update({
    where: { name },
    data: { pointCount: count, status: "ONLINE", lastError: null, lastHealthAt: new Date() },
  }).catch(() => {});
}

async function qdrantEnsureCollection(cfg: VectorDBConfig, dim: number, name: string): Promise<{ ok: boolean; error?: string }> {
  if (!cfg.url) return { ok: false, error: "ALPHA_VECTOR_DB_URL is not configured for qdrant" };
  try {
    const check = await fetch(`${qdrantBase(cfg)}/collections/${encodeURIComponent(name)}`, {
      headers: qdrantHeaders(cfg), signal: AbortSignal.timeout(5000),
    });
    if (check.ok) return { ok: true };
    if (check.status !== 404) return { ok: false, error: `QDRANT_HTTP_${check.status}` };
    const res = await fetch(`${qdrantBase(cfg)}/collections/${encodeURIComponent(name)}`, {
      method: "PUT",
      headers: qdrantHeaders(cfg, true),
      body: JSON.stringify({ vectors: { size: dim, distance: "Cosine" } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return { ok: false, error: `QDRANT_CREATE_FAILED_HTTP_${res.status}` };
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `QDRANT_UNREACHABLE: ${String((e as Error)?.message ?? e).slice(0, 160)}` };
  }
}

async function qdrantCount(cfg: VectorDBConfig, name: string): Promise<number> {
  const res = await fetch(`${qdrantBase(cfg)}/collections/${encodeURIComponent(name)}`, {
    headers: qdrantHeaders(cfg), signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`QDRANT_HTTP_${res.status}`);
  const json: any = await res.json().catch(() => null);
  return Number(json?.result?.points_count ?? json?.result?.vectors_count ?? 0);
}

export async function vectorStatus(): Promise<VectorStatus> {
  const cfg = vectorDbConfig();
  const collections = await (db as any).vectorCollection.findMany({ orderBy: { name: "asc" } }).catch(() => []);
  const current = collections.find((c: any) => c.name === cfg.collection) ?? null;
  const mapCols = (rows: any[]) => rows.map((c: any) => ({
    name: c.name, provider: c.provider, dimensions: c.dimensions, pointCount: c.pointCount,
    indexVersion: c.indexVersion, embeddingModel: c.embeddingModel, embeddingVersion: c.embeddingVersion,
    status: c.status, lastError: c.lastError ?? null,
  }));

  if (cfg.provider === "sqlite") {
    const sqliteCount = current
      ? await db.vectorRecord.count({ where: { collection: cfg.collection } }).catch(() => 0)
      : collections.reduce((a: number, c: any) => a + (c.provider === "sqlite" ? db.vectorRecord ? 0 : 0 : 0), 0);
    const count = current ? sqliteCount : 0;
    const state: VectorState = "ONLINE";
    return {
      provider: "sqlite",
      enabled: true,
      url: "local-sqlite",
      collection: cfg.collection,
      state,
      message: current
        ? `SQLite vector store online (${count} vectors, dim ${current.dimensions}).`
        : "SQLite vector store ready; collection will be created on first ingest.",
      dimensions: current?.dimensions ?? null,
      pointCount: count,
      indexVersion: current?.indexVersion ?? null,
      embeddingModel: current?.embeddingModel ?? null,
      lastError: current?.lastError ?? null,
      collections: mapCols(collections),
    };
  }

  // qdrant: never silently report ready if unreachable
  if (!cfg.url) {
    return {
      provider: "qdrant", enabled: true, url: "", collection: cfg.collection, state: "OFFLINE",
      message: "ALPHA_VECTOR_PROVIDER=qdrant requires ALPHA_VECTOR_DB_URL.",
      dimensions: current?.dimensions ?? null, pointCount: 0, indexVersion: current?.indexVersion ?? null,
      embeddingModel: current?.embeddingModel ?? null, lastError: "QDRANT_URL_MISSING", collections: mapCols(collections),
    };
  }
  try {
    const res = await fetch(`${qdrantBase(cfg)}/collections/${encodeURIComponent(cfg.collection)}`, {
      headers: qdrantHeaders(cfg), signal: AbortSignal.timeout(5000),
    });
    if (res.status === 404) {
      return {
        provider: "qdrant", enabled: true, url: cfg.url, collection: cfg.collection, state: "ONLINE",
        message: "Qdrant reachable; collection not created yet.",
        dimensions: current?.dimensions ?? null, pointCount: 0, indexVersion: current?.indexVersion ?? null,
        embeddingModel: current?.embeddingModel ?? null, lastError: null, collections: mapCols(collections),
      };
    }
    if (!res.ok) throw new Error(`QDRANT_HTTP_${res.status}`);
    const json: any = await res.json().catch(() => null);
    const points = Number(json?.result?.points_count ?? 0);
    return {
      provider: "qdrant", enabled: true, url: cfg.url, collection: cfg.collection, state: "ONLINE",
      message: `Qdrant collection online (${points} vectors).`,
      dimensions: current?.dimensions ?? (Number(json?.result?.config?.params?.vectors?.size ?? 0) || null),
      pointCount: points, indexVersion: current?.indexVersion ?? null,
      embeddingModel: current?.embeddingModel ?? null, lastError: null, collections: mapCols(collections),
    };
  } catch (e) {
    const err = String((e as Error)?.message ?? e).slice(0, 200);
    return {
      provider: "qdrant", enabled: true, url: cfg.url, collection: cfg.collection, state: "OFFLINE",
      message: `Qdrant unreachable: ${err}`,
      dimensions: current?.dimensions ?? null, pointCount: 0, indexVersion: current?.indexVersion ?? null,
      embeddingModel: current?.embeddingModel ?? null, lastError: err, collections: mapCols(collections),
    };
  }
}

export async function upsertVectors(points: VectorPoint[]): Promise<{ ok: boolean; count: number; error?: string }> {
  const cfg = vectorDbConfig();
  if (!points.length) return { ok: true, count: 0 };
  const dim = points[0].vector.length;
  for (const p of points) {
    const bad = validateVector(p.vector, dim);
    if (bad) return { ok: false, count: 0, error: bad };
  }
  const name = cfg.collection;

  if (cfg.provider === "qdrant") {
    const ensured = await qdrantEnsureCollection(cfg, dim, name);
    if (!ensured.ok) {
      await db.vectorCollection.updateMany({ where: { name }, data: { status: "OFFLINE", lastError: ensured.error ?? "unreachable" } }).catch(() => {});
      return { ok: false, count: 0, error: ensured.error };
    }
    try {
      const res = await fetch(`${qdrantBase(cfg)}/collections/${encodeURIComponent(name)}/points?wait=true`, {
        method: "PUT",
        headers: qdrantHeaders(cfg, true),
        body: JSON.stringify({ points: points.map((p) => ({ id: p.id, vector: p.vector, payload: { ...p.payload, documentId: p.documentId ?? p.payload.documentId } })) }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        await db.vectorCollection.updateMany({ where: { name }, data: { status: "INDEX_ERROR", lastError: `QDRANT_HTTP_${res.status}` } }).catch(() => {});
        return { ok: false, count: 0, error: `QDRANT_HTTP_${res.status}` };
      }
      await refreshCollectionCounts(name, "qdrant");
      return { ok: true, count: points.length };
    } catch (e) {
      const err = `QDRANT_UNREACHABLE: ${String((e as Error)?.message ?? e).slice(0, 160)}`;
      await db.vectorCollection.updateMany({ where: { name }, data: { status: "OFFLINE", lastError: err } }).catch(() => {});
      return { ok: false, count: 0, error: err };
    }
  }

  // sqlite primary
  const ensured = await ensureVectorCollection({
    dimensions: dim,
    embeddingModel: points[0].model ?? points[0].payload?.embeddingModel ?? "",
    embeddingVersion: points[0].version ?? points[0].payload?.embeddingVersion ?? "",
  });
  if (!ensured.ok) return { ok: false, count: 0, error: ensured.error };
  try {
    for (let i = 0; i < points.length; i += 100) {
      const slice = points.slice(i, i + 100);
      for (const p of slice) {
        const record = {
          collection: name,
          namespace: p.namespace ?? String(p.payload?.collection ?? "alpha_knowledge"),
          chunkId: p.id,
          documentId: p.documentId ?? String(p.payload?.documentId ?? ""),
          vectorJson: JSON.stringify(p.vector),
          dimensions: dim,
          embeddingModel: p.model ?? String(p.payload?.embeddingModel ?? ""),
          embeddingVersion: p.version ?? String(p.payload?.embeddingVersion ?? ""),
          metadataJson: JSON.stringify({ ...p.payload, documentId: p.documentId ?? p.payload?.documentId ?? null }),
        };
        await (db as any).vectorRecord.upsert({
          where: { chunkId: p.id },
          create: { id: p.id, ...record },
          update: record,
        });
      }
    }
    await refreshCollectionCounts(name, "sqlite");
    return { ok: true, count: points.length };
  } catch (e) {
    const err = String((e as Error)?.message ?? e).slice(0, 200);
    await db.vectorCollection.updateMany({ where: { name }, data: { status: "INDEX_ERROR", lastError: err, lastHealthAt: new Date() } }).catch(() => {});
    return { ok: false, count: 0, error: err };
  }
}

function matchesFilter(payload: Record<string, any>, filter?: VectorFilter): boolean {
  if (!filter) return true;
  for (const [k, v] of Object.entries(filter)) {
    if (v === undefined || v === null) continue;
    const actual = payload[k];
    if (Array.isArray(v)) {
      if (Array.isArray(actual)) { if (!actual.some((a) => v.includes(a))) return false; }
      else if (!v.includes(actual as any)) return false;
    } else if (Array.isArray(actual)) {
      if (!actual.includes(v as any)) return false;
    } else if (actual !== v) return false;
  }
  return true;
}

export async function searchVectorsDetailed(
  vector: number[],
  topK: number,
  filter?: VectorFilter,
): Promise<{ ok: boolean; results: VectorSearchHit[]; error?: string; provider: VectorProvider }> {
  const cfg = vectorDbConfig();
  const k = Math.min(200, Math.max(1, topK));
  if (cfg.provider === "qdrant") {
    if (!cfg.url) return { ok: false, results: [], error: "QDRANT_URL_MISSING", provider: "qdrant" };
    try {
      const must: any[] = [];
      for (const [k2, v] of Object.entries(filter ?? {})) {
        if (v === undefined || v === null) continue;
        if (Array.isArray(v)) must.push({ key: k2, match: { any: v } });
        else must.push({ key: k2, match: { value: v } });
      }
      const body: any = { vector, limit: k, with_payload: true };
      if (must.length) body.filter = { must };
      const res = await fetch(`${qdrantBase(cfg)}/collections/${encodeURIComponent(cfg.collection)}/points/search`, {
        method: "POST", headers: qdrantHeaders(cfg, true), body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return { ok: false, results: [], error: `QDRANT_HTTP_${res.status}`, provider: "qdrant" };
      const json: any = await res.json().catch(() => null);
      const pts = json?.result ?? [];
      return {
        ok: true, provider: "qdrant",
        results: pts.map((p: any) => ({ id: String(p.id), score: Number(p.score ?? 0), payload: p.payload ?? {} })),
      };
    } catch (e) {
      return { ok: false, results: [], error: `QDRANT_UNREACHABLE: ${String((e as Error)?.message ?? e).slice(0, 160)}`, provider: "qdrant" };
    }
  }
  // sqlite
  try {
    const rows = await (db as any).vectorRecord.findMany({ where: { collection: cfg.collection } });
    const hits: VectorSearchHit[] = [];
    for (const r of rows as any[]) {
      let vec: number[] = [];
      let payload: Record<string, any> = {};
      try { vec = JSON.parse(r.vectorJson); } catch { continue; }
      try { payload = JSON.parse(r.metadataJson); } catch { payload = {}; }
      if (!Array.isArray(vec) || vec.length !== vector.length) continue;
      if (!matchesFilter({ ...payload, namespace: payload.collection ?? r.namespace, documentId: payload.documentId ?? r.documentId }, filter)) continue;
      hits.push({ id: r.chunkId, score: cosine(vector, vec), payload });
    }
    hits.sort((a, b) => b.score - a.score);
    return { ok: true, results: hits.slice(0, k), provider: "sqlite" };
  } catch (e) {
    return { ok: false, results: [], error: String((e as Error)?.message ?? e).slice(0, 200), provider: "sqlite" };
  }
}

/** Backward-compatible wrapper. Returns [] on failure; callers that need the
 *  reason must use searchVectorsDetailed. */
export async function searchVectors(vector: number[], topK: number, filter?: VectorFilter): Promise<VectorSearchHit[]> {
  const r = await searchVectorsDetailed(vector, topK, filter);
  return r.ok ? r.results : [];
}

export async function deleteVectors(ids: string[]): Promise<{ ok: boolean; deleted: number; error?: string }> {
  if (!ids.length) return { ok: true, deleted: 0 };
  const cfg = vectorDbConfig();
  if (cfg.provider === "qdrant") {
    if (!cfg.url) return { ok: false, deleted: 0, error: "QDRANT_URL_MISSING" };
    try {
      const res = await fetch(`${qdrantBase(cfg)}/collections/${encodeURIComponent(cfg.collection)}/points/delete?wait=true`, {
        method: "POST", headers: qdrantHeaders(cfg, true), body: JSON.stringify({ points: ids }), signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) return { ok: false, deleted: 0, error: `QDRANT_HTTP_${res.status}` };
      await refreshCollectionCounts(cfg.collection, "qdrant");
      return { ok: true, deleted: ids.length };
    } catch (e) {
      return { ok: false, deleted: 0, error: `QDRANT_UNREACHABLE: ${String((e as Error)?.message ?? e).slice(0, 160)}` };
    }
  }
  try {
    const r = await db.vectorRecord.deleteMany({ where: { chunkId: { in: ids } } });
    await refreshCollectionCounts(cfg.collection, "sqlite");
    return { ok: true, deleted: r.count };
  } catch (e) {
    return { ok: false, deleted: 0, error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

export async function deleteVectorsByDocument(documentId: string): Promise<{ ok: boolean; deleted: number; error?: string }> {
  const cfg = vectorDbConfig();
  if (cfg.provider === "qdrant") {
    if (!cfg.url) return { ok: false, deleted: 0, error: "QDRANT_URL_MISSING" };
    try {
      const rows = await db.vectorRecord.findMany({ where: { documentId }, select: { chunkId: true } }).catch(() => []);
      if (rows.length) return deleteVectors(rows.map((r) => r.chunkId));
      // Qdrant-only records (e.g. after restore) are deleted by payload filter.
      const res = await fetch(`${qdrantBase(cfg)}/collections/${encodeURIComponent(cfg.collection)}/points/delete?wait=true`, {
        method: "POST", headers: qdrantHeaders(cfg, true),
        body: JSON.stringify({ filter: { must: [{ key: "documentId", match: { value: documentId } }] } }),
        signal: AbortSignal.timeout(15_000),
      });
      return res.ok ? { ok: true, deleted: 0 } : { ok: false, deleted: 0, error: `QDRANT_HTTP_${res.status}` };
    } catch (e) {
      return { ok: false, deleted: 0, error: `QDRANT_UNREACHABLE: ${String((e as Error)?.message ?? e).slice(0, 160)}` };
    }
  }
  try {
    const r = await db.vectorRecord.deleteMany({ where: { documentId } });
    await refreshCollectionCounts(cfg.collection, "sqlite");
    return { ok: true, deleted: r.count };
  } catch (e) {
    return { ok: false, deleted: 0, error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

/** Increment collection index version (called by explicit re-index operations). */
export async function bumpIndexVersion(name = vectorDbConfig().collection): Promise<number | null> {
  const row = await (db as any).vectorCollection.findUnique({ where: { name } }).catch(() => null);
  if (!row) return null;
  const updated = await (db as any).vectorCollection.update({ where: { name }, data: { indexVersion: { increment: 1 }, lastHealthAt: new Date() } });
  return updated.indexVersion;
}

/** Export all SQLite vector collections + records for backup. */
export async function exportVectorStore(): Promise<{ ok: boolean; data?: any; error?: string }> {
  const cfg = vectorDbConfig();
  if (cfg.provider !== "sqlite") return { ok: false, error: "VECTOR_EXPORT_ONLY_SUPPORTED_FOR_SQLITE_BACKEND" };
  try {
    const collections = await (db as any).vectorCollection.findMany({ where: { provider: "sqlite" } });
    const records = await (db as any).vectorRecord.findMany();
    return { ok: true, data: { provider: "sqlite", exportedAt: new Date().toISOString(), collections, records } };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

/** Restore vectors from a backup payload (idempotent upsert by chunkId). */
export async function importVectorStore(data: any): Promise<{ ok: boolean; collections: number; records: number; error?: string }> {
  try {
    if (!data || data.provider !== "sqlite") return { ok: false, collections: 0, records: 0, error: "INVALID_VECTOR_BACKUP" };
    const cfg = vectorDbConfig();
    if (cfg.provider !== "sqlite") return { ok: false, collections: 0, records: 0, error: "VECTOR_RESTORE_TARGET_IS_NOT_SQLITE" };
    let collections = 0, records = 0;
    for (const c of data.collections ?? []) {
      await (db as any).vectorCollection.upsert({
        where: { name: c.name },
        create: {
          name: c.name, provider: "sqlite", dimensions: c.dimensions, distance: c.distance ?? "cosine",
          embeddingModel: c.embeddingModel ?? "", embeddingVersion: c.embeddingVersion ?? "",
          indexVersion: c.indexVersion ?? 1, pointCount: 0, status: "ONLINE",
        },
        update: {
          dimensions: c.dimensions, embeddingModel: c.embeddingModel ?? "", embeddingVersion: c.embeddingVersion ?? "",
          indexVersion: c.indexVersion ?? 1, status: "ONLINE", lastError: null,
        },
      });
      collections++;
    }
    for (const r of data.records ?? []) {
      const record = {
        collection: r.collection, namespace: r.namespace ?? "alpha_knowledge", chunkId: r.chunkId,
        documentId: r.documentId, vectorJson: r.vectorJson, dimensions: r.dimensions,
        embeddingModel: r.embeddingModel ?? "", embeddingVersion: r.embeddingVersion ?? "",
        metadataJson: r.metadataJson ?? "{}",
      };
      await (db as any).vectorRecord.upsert({
        where: { chunkId: r.chunkId },
        create: { id: r.id ?? r.chunkId, ...record },
        update: record,
      });
      records++;
    }
    for (const c of data.collections ?? []) await refreshCollectionCounts(c.name, "sqlite");
    return { ok: true, collections, records };
  } catch (e) {
    return { ok: false, collections: 0, records: 0, error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}
