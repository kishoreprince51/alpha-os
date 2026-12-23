/**
 * CEO RETRIEVAL LAYER (RAG) — server-only.
 *
 * A genuine, zero-budget retrieval-augmented generation layer over SQLite:
 *  - documents (conversations, meetings, noticeboard posts, recommendations,
 *    manager messages, day-end reports, finance records) are chunked with
 *    stable identities (refType + refId + chunkNo);
 *  - chunks live in the KnowledgeChunk table AND a FTS5 virtual table
 *    (knowledge_fts) providing BM25 ranking (porter + unicode61 tokeniser);
 *  - retrieval is hybrid: BM25 lexical score + recency boost + per-type
 *    weight, permission-aware (OWNER-private chunks are never returned to
 *    office-wide consumers);
 *  - re-indexing an unchanged document is a no-op (content hash compare);
 *    changed documents replace their chunks — no duplicate indexing;
 *  - deletions remove both the chunk rows and the FTS rows.
 *
 * There is no external embedding service and no vector DB dependency — every
 * result is explainable ("matched these terms, ranked by BM25 + recency").
 */
import "server-only";
import { createHash } from "node:crypto";
import { db, withSqliteRetry } from "@/lib/db";

export type RefType =
  | "OFFICE_CHAT"      // an OWNER↔CEO exchange (Q + A indexed together)
  | "NOTICEBOARD"      // CEO messages, research posts, alerts
  | "MEETING_MESSAGE"  // a committee transcript turn
  | "RECOMMENDATION"   // a trade proposal + outcome
  | "MANAGER_MESSAGE"  // manager↔CEO mail
  | "REPORT"           // day-end employee/department/CEO reports
  | "FINANCE";         // owner capital confirmations & profile changes (OWNER-private)

export type Visibility = "OWNER" | "OFFICE";

const CHUNK_CHARS = 700;   // target chunk size
const CHUNK_OVERLAP = 90;  // characters of overlap between consecutive chunks

/* Recency boost: a chunk from today scores ~1.0 extra, decaying to 0 over
 * RECENT_DAYS. Keeps "what did we say about X most recently" on top. */
const RECENT_DAYS = 21;
/* Lexical weight of BM25 rank vs the recency boost (0.8 : 0.2 blend). */
const BM25_WEIGHT = 0.8;

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");

function istDayKey(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(d);
}

function daysAgo(dayKey: string): number {
  const then = Date.parse(`${dayKey}T00:00:00+05:30`);
  if (!Number.isFinite(then)) return 999;
  return (Date.now() - then) / 86_400_000;
}

/** Split text into overlapping chunks on sentence/paragraph boundaries. */
export function chunkText(text: string): string[] {
  const clean = String(text ?? "").replace(/\s+\n/g, "\n").trim();
  if (!clean) return [];
  if (clean.length <= CHUNK_CHARS) return [clean];
  const sentences = clean.split(/(?<=[.!?।])\s+|\n{2,}/);
  const chunks: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if ((cur + " " + s).length > CHUNK_CHARS && cur) {
      chunks.push(cur.trim());
      cur = cur.slice(Math.max(0, cur.length - CHUNK_OVERLAP));
    }
    cur = cur ? `${cur} ${s}` : s;
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks;
}

/** Build a safe FTS5 MATCH query: word tokens OR-ed, porter-stemmed by FTS. */
function ftsQuery(text: string, maxTokens = 8): string | null {
  const stop = new Set(["the", "a", "an", "is", "are", "was", "were", "of", "to", "in", "on", "for", "and", "or", "what", "when", "how", "why", "did", "do", "does", "our", "we", "you", "your", "it", "this", "that", "with", "about", "please", "tell", "me", "my", "i"]);
  const tokens = String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9₹.%\s-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !stop.has(t))
    .slice(0, maxTokens);
  if (!tokens.length) return null;
  return tokens.map((t) => `"${t.replace(/"/g, "")}"`).join(" OR ");
}

export async function ensureFts(): Promise<boolean> {
  try {
    await db.$executeRawUnsafe(
      "CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(" +
      "content, ref_type UNINDEXED, ref_id UNINDEXED, chunk_no UNINDEXED, " +
      "visibility UNINDEXED, dept_key UNINDEXED, day_key UNINDEXED, " +
      "tokenize='porter unicode61');"
    );
    return true;
  } catch (e) {
    console.error("[knowledge] FTS ensure failed:", (e as Error).message);
    return false;
  }
}

