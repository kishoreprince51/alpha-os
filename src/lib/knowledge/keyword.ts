import "server-only";
import { db } from "@/lib/db";
import { queryTokens } from "./embeddings";

/**
 * Keyword index for KIS chunks — SQLite FTS5 (BM25) over KnowledgeChunkK.
 * Kept in sync by ingestion (insert), deletion (delete) and re-index (rebuild).
 * If the FTS table cannot be created or queried, callers get ok=false with an
 * explicit error instead of a silent lexical downgrade.
 */

const FTS_TABLE = "knowledge_chunks_fts";

export async function ensureChunkFts(): Promise<{ ok: boolean; error?: string }> {
  try {
    await db.$executeRawUnsafe(
      `CREATE VIRTUAL TABLE IF NOT EXISTS ${FTS_TABLE} USING fts5(` +
      `content, chunk_id UNINDEXED, document_id UNINDEXED, collection UNINDEXED, department UNINDEXED, ` +
      `tokenize='porter unicode61');`
    );
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

export async function indexChunkKeyword(input: {
  chunkId: string; documentId: string; collection: string; department: string; content: string;
}): Promise<{ ok: boolean; error?: string }> {
  const ensured = await ensureChunkFts();
  if (!ensured.ok) return ensured;
  try {
    await db.$executeRawUnsafe(
      `INSERT INTO ${FTS_TABLE} (content, chunk_id, document_id, collection, department) VALUES (?,?,?,?,?)`,
      input.content, input.chunkId, input.documentId, input.collection, input.department ?? "GENERAL",
    );
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

export async function deleteDocumentKeyword(documentId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await ensureChunkFts();
    await db.$executeRawUnsafe(`DELETE FROM ${FTS_TABLE} WHERE document_id = ?`, documentId);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

export async function deleteChunkKeyword(chunkId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await ensureChunkFts();
    await db.$executeRawUnsafe(`DELETE FROM ${FTS_TABLE} WHERE chunk_id = ?`, chunkId);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

function buildMatchQuery(query: string): string | null {
  const tokens = queryTokens(query, 16);
  if (!tokens.length) return null;
  return tokens
    .map((t) => t.replace(/["*]/g, ""))
    .filter((t) => t.length >= 2)
    .map((t) => `"${t}"`)
    .join(" OR ");
}

export type KeywordHit = { chunkId: string; documentId: string; collection: string; score: number; rawRank: number };

/** BM25 keyword search. Scores are normalised to 0..1 (higher is better). */
export async function keywordSearch(
  query: string,
  opts: { collections?: string[]; limit?: number } = {},
): Promise<{ ok: boolean; hits: KeywordHit[]; error?: string }> {
  const match = buildMatchQuery(query);
  if (!match) return { ok: true, hits: [] };
  const limit = Math.min(500, Math.max(1, opts.limit ?? 200));
  const ensured = await ensureChunkFts();
  if (!ensured.ok) return { ok: false, hits: [], error: ensured.error };
  try {
    const rows = await db.$queryRawUnsafe<any[]>(
      `SELECT chunk_id, document_id, collection, bm25(${FTS_TABLE}) AS rank ` +
      `FROM ${FTS_TABLE} WHERE ${FTS_TABLE} MATCH ? ORDER BY rank LIMIT ?`,
      match, limit,
    );
    const hits: KeywordHit[] = [];
    for (const r of rows) {
      const rank = Number(r.rank ?? 0);
      const t = Math.max(0, -rank);
      const score = t > 0 ? t / (1 + t) : 0;
      hits.push({
        chunkId: String(r.chunk_id),
        documentId: String(r.document_id),
        collection: String(r.collection),
        score: Number(score.toFixed(6)),
        rawRank: rank,
      });
    }
    // Optional collection restriction (also applied later against DB rows).
    const filtered = opts.collections && opts.collections.length
      ? hits.filter((h) => opts.collections!.includes(h.collection))
      : hits;
    // Normalise to top hit = 1 for fusion, preserve raw rank.
    const max = filtered.reduce((m, h) => Math.max(m, h.score), 0);
    const out = filtered.map((h) => ({ ...h, score: max > 0 ? Number((h.score / max).toFixed(6)) : 0 }));
    return { ok: true, hits: out };
  } catch (e) {
    return { ok: false, hits: [], error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

export async function keywordIndexStats(): Promise<{ ok: boolean; rows: number; chunks: number; inSync: boolean; error?: string }> {
  try {
    await ensureChunkFts();
    const r = await db.$queryRawUnsafe<any[]>(`SELECT COUNT(*) AS n FROM ${FTS_TABLE}`);
    const rows = Number(r?.[0]?.n ?? 0);
    const chunks = await db.knowledgeChunkK.count();
    return { ok: true, rows, chunks, inSync: rows === chunks };
  } catch (e) {
    return { ok: false, rows: 0, chunks: 0, inSync: false, error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

/** Rebuild the whole keyword index from KnowledgeChunkK (idempotent). */
export async function rebuildKeywordIndex(): Promise<{ ok: boolean; indexed: number; error?: string }> {
  try {
    await ensureChunkFts();
    await db.$executeRawUnsafe(`DELETE FROM ${FTS_TABLE}`);
    const chunks = await db.knowledgeChunkK.findMany({ include: { document: { select: { department: true } } } });
    for (const c of chunks) {
      await db.$executeRawUnsafe(
        `INSERT INTO ${FTS_TABLE} (content, chunk_id, document_id, collection, department) VALUES (?,?,?,?,?)`,
        c.content, c.id, c.documentId, c.collection, c.document?.department ?? "GENERAL",
      );
      await db.knowledgeChunkK.update({ where: { id: c.id }, data: { metadataJson: c.metadataJson } }).catch(() => {});
    }
    await db.knowledgeDocument.updateMany({ data: { keywordIndexed: true } });
    return { ok: true, indexed: chunks.length };
  } catch (e) {
    return { ok: false, indexed: 0, error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}
