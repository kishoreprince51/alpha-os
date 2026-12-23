import "server-only";
import { db } from "@/lib/db";
import { embedTexts, cosine } from "./embeddings";
import { searchVectors } from "./vectorstore";
import { canAccess, allowedCollections } from "./permissions";
import { isCollection, type KnowledgeCollection } from "./collections";

export type RetrievedKnowledge = {
  chunkId: string;
  documentId: string;
  collection: string;
  title: string;
  content: string;
  sourceUrl: string | null;
  version: string;
  validationStatus: string;
  trustLevel: string;
  score: number;
  mode: string; // keyword | semantic | hybrid
  citation: string;
};

export type SearchOptions = {
  query: string;
  collections?: string[];
  agentRole?: string;
  topK?: number;
  mode?: "keyword" | "semantic" | "hybrid";
  filters?: {
    sourceType?: string;
    validationStatus?: string;
    trustLevel?: string;
    version?: string;
    minScore?: number;
  };
  versionAware?: boolean; // prefer latest version per document title
};

function keywordScore(content: string, query: string): number {
  const qTokens = query.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
  if (!qTokens.length) return 0;
  const lower = content.toLowerCase();
  let hits = 0;
  for (const t of qTokens) {
    if (lower.includes(t)) hits++;
  }
  return hits / qTokens.length;
}