export interface IndexDocInput {
  refType: RefType;
  refId: string;
  text: string;
  dayKey?: string;              // defaults to today (IST)
  deptKey?: string | null;
  visibility?: Visibility;
}

/** Index (or re-index) a document. Unchanged content is a no-op. Returns the
 *  number of chunks written. */
export async function indexDocument(doc: IndexDocInput): Promise<number> {
  const chunks = chunkText(doc.text);
  if (!chunks.length) return 0;
  const visibility: Visibility = doc.visibility ?? "OFFICE";
  const dayKey = doc.dayKey ?? istDayKey(new Date());
  await ensureFts();

  const existing = await db.knowledgeChunk.findMany({
    where: { refType: doc.refType, refId: doc.refId },
    orderBy: { chunkNo: "asc" },
  });
  const hashes = chunks.map(sha1);
  const unchanged =
    existing.length === chunks.length &&
    existing.every((c, i) => c.contentHash === hashes[i]);
  if (unchanged) return 0;

  // Replace: delete chunk rows + FTS rows, then insert fresh. Both stores are
  // written under withSqliteRetry — a concurrent writer (scheduler, setup
  // script) must not lose knowledge data to a transient SQLITE_BUSY.
  await deleteDocument(doc.refType, doc.refId);
  for (let i = 0; i < chunks.length; i++) {
    const row = await withSqliteRetry(
      () => db.knowledgeChunk.create({
        data: {
          refType: doc.refType, refId: doc.refId, chunkNo: i,
          contentHash: hashes[i], content: chunks[i],
          deptKey: doc.deptKey ?? null, visibility, dayKey,
        },
      }),
      { label: `knowledge chunk ${doc.refType}/${doc.refId.slice(-8)}#${i}` },
    );
    await withSqliteRetry(
      () => db.$executeRawUnsafe(
        "INSERT INTO knowledge_fts (content, ref_type, ref_id, chunk_no, visibility, dept_key, day_key) VALUES (?,?,?,?,?,?,?)",
        chunks[i], doc.refType, doc.refId, i, visibility, doc.deptKey ?? "", dayKey
      ),
      { label: `knowledge fts insert #${i}` },
    ).catch((e) => console.error("[knowledge] fts insert failed:", (e as Error).message, "rowId", row.id));
  }
  return chunks.length;
}

/** Remove a document from the index (both stores). */
export async function deleteDocument(refType: RefType, refId: string): Promise<void> {
  await withSqliteRetry(() => db.knowledgeChunk.deleteMany({ where: { refType, refId } }), { label: "knowledge deleteMany" });
  try {
    await withSqliteRetry(
      () => db.$executeRawUnsafe(
        "DELETE FROM knowledge_fts WHERE ref_type = ? AND ref_id = ?", refType, refId
      ),
      { label: "knowledge fts delete" },
    );
  } catch { /* table may not exist yet — chunk rows already gone */ }
}

export interface RetrievedChunk {
  content: string;
  refType: RefType;
  refId: string;
  chunkNo: number;
  deptKey: string | null;
  visibility: Visibility;
  dayKey: string;
  score: number;      // blended hybrid score (higher = better)
  bm25Rank: number;   // raw FTS5 bm25() (lower = better)
}

/** Hybrid retrieval: FTS5 BM25 + recency boost + type weight, permission-aware.
 *  `visibility: "OWNER"` sees everything (the CEO answering the owner);
 *  "OFFICE" excludes owner-private chunks. Falls back to the most recent
 *  chunks when the query has no searchable tokens (e.g. pure greetings). */
