import "server-only";
import { db } from "@/lib/db";
import { embedTextsStrict, cosine, queryTokens } from "./embeddings";
import { searchVectorsDetailed, vectorDbConfig, type VectorProvider } from "./vectorstore";
import { keywordSearch } from "./keyword";
import { allowedCollections, canAccess, canAccessDocument, type RetrievalPrincipal } from "./permissions";
import { isCollection } from "./collections";

export type RetrievedKnowledge = {
  chunkId: string;
  documentId: string;
  collection: string;
  title: string;
  content: string;
  sourceUrl: string | null;
  sourceFile: string | null;
  mimeType: string | null;
  version: string;
  validationStatus: string;
  trustLevel: string;
  department: string;
  accessScope: string;
  pageNo: number | null;
  chunkNo: number;
  section: string | null;
  score: number;
  semanticScore: number;
  keywordScore: number;
  mode: string; // keyword | semantic | hybrid
  citation: string;
};

export type SearchFilters = {
  sourceType?: string;
  validationStatus?: string;
  trustLevel?: string;
  version?: string;
  department?: string;
  accessScope?: string;
  sourceFile?: string;
  documentId?: string;
  mimeType?: string;
  minScore?: number;
  similarityThreshold?: number;
};

export type SearchOptions = {
  query: string;
  collections?: string[];
  agentRole?: string;
  topK?: number;
  mode?: "keyword" | "semantic" | "hybrid";
  filters?: SearchFilters;
  versionAware?: boolean; // prefer latest version per document title
  // Access control (server-trusted options; never sourced from document text)
  principal?: RetrievalPrincipal;
  allowOwnerScope?: boolean;
  ownerKey?: string;
  rerank?: boolean;
  similarityThreshold?: number;
};

export type SearchMeta = {
  mode: string;
  principal: RetrievalPrincipal;
  agentRole: string | null;
  collections: string[];
  vectorProvider: VectorProvider;
  embeddingProvider: string;
  embeddingModel: string;
  semanticUsed: boolean;
  keywordUsed: boolean;
  rerankUsed: boolean;
  similarityThreshold: number;
  deniedByPermission: number;
  warnings: string[];
  latencyMs: number;
};

export type SearchOutcome = { results: RetrievedKnowledge[]; meta: SearchMeta };

function keywordScoreLocal(content: string, query: string): number {
  const qTokens = queryTokens(query, 20);
  if (!qTokens.length) return 0;
  const lower = String(content ?? "").toLowerCase();
  const titleLower = lower;
  let hits = 0;
  for (const t of qTokens) {
    if (titleLower.includes(t)) hits += 1;
    else if (t.length > 3 && titleLower.includes(t.slice(0, Math.max(3, t.length - 1)))) hits += 0.5;
  }
  return hits / qTokens.length;
}

function defaultFilters(opts: SearchOptions): SearchFilters {
  return opts.filters ?? {};
}