export async function searchKnowledge(opts: SearchOptions): Promise<RetrievedKnowledge[]> {
  const mode = opts.mode ?? "hybrid";
  const topK = Math.min(50, Math.max(1, opts.topK ?? 10));
  const query = String(opts.query ?? "").trim();
  if (!query) return [];

  // Permission filter.
  let collections = opts.collections && opts.collections.length ? opts.collections : undefined;
  if (opts.agentRole) {
    const allowed = await allowedCollections(opts.agentRole);
    if (collections) collections = collections.filter((c) => allowed.includes(c));
    else collections = allowed;
  }
  if (collections && collections.length === 0) return [];
  const collFilter = collections && collections.length ? collections : undefined;

  // Also enforce canAccess per collection if agent provided (redundant but safe).
  if (opts.agentRole && collFilter) {
    const checks = await Promise.all(collFilter.map((c) => canAccess(opts.agentRole!, c)));
    const filtered = collFilter.filter((_, i) => checks[i]);
    if (filtered.length === 0) return [];
    collections = filtered;
  }

  const filters = opts.filters ?? {};

  // Load candidate chunks.
  const where: any = {};
  if (collFilter && collections && collections.length) where.collection = { in: collections };
  // Prisma doesn't support complex OR easily; fetch chunks for collections then filter in JS.
  const allChunks = await db.knowledgeChunkK.findMany({
    where: collFilter && collections && collections.length ? { collection: { in: collections } } : {},
    include: { document: true },
    take: 2000,
  });

  // Apply metadata filters.
  const candidates = allChunks.filter((ch) => {
    const doc = ch.document;
    if (!doc) return false;
    if (filters.sourceType && doc.sourceType !== filters.sourceType) return false;
    if (filters.validationStatus && doc.validationStatus !== filters.validationStatus) return false;
    if (filters.trustLevel && doc.trustLevel !== filters.trustLevel) return false;
    if (filters.version && doc.version !== filters.version) return false;
    return true;
  });

  // Keyword scores.
  const kwScored = candidates.map((ch) => ({
    ch,
    kw: keywordScore(ch.content, query),
  }));

  // Semantic: try vector store first, then in-process.
  let semanticScores: Map<string, number> = new Map();
  if (mode === "semantic" || mode === "hybrid") {
    // Embed query.
    const qEmb = await embedTexts([query]);
    if (qEmb && qEmb[0]) {
      // Try Qdrant.
      const vres = await searchVectors(qEmb[0], Math.max(topK * 4, 40));
      if (vres.length) {
        for (const r of vres) semanticScores.set(r.id, r.score);
      } else {
        // In-process cosine over chunks with embeddings.
        for (const ch of candidates) {
          if (!ch.embeddingJson) continue;
          try {
            const emb = JSON.parse(ch.embeddingJson);
            if (Array.isArray(emb)) semanticScores.set(ch.id, cosine(qEmb[0], emb));
          } catch { /* skip */ }
        }
      }
    }
  }

  // Combine.
  const combined = candidates.map((ch) => {
    const kw = keywordScore(ch.content, query);
    const sem = semanticScores.get(ch.id) ?? 0;
    let score = 0;
    if (mode === "keyword") score = kw;
    else if (mode === "semantic") score = sem;
    else score = 0.5 * kw + 0.5 * sem;
    // Boost verified/trusted slightly.
    if (ch.document.validationStatus === "VERIFIED") score += 0.05;
    if (ch.document.trustLevel === "TRUSTED") score += 0.05;
    // Version-aware: prefer latest version handled in dedup below.
    return { ch, score };
  });

  // Sort by score desc, then version desc.
  combined.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return String(b.ch.document.version).localeCompare(String(a.ch.document.version));
  });

  // Dedup by document (keep best chunk per document), and version-aware: if multiple versions of same title, keep highest version.
  const seenDocs = new Set<string>();
  const versionBest = new Map<string, { ch: any; score: number }>();
  for (const c of combined) {
    const titleKey = c.ch.document.title;
    const existing = versionBest.get(titleKey);
    if (!existing || c.score > existing.score || (c.score === existing.score && c.ch.document.version > existing.ch.document.version)) {
      versionBest.set(titleKey, c);
    }
  }
  // Actually we want per-chunk dedup by document, not collapse versions prematurely. Revert: dedup by document id, keep best chunk.
  const byDoc = new Map<string, { ch: any; score: number }>();
  for (const c of combined) {
    const id = c.ch.documentId;
    const existing = byDoc.get(id);
    if (!existing || c.score > existing.score) byDoc.set(id, c);
  }

  const deduped = [...byDoc.values()];

  // Version-aware filtering: if versionAware, drop older versions when a newer version of same title exists.
  let final = deduped;
  if (opts.versionAware !== false) {
    const titleToMaxVersion = new Map<string, string>();
    for (const d of deduped) {
      const t = d.ch.document.title;
      const v = d.ch.document.version;
      const cur = titleToMaxVersion.get(t);
      if (!cur || v > cur) titleToMaxVersion.set(t, v);
    }
    final = deduped.filter((d) => d.ch.document.version === titleToMaxVersion.get(d.ch.document.title));
  }

  // Rerank (optional simple): boost by query term overlap in title.
  final = final.map((d) => {
    const titleBoost = keywordScore(d.ch.document.title, query) * 0.1;
    return { ...d, score: d.score + titleBoost };
  });
  final.sort((a, b) => b.score - a.score);

  // Apply minScore filter.
  if (filters.minScore != null) final = final.filter((d) => d.score >= (filters.minScore as number));

  // Top-K.
  const top = final.slice(0, topK);

  const results: RetrievedKnowledge[] = top.map((d) => ({
    chunkId: d.ch.id,
    documentId: d.ch.documentId,
    collection: d.ch.collection,
    title: d.ch.document.title,
    content: d.ch.content,
    sourceUrl: d.ch.document.sourceUrl,
    version: d.ch.document.version,
    validationStatus: d.ch.document.validationStatus,
    trustLevel: d.ch.document.trustLevel,
    score: Number(d.score.toFixed(4)),
    mode,
    citation: `${d.ch.document.title} (${d.ch.collection}) v${d.ch.document.version} [${d.ch.document.validationStatus}]${d.ch.document.sourceUrl ? " — " + d.ch.document.sourceUrl : ""}`,
  }));

  // Log retrieval.
  if (opts.agentRole) {
    await db.knowledgeRetrievalLog.create({
      data: {
        agentRole: opts.agentRole,
        query: query.slice(0, 500),
        collectionsJson: JSON.stringify(collections ?? []),
        resultCount: results.length,
        topScore: results.length ? results[0].score : 0,
        mode,
      },
    }).catch(() => {});
  }

  return results;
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