export async function retrieve(
  query: string,
  opts: { limit?: number; visibility?: Visibility; refTypes?: RefType[] } = {},
): Promise<RetrievedChunk[]> {
  const limit = Math.min(20, Math.max(1, opts.limit ?? 8));
  const visibility = opts.visibility ?? "OWNER";
  await ensureFts();
  const match = ftsQuery(query);
  let rows: any[] = [];
  try {
    if (match) {
      rows = await db.$queryRawUnsafe<any[]>(
        `SELECT ref_type, ref_id, chunk_no, content, visibility, dept_key, day_key,
                bm25(knowledge_fts) AS rank
         FROM knowledge_fts
         WHERE knowledge_fts MATCH ?
         ORDER BY rank LIMIT 60`,
        match
      );
    }
    if (!rows.length) {
      // No lexical hit (or greeting-style query): most recent chunks instead.
      rows = await db.$queryRawUnsafe<any[]>(
        `SELECT ref_type, ref_id, chunk_no, content, visibility, dept_key, day_key, 0 AS rank
         FROM knowledge_fts
         ORDER BY rowid DESC LIMIT 30`
      );
    }
  } catch (e) {
    console.error("[knowledge] retrieve failed:", (e as Error).message);
    return [];
  }

  const typeWeight: Record<string, number> = {
    OFFICE_CHAT: 1.15, REPORT: 1.1, RECOMMENDATION: 1.1, MEETING_MESSAGE: 1.0,
    NOTICEBOARD: 1.0, MANAGER_MESSAGE: 0.95, FINANCE: 1.2,
  };

  const scored: RetrievedChunk[] = rows
    .filter((r) => (visibility === "OWNER" ? true : r.visibility === "OFFICE"))
    .filter((r) => !opts.refTypes || opts.refTypes.includes(r.ref_type as RefType))
    .map((r) => {
      const age = daysAgo(String(r.day_key ?? ""));
      const recency = Math.max(0, 1 - age / RECENT_DAYS);
      // bm25() is "lower is better" (negative values; more negative = better
      // match). Invert to a 0..1 higher-is-better band: t/(1+t).
      const t = Math.max(0, -Number(r.rank ?? 0));
      const lexical = t / (1 + t);
      const score =
        (BM25_WEIGHT * lexical + (1 - BM25_WEIGHT) * recency) *
        (typeWeight[String(r.ref_type)] ?? 1);
      return {
        content: String(r.content ?? ""),
        refType: String(r.ref_type) as RefType,
        refId: String(r.ref_id ?? ""),
        chunkNo: Number(r.chunk_no ?? 0),
        deptKey: r.dept_key ? String(r.dept_key) : null,
        visibility: (String(r.visibility ?? "OFFICE") as Visibility),
        dayKey: String(r.day_key ?? ""),
        score: Number(score.toFixed(4)),
        bm25Rank: Number(r.rank ?? 0),
      };
    })
    .sort((a, b) => b.score - a.score);

  // De-duplicate consecutive chunks from the same document.
  const seen = new Set<string>();
  const out: RetrievedChunk[] = [];
  for (const c of scored) {
    const key = `${c.refType}:${c.refId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
    if (out.length >= limit) break;
  }
  return out;
}

/** Human-readable citation label for a retrieved chunk. */
export function citeLabel(c: RetrievedChunk): string {
  const t: Record<string, string> = {
    OFFICE_CHAT: "Owner conversation",
    NOTICEBOARD: "Noticeboard",
    MEETING_MESSAGE: "Meeting transcript",
    RECOMMENDATION: "Recommendation",
    MANAGER_MESSAGE: "Manager message",
    REPORT: "Day-end report",
    FINANCE: "Financial record",
  };
  const base = t[c.refType] ?? c.refType;
  const dept = c.deptKey ? ` · ${c.deptKey}` : "";
  return `${base}${dept} (${c.dayKey})`;
}

export async function knowledgeStats() {
  const [chunks, byType] = await Promise.all([
    db.knowledgeChunk.count(),
    db.knowledgeChunk.groupBy({ by: ["refType"], _count: { _all: true } }),
  ]);
  let ftsRows = -1;
  try {
    const r = await db.$queryRawUnsafe<any[]>("SELECT COUNT(*) AS n FROM knowledge_fts");
    ftsRows = Number(r?.[0]?.n ?? -1);
  } catch { /* fts unavailable */ }
  return {
    chunks,
    ftsRows,
    inSync: ftsRows === chunks,
    byType: Object.fromEntries(byType.map((b) => [b.refType, b._count._all])),
  };
}

/* ─────────────────────────── historical backfill ───────────────────────────
 * Index existing company records into the CEO memory. Idempotent: unchanged
 * documents are skipped by content hash, so re-running is cheap and safe.
 * Visibility: owner↔CEO conversations and finance records are OWNER-private;
 * everything the office shares is OFFICE-wide. */

export async function backfillKnowledge(opts: {
  chats?: number; noticeboard?: number; meetings?: number; recommendations?: number; managerMessages?: number;
} = {}): Promise<Record<string, number>> {
  const n = {
    chats: opts.chats ?? 300, noticeboard: opts.noticeboard ?? 300,
    meetings: opts.meetings ?? 50, recommendations: opts.recommendations ?? 100,
    managerMessages: opts.managerMessages ?? 150,
  };
  const out: Record<string, number> = { OFFICE_CHAT: 0, NOTICEBOARD: 0, MEETING_MESSAGE: 0, RECOMMENDATION: 0, MANAGER_MESSAGE: 0 };
  const dayOf = (d: Date) => istDayKey(d);

  // Owner↔CEO exchanges: pair each OWNER question with the CEO answer that follows.
  // Fetch the newest window (desc), then reverse so pairing sees chronological order.
  const chatRows = (await db.officeChat.findMany({ orderBy: { createdAt: "desc" }, take: n.chats * 2 })).reverse();
  let lastOwner: { text: string; at: Date } | null = null;
  for (const row of chatRows) {
    if (row.role === "OWNER") {
      lastOwner = { text: row.text, at: row.createdAt };
      continue;
    }
    if (row.role === "CEO") {
      const q = lastOwner?.text ?? (safeCtx(row.contextJson).question ?? "");
      if (!q && !row.text) continue;
      const chunks = await indexDocument({
        refType: "OFFICE_CHAT", refId: row.id,
        text: `Owner asked: ${q}\nCEO answered: ${row.text}`.slice(0, 4000),
        visibility: "OWNER", dayKey: dayOf(row.createdAt),
      });
      if (chunks > 0) out.OFFICE_CHAT += 1;
      lastOwner = null;
    }
  }

  const posts = await db.noticeboardPost.findMany({ orderBy: { createdAt: "desc" }, take: n.noticeboard });
  for (const p of posts) {
    const chunks = await indexDocument({
      refType: "NOTICEBOARD", refId: p.id,
      text: `${p.title}\n${p.body}`.slice(0, 8000),
      visibility: "OFFICE", dayKey: dayOf(p.createdAt),
    });
    if (chunks > 0) out.NOTICEBOARD += 1;
  }

  const sessions = await db.committeeSession.findMany({
    where: { status: "COMPLETE" }, orderBy: { startedAt: "desc" }, take: n.meetings,
    include: { messages: { orderBy: { seq: "asc" } } },
  });
  for (const s of sessions) {
    const transcript = s.messages
      .map((m) => `${m.agentName} (${m.phase}${m.verdict ? `, ${m.verdict}` : ""}): ${m.content}`)
      .join("\n");
    const chunks = await indexDocument({
      refType: "MEETING_MESSAGE", refId: s.id,
      text: `Committee meeting "${s.title ?? s.symbol}" — ${s.symbol ?? ""}. Decision: ${s.decision ?? s.status}.\n${transcript}`.slice(0, 12_000),
      deptKey: "TECH_RESEARCH", visibility: "OFFICE", dayKey: dayOf(s.startedAt),
    });
    if (chunks > 0) out.MEETING_MESSAGE += 1;
  }

  const recs = await db.recommendation.findMany({
    orderBy: { createdAt: "desc" }, take: n.recommendations, include: { instrument: true },
  });
  for (const r of recs) {
    let p: any = {};
    try { p = JSON.parse(r.payloadJson); } catch { /* keep {} */ }
    const chunks = await indexDocument({
      refType: "RECOMMENDATION", refId: r.id,
      text: `Recommendation ${r.recommendation} — ${r.instrument.symbol}: entry ${JSON.stringify(p.entry_zone ?? [r.entryLow, r.entryHigh])}, SL ₹${p.stop_loss ?? r.stopLoss ?? "?"}, T1 ₹${p.target_1 ?? r.target1 ?? "?"}, R:R ${p.risk_reward_ratio ?? r.riskReward ?? "?"}. Status ${r.status}. Reason: ${p.final_decision_reason ?? ""}`.slice(0, 3000),
      visibility: "OFFICE", dayKey: dayOf(r.createdAt),
    });
    if (chunks > 0) out.RECOMMENDATION += 1;
  }

  const mails = await db.managerMessage.findMany({ orderBy: { createdAt: "desc" }, take: n.managerMessages });
  for (const m of mails) {
    const chunks = await indexDocument({
      refType: "MANAGER_MESSAGE", refId: m.id,
      text: `${m.fromRole} (${m.deptKey}) → CEO [${m.priority}]: ${m.body}`.slice(0, 3000),
      deptKey: m.deptKey, visibility: "OFFICE", dayKey: dayOf(m.createdAt),
    });
    if (chunks > 0) out.MANAGER_MESSAGE += 1;
  }
  return out;
}

function safeCtx(s: string): any {
  try { return JSON.parse(s); } catch { return {}; }
}