export async function searchKnowledgeDetailed(opts: SearchOptions): Promise<SearchOutcome> {
  const t0 = Date.now();
  const mode = opts.mode ?? "hybrid";
  const topK = Math.min(50, Math.max(1, Number(opts.topK ?? 10) || 10));
  const query = String(opts.query ?? "").trim();
  const principal: RetrievalPrincipal = opts.principal ?? (opts.agentRole ? "AGENT" : "OWNER");
  const warnings: string[] = [];
  const filters = defaultFilters(opts);
  const vectorProvider = vectorDbConfig().provider;

  const meta: SearchMeta = {
    mode, principal, agentRole: opts.agentRole ?? null, collections: [],
    vectorProvider, embeddingProvider: "", embeddingModel: "",
    semanticUsed: false, keywordUsed: false, rerankUsed: false,
    similarityThreshold: Number(filters.similarityThreshold ?? opts.similarityThreshold ?? 0) || 0,
    deniedByPermission: 0, warnings, latencyMs: 0,
  };

  if (!query) return { results: [], meta: { ...meta, latencyMs: Date.now() - t0 } };

  // ── 1. Collection-level permissions ──
  let collections: string[] | undefined = opts.collections && opts.collections.length
    ? opts.collections.filter((c) => isCollection(c))
    : undefined;
  if (opts.agentRole) {
    const allowed = await allowedCollections(opts.agentRole);
    if (collections) collections = collections.filter((c) => allowed.includes(c));
    else collections = allowed;
    if (!collections.length) {
      await logRetrieval(opts, principal, [], query, mode, topK, filters, meta, 0);
      return { results: [], meta: { ...meta, warnings, collections: [], latencyMs: Date.now() - t0 } };
    }
    const checks = await Promise.all(collections.map((c) => canAccess(opts.agentRole!, c)));
    collections = collections.filter((_, i) => checks[i]);
    if (!collections.length) {
      await logRetrieval(opts, principal, [], query, mode, topK, filters, meta, 0);
      return { results: [], meta: { ...meta, warnings, collections: [], latencyMs: Date.now() - t0 } };
    }
  } else if (principal === "AGENT") {
    // Agent principal without a role is never allowed to read.
    return { results: [], meta: { ...meta, warnings: ["AGENT_ROLE_REQUIRED"], latencyMs: Date.now() - t0 } };
  }
  const collFilter = collections && collections.length ? collections : undefined;
  meta.collections = collections ?? [];

  // ── 2. Load candidate chunks + enforce document-level ACL & metadata ──
  const where: any = collFilter ? { collection: { in: collFilter } } : {};
  if (filters.documentId) where.documentId = filters.documentId;
  const allChunks = await db.knowledgeChunkK.findMany({ where, include: { document: true }, take: 5000 });

  let deniedByPermission = 0;
  const candidates = allChunks.filter((ch) => {
    const doc = ch.document;
    if (!doc) return false;
    const ok = canAccessDocument(opts.agentRole, {
      collection: doc.collection,
      accessScope: doc.accessScope,
      department: doc.department,
      ownerKey: doc.ownerKey,
    }, {
      principal,
      allowedCollections: opts.agentRole ? (collections ?? []) : undefined,
      allowOwnerScope: opts.allowOwnerScope === true,
      ownerKey: opts.ownerKey,
    });
    if (!ok) { deniedByPermission++; return false; }
    if (filters.sourceType && doc.sourceType !== filters.sourceType) return false;
    if (filters.validationStatus && doc.validationStatus !== filters.validationStatus) return false;
    if (filters.trustLevel && doc.trustLevel !== filters.trustLevel) return false;
    if (filters.version && doc.version !== filters.version) return false;
    if (filters.department && String(doc.department ?? "").toUpperCase() !== String(filters.department).toUpperCase()) return false;
    if (filters.accessScope && String(doc.accessScope ?? "").toUpperCase() !== String(filters.accessScope).toUpperCase()) return false;
    if (filters.sourceFile && String(doc.sourceFile ?? "") !== String(filters.sourceFile)) return false;
    if (filters.mimeType && String(doc.mimeType ?? "") !== String(filters.mimeType)) return false;
    if (doc.indexStatus === "FAILED" || doc.indexStatus === "INDEX_ERROR") {
      // Keyword-only chunks may exist; keep them only if they actually have chunks (they do).
    }
    return true;
  });
  meta.deniedByPermission = deniedByPermission;
  const candidateById = new Map<string, (typeof candidates)[number]>();
  for (const c of candidates) candidateById.set(c.id, c);

  // ── 3. Keyword search (FTS5 BM25) ──
  const kwScores = new Map<string, number>();
  if (mode === "keyword" || mode === "hybrid") {
    const kr = await keywordSearch(query, { collections: collFilter, limit: 400 });
    if (!kr.ok) {
      warnings.push(`KEYWORD_INDEX_UNAVAILABLE: ${kr.error ?? "unknown"}`);
    } else {
      meta.keywordUsed = true;
      for (const h of kr.hits) {
        if (candidateById.has(h.chunkId)) kwScores.set(h.chunkId, h.score);
      }
    }
  }

  // ── 4. Semantic search (embedding + vector backend) ──
  const semScores = new Map<string, number>();
  let semanticScoreByChunk: Map<string, number> | null = null;
  if (mode === "semantic" || mode === "hybrid") {
    const emb = await embedTextsStrict([query]);
    if (!emb.ok) {
      warnings.push(`EMBEDDING_UNAVAILABLE: ${emb.code}: ${emb.error}`);
    } else {
      meta.embeddingProvider = emb.provider;
      meta.embeddingModel = `${emb.model}@${emb.version}`;
      const vectorFilter: Record<string, any> = {};
      if (collFilter) vectorFilter.collection = collFilter;
      if (filters.documentId) vectorFilter.documentId = filters.documentId;
      const vr = await searchVectorsDetailed(emb.embeddings[0], Math.max(topK * 5, 60), vectorFilter);
      if (!vr.ok) {
        warnings.push(`VECTOR_BACKEND_UNAVAILABLE: ${vr.error ?? "unknown"}`);
      } else {
        meta.semanticUsed = true;
        semanticScoreByChunk = new Map();
        for (const hit of vr.results) {
          if (!candidateById.has(hit.id)) continue;
          semScores.set(hit.id, hit.score);
        }
      }
    }
  }

  // If semantic-only was requested and embeddings/vector failed, report no results (never fake).
  if (mode === "semantic" && !meta.semanticUsed) {
    await logRetrieval(opts, principal, candidates, query, mode, topK, filters, meta, 0);
    return { results: [], meta: { ...meta, warnings, latencyMs: Date.now() - t0 } };
  }
  if (mode === "keyword" && !meta.keywordUsed) {
    await logRetrieval(opts, principal, candidates, query, mode, topK, filters, meta, 0);
    return { results: [], meta: { ...meta, warnings, latencyMs: Date.now() - t0 } };
  }

  // ── 5. Fuse scores (explicit availability — weights renormalised, warning recorded) ──
  const semAvailable = meta.semanticUsed;
  const kwAvailable = meta.keywordUsed;
  const semW = 0.55, kwW = 0.45;
  const semWeight = semAvailable && kwAvailable ? semW : semAvailable ? 1 : 0;
  const kwWeight = semAvailable && kwAvailable ? kwW : kwAvailable ? 1 : 0;

  const combined = candidates.map((ch) => {
    const kw = kwScores.get(ch.id) ?? 0;
    const sem = semScores.get(ch.id) ?? 0;
    let semClamped = sem;
    if (meta.similarityThreshold > 0 && sem < meta.similarityThreshold) semClamped = 0;
    let score = 0;
    if (mode === "keyword") score = kw;
    else if (mode === "semantic") score = Math.max(0, semClamped);
    else score = semWeight * Math.max(0, semClamped) + kwWeight * kw;
    // Evidence-quality boosts (small).
    if (ch.document.validationStatus === "VERIFIED") score += 0.04;
    if (ch.document.trustLevel === "TRUSTED") score += 0.03;
    return { ch, score: Math.max(0, score), kw, sem };
  });

  // Drop zero-score items for semantic/keyword modes (no irrelevant filler).
  let scored = combined.filter((c) => c.score > 0);

  // ── 6. Dedup: per document keep best chunk; also drop identical chunk content ──
  const byHint = new Map<string, { ch: any; score: number; kw: number; sem: number }>();
  const seenHashes = new Set<string>();
  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : String(b.ch.document.version).localeCompare(String(a.ch.document.version))));
  for (const c of scored) {
    const hash = c.ch.contentHash || `${c.ch.id}`;
    if (seenHashes.has(hash)) continue;
    seenHashes.add(hash);
    const existing = byHint.get(c.ch.documentId);
    if (!existing || c.score > existing.score) byHint.set(c.ch.documentId, c);
  }
  let deduped = [...byHint.values()];

  // Version-aware: keep only the newest version of each title.
  if (opts.versionAware !== false) {
    const titleToMaxVersion = new Map<string, string>();
    for (const d of deduped) {
      const t = d.ch.document.title;
      const v = d.ch.document.version;
      const cur = titleToMaxVersion.get(t);
      if (!cur || v > cur) titleToMaxVersion.set(t, v);
    }
    deduped = deduped.filter((d) => d.ch.document.version === titleToMaxVersion.get(d.ch.document.title));
  }

  // ── 7. Optional local reranking ──
  const rerankEnabled = opts.rerank ?? String(process.env.ALPHA_RERANK_ENABLED ?? "true").toLowerCase() !== "false";
  if (rerankEnabled) {
    meta.rerankUsed = true;
    deduped = deduped
      .map((d) => {
        const bodyCoverage = keywordScoreLocal(d.ch.content, query);
        const titleCoverage = keywordScoreLocal(d.ch.document.title, query);
        return { ...d, score: d.score + 0.12 * bodyCoverage + 0.06 * titleCoverage };
      })
      .sort((a, b) => b.score - a.score);
  }

  const minScore = filters.minScore ?? 0;
  if (minScore > 0) deduped = deduped.filter((d) => d.score >= minScore);

  const top = deduped.slice(0, topK);

  const results: RetrievedKnowledge[] = top.map((d) => {
    const doc = d.ch.document;
    const pageNo: number | null = d.ch.pageNo ?? null;
    const citationParts = [`${doc.title} (${doc.collection}) v${doc.version}`];
    if (pageNo != null) citationParts.push(`p.${pageNo}`);
    citationParts.push(`chunk#${d.ch.chunkNo}`);
    citationParts.push(`[${doc.validationStatus}]`);
    if (doc.sourceFile) citationParts.push(`— ${doc.sourceFile}`);
    else if (doc.sourceUrl) citationParts.push(`— ${doc.sourceUrl}`);
    return {
      chunkId: d.ch.id,
      documentId: doc.id,
      collection: doc.collection,
      title: doc.title,
      content: d.ch.content,
      sourceUrl: doc.sourceUrl ?? null,
      sourceFile: doc.sourceFile ?? null,
      mimeType: doc.mimeType ?? null,
      version: doc.version,
      validationStatus: doc.validationStatus,
      trustLevel: doc.trustLevel,
      department: doc.department ?? "GENERAL",
      accessScope: doc.accessScope ?? "OFFICE",
      pageNo,
      chunkNo: d.ch.chunkNo,
      section: d.ch.section ?? null,
      score: Number(d.score.toFixed(4)),
      semanticScore: Number(Math.max(0, d.sem).toFixed(4)),
      keywordScore: Number(d.kw.toFixed(4)),
      mode,
      citation: citationParts.join(" "),
    };
  });

  meta.latencyMs = Date.now() - t0;
  await logRetrieval(opts, principal, candidates, query, mode, topK, filters, meta, results[0]?.score ?? 0, results);

  return { results, meta };
}

async function logRetrieval(
  opts: SearchOptions,
  principal: RetrievalPrincipal,
  candidates: any[],
  query: string,
  mode: string,
  topK: number,
  filters: SearchFilters,
  meta: SearchMeta,
  topScore: number,
  results: RetrievedKnowledge[] = [],
) {
  try {
    await db.knowledgeRetrievalLog.create({
      data: {
        agentRole: opts.agentRole ?? "OWNER",
        query: query.slice(0, 500),
        collectionsJson: JSON.stringify(meta.collections ?? opts.collections ?? []),
        filtersJson: JSON.stringify({ ...filters, principal }).slice(0, 2000),
        citationsJson: JSON.stringify(results.slice(0, 20).map((r) => ({
          chunkId: r.chunkId, documentId: r.documentId, title: r.title, collection: r.collection,
          pageNo: r.pageNo, chunkNo: r.chunkNo, citation: r.citation, score: r.score,
        }))).slice(0, 4000),
        resultCount: results.length,
        topScore,
        mode,
        topK,
        latencyMs: meta.latencyMs,
        warningsJson: JSON.stringify(meta.warnings).slice(0, 1000),
      },
    });
  } catch { /* audit log failure must not break search */ }
}

/** Backward-compatible API: returns the result list only. */
export async function searchKnowledge(opts: SearchOptions): Promise<RetrievedKnowledge[]> {
  const out = await searchKnowledgeDetailed(opts);
  return out.results;
}

export async function evaluateRetrieval(opts: { query: string; collections?: string[]; agentRole?: string }) {
  const results = await searchKnowledge({ ...opts, topK: 20, mode: "hybrid" });
  const scores = results.map((r) => r.score);
  const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
  const uniqueDocs = new Set(results.map((r) => r.documentId)).size;
  const duplicateRate = results.length ? 1 - uniqueDocs / results.length : 0;
  return {
    query: opts.query,
    resultCount: results.length,
    avgScore: Number(avg.toFixed(4)),
    topScore: results.length ? results[0].score : 0,
    uniqueDocuments: uniqueDocs,
    duplicateRate: Number(duplicateRate.toFixed(4)),
    collections: opts.collections ?? [],
  };
}

// Re-export helper so tests can compute local cosine without another import path.
export { cosine };
