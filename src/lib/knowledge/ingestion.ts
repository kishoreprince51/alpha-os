import "server-only";
import { db } from "@/lib/db";
import { createHash } from "node:crypto";
import { embedTextsStrict, embeddingConfig } from "./embeddings";
import { upsertVectors, deleteVectorsByDocument, ensureVectorCollection } from "./vectorstore";
import { indexChunkKeyword, deleteDocumentKeyword } from "./keyword";
import { extractDocument, type ExtractedPage } from "./extract";
import { isCollection } from "./collections";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const ACCESS_SCOPES = ["OWNER", "DEPARTMENT", "OFFICE"] as const;
export type AccessScope = (typeof ACCESS_SCOPES)[number];

export function cleanContent(raw: string): string {
  return String(raw ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\t/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function chunkSize(): number {
  const n = Number(process.env.ALPHA_CHUNK_SIZE);
  return Number.isFinite(n) && n >= 200 && n <= 4000 ? Math.floor(n) : 900;
}
function chunkOverlap(): number {
  const n = Number(process.env.ALPHA_CHUNK_OVERLAP);
  return Number.isFinite(n) && n >= 0 && n < chunkSize() ? Math.floor(n) : 120;
}

export type ChunkDraft = { text: string; pageNo: number | null; section: string | null; contentHash: string };

function splitText(text: string, size: number, overlap: number): string[] {
  const clean = String(text ?? "").trim();
  if (!clean) return [];
  if (clean.length <= size) return [clean];
  const sentences = clean.split(/(?<=[.!?।])\s+|\n{2,}/);
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if ((cur + " " + s).length > size && cur) {
      out.push(cur.trim());
      cur = cur.slice(Math.max(0, cur.length - overlap));
    }
    // A single sentence longer than the chunk size is hard-split.
    if (s.length > size) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
      for (let i = 0; i < s.length; i += size - overlap) out.push(s.slice(i, i + size).trim());
      cur = "";
      continue;
    }
    cur = cur ? `${cur} ${s}` : s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter((c) => c.length > 0);
}

/** Page-aware chunking: each chunk keeps its page number and section when known. */
export function chunkPages(pages: ExtractedPage[], opts?: { size?: number; overlap?: number }): ChunkDraft[] {
  const size = opts?.size ?? chunkSize();
  const overlap = opts?.overlap ?? chunkOverlap();
  const drafts: ChunkDraft[] = [];
  for (const p of pages) {
    const pieces = splitText(cleanContent(p.text), size, overlap);
    for (const piece of pieces) {
      drafts.push({
        text: piece,
        pageNo: p.pageNo ?? null,
        section: p.section ?? null,
        contentHash: sha256(piece),
      });
    }
  }
  return drafts;
}

export type IngestInput = {
  collection: string;
  title: string;
  content: string;
  sourceUrl?: string | null;
  sourceType?: string;
  repoName?: string | null;
  commitSha?: string | null;
  version?: string;
  licence?: string | null;
  validationStatus?: string;
  trustLevel?: string;
  knowledgeLayer?: string;
  evidenceLabel?: string;
  formulaText?: string | null;
  strategyName?: string | null;
  indicatorName?: string | null;
  experimentId?: string | null;
  metadata?: Record<string, any>;
  verified?: boolean;
  // v2 fields
  department?: string;
  accessScope?: string;
  ownerKey?: string;
  sourceFile?: string | null;
  mimeType?: string | null;
  pages?: ExtractedPage[];
  sourceId?: string | null;
  uploadId?: string | null;
  sourceHash?: string | null;
  replaceDocumentId?: string; // explicit re-index of an existing document (same id)
  dedupe?: boolean;
};

export type IngestResult = {
  ok: boolean;
  documentId?: string;
  jobId: string;
  status: string; // STORED | DUPLICATE | SKIPPED | FAILED | PARTIAL
  chunks: number;
  duplicates: number;
  vectors?: number;
  keywords?: number;
  error?: string;
  warnings?: string[];
};

async function createJob(collection: string, source: string, extra: { documentId?: string; uploadId?: string; sourceFile?: string } = {}) {
  return db.knowledgeIngestionJob.create({
    data: {
      collection, source, stage: "DISCOVER", status: "RUNNING", progress: 5,
      documentId: extra.documentId ?? null, uploadId: extra.uploadId ?? null, sourceFile: extra.sourceFile ?? null,
      attempts: 1, startedAt: new Date(),
    },
  });
}

async function updateJob(id: string, patch: any) {
  await db.knowledgeIngestionJob.update({ where: { id }, data: patch }).catch(() => {});
}

async function audit(action: string, summary: string, details: Record<string, any>) {
  await db.auditLog.create({
    data: { actor: "SYSTEM", action, entity: "KnowledgeDocument", entityId: details.documentId ?? null, summary, detailsJson: JSON.stringify(details).slice(0, 4000) },
  }).catch(() => {});
}

export async function ingestDocument(input: IngestInput): Promise<IngestResult> {
  const collection = String(input.collection ?? "");
  const title = String(input.title ?? "Untitled").trim().slice(0, 300) || "Untitled";
  const source = input.sourceUrl ?? input.sourceFile ?? title;

  if (!isCollection(collection)) {
    const job = await createJob(collection, source);
    await updateJob(job.id, { status: "FAILED", stage: "FAILED", error: "UNKNOWN_COLLECTION", finishedAt: new Date() });
    return { ok: false, jobId: job.id, status: "FAILED", chunks: 0, duplicates: 0, error: "UNKNOWN_COLLECTION" };
  }
  const accessScope = String(input.accessScope ?? "OFFICE").toUpperCase();
  if (!(ACCESS_SCOPES as readonly string[]).includes(accessScope)) {
    const job = await createJob(collection, source);
    await updateJob(job.id, { status: "FAILED", stage: "FAILED", error: "INVALID_ACCESS_SCOPE", finishedAt: new Date() });
    return { ok: false, jobId: job.id, status: "FAILED", chunks: 0, duplicates: 0, error: "INVALID_ACCESS_SCOPE" };
  }
  const department = String(input.department ?? "GENERAL").trim().toUpperCase().slice(0, 60) || "GENERAL";
  const ownerKey = String(input.ownerKey ?? "OWNER").trim().slice(0, 80) || "OWNER";

  const job = await createJob(collection, source, { uploadId: input.uploadId ?? undefined, sourceFile: input.sourceFile ?? undefined });
  const warnings: string[] = [];

  try {
    await updateJob(job.id, { stage: "VERIFY", progress: 10, recordsIn: 1 });

    const verified = input.verified === true;
    const validationStatus = input.validationStatus ?? (verified ? "VERIFIED" : "UNVERIFIED");
    const trustLevel = input.trustLevel ?? (verified ? "REVIEWED" : "UNTRUSTED");
    const safeTrust = (collection === "CONSTITUTIONAL_GOVERNANCE" && verified) ? "TRUSTED" : trustLevel;

    await updateJob(job.id, { stage: "EXTRACT", progress: 20 });
    const rawContent = input.content ?? "";
    if (!cleanContent(rawContent) && !(input.pages?.length)) {
      await updateJob(job.id, { status: "SKIPPED", stage: "FAILED", error: "EMPTY_CONTENT", progress: 100, finishedAt: new Date() });
      return { ok: false, jobId: job.id, status: "SKIPPED", chunks: 0, duplicates: 0, error: "EMPTY_CONTENT" };
    }
    // Normalise pages; when explicit pages are absent, the content is one logical page.
    const pages: ExtractedPage[] = input.pages?.length
      ? input.pages.map((p) => ({ pageNo: p.pageNo ?? null, section: p.section ?? null, text: cleanContent(p.text) })).filter((p) => p.text)
      : [{ pageNo: null, section: null, text: cleanContent(rawContent) }];
    const cleaned = cleanContent(pages.map((p) => p.text).join("\n\n")) || cleanContent(rawContent);
    if (!cleaned) {
      await updateJob(job.id, { status: "SKIPPED", stage: "FAILED", error: "EMPTY_CONTENT", progress: 100, finishedAt: new Date() });
      return { ok: false, jobId: job.id, status: "SKIPPED", chunks: 0, duplicates: 0, error: "EMPTY_CONTENT" };
    }

    await updateJob(job.id, { stage: "CLEAN", progress: 28 });
    const contentHash = sha256(cleaned);

    await updateJob(job.id, { stage: "DEDUP", progress: 35 });
    if (input.dedupe !== false && !input.replaceDocumentId) {
      const existingByHash = await db.knowledgeDocument.findFirst({ where: { collection, contentHash } });
      if (existingByHash) {
        await updateJob(job.id, {
          status: "DUPLICATE", stage: "DONE", progress: 100, duplicates: 1, documentId: existingByHash.id,
          finishedAt: new Date(), detailJson: JSON.stringify({ existingDocumentId: existingByHash.id }),
        });
        return { ok: true, documentId: existingByHash.id, jobId: job.id, status: "DUPLICATE", chunks: 0, duplicates: 1 };
      }
      if (input.sourceUrl) {
        const existingBySource = await db.knowledgeDocument.findFirst({
          where: { collection, sourceUrl: input.sourceUrl, version: input.version ?? "1.0.0" },
        });
        if (existingBySource) {
          await updateJob(job.id, {
            status: "DUPLICATE", stage: "DONE", progress: 100, duplicates: 1, documentId: existingBySource.id,
            finishedAt: new Date(), detailJson: JSON.stringify({ existingDocumentId: existingBySource.id }),
          });
          return { ok: true, documentId: existingBySource.id, jobId: job.id, status: "DUPLICATE", chunks: 0, duplicates: 1 };
        }
      }
    }

    await updateJob(job.id, { stage: "CHUNK", progress: 42 });
    const drafts = chunkPages(pages);
    if (!drafts.length) {
      await updateJob(job.id, { status: "SKIPPED", stage: "FAILED", error: "NO_CHUNKS", progress: 100, finishedAt: new Date() });
      return { ok: false, jobId: job.id, status: "SKIPPED", chunks: 0, duplicates: 0, error: "NO_CHUNKS" };
    }

    await updateJob(job.id, { stage: "EMBED", progress: 52 });
    const embCfg = embeddingConfig();
    const emb = await embedTextsStrict(drafts.map((d) => d.text));
    let embeddings: number[][] | null = null;
    if (emb.ok) {
      embeddings = emb.embeddings;
      // Validate the vector collection before writing any document rows.
      const ensured = await ensureVectorCollection({
        dimensions: emb.dimension, embeddingModel: emb.model, embeddingVersion: emb.version,
      });
      if (!ensured.ok) {
        await updateJob(job.id, {
          status: "FAILED", stage: "FAILED", progress: 100,
          error: ensured.error ?? "VECTOR_COLLECTION_ERROR", finishedAt: new Date(),
        });
        return { ok: false, jobId: job.id, status: "FAILED", chunks: 0, duplicates: 0, error: ensured.error ?? "VECTOR_COLLECTION_ERROR" };
      }
    } else if (emb.code === "EMBEDDING_DISABLED") {
      warnings.push("EMBEDDING_DISABLED: keyword-only ingestion (indexStatus PARTIAL)");
    } else {
      // Never fabricate vectors: stop ingestion and report the real failure.
      const error = `${emb.code}: ${emb.error}`.slice(0, 500);
      await updateJob(job.id, { status: "FAILED", stage: "FAILED", progress: 100, error, finishedAt: new Date() });
      await audit("KNOWLEDGE_INGEST_FAILED", `Embedding failed for "${title}"`, { collection, code: emb.code, jobId: job.id });
      return { ok: false, jobId: job.id, status: "FAILED", chunks: 0, duplicates: 0, error };
    }

    await updateJob(job.id, { stage: "STORE", progress: 65 });
    // Re-index mode: remove the previous chunks/vectors/keyword rows of this document.
    let docId = input.replaceDocumentId;
    if (docId) {
      const old = await db.knowledgeDocument.findUnique({ where: { id: docId } });
      if (!old) {
        await updateJob(job.id, { status: "FAILED", stage: "FAILED", error: "DOCUMENT_NOT_FOUND", finishedAt: new Date() });
        return { ok: false, jobId: job.id, status: "FAILED", chunks: 0, duplicates: 0, error: "DOCUMENT_NOT_FOUND" };
      }
      await removeDocumentIndex(docId);
    }

    const docData = {
      collection,
      title,
      content: cleaned.slice(0, 500_000),
      sourceUrl: input.sourceUrl ?? null,
      sourceType: input.sourceType ?? "INTERNAL",
      repoName: input.repoName ?? null,
      commitSha: input.commitSha ?? null,
      version: input.version ?? "1.0.0",
      licence: input.licence ?? null,
      validationStatus,
      trustLevel: safeTrust,
      knowledgeLayer: input.knowledgeLayer ?? "SOURCE",
      evidenceLabel: input.evidenceLabel ?? validationStatus,
      formulaText: input.formulaText ?? null,
      strategyName: input.strategyName ?? null,
      indicatorName: input.indicatorName ?? null,
      experimentId: input.experimentId ?? null,
      contentHash,
      chunkCount: drafts.length,
      embeddingModel: embeddings ? embCfg.model : "",
      embeddingVersion: embeddings ? embCfg.version : "",
      embeddingDim: embeddings ? embCfg.dimension : 0,
      metadataJson: JSON.stringify(input.metadata ?? {}),
      department,
      accessScope,
      ownerKey,
      sourceFile: input.sourceFile ?? null,
      mimeType: input.mimeType ?? null,
      pageCount: pages.length,
      indexStatus: embeddings ? "INDEXING" : "PARTIAL",
      keywordIndexed: false,
      sourceId: input.sourceId ?? null,
    };

    let doc: any;
    if (docId) {
      doc = await db.knowledgeDocument.update({ where: { id: docId }, data: docData });
    } else {
      doc = await db.knowledgeDocument.create({ data: docData });
    }
    await updateJob(job.id, { documentId: doc.id, recordsStored: 1 });

    // Chunk rows (embedding stored in SQLite for portability + traceability).
    const created: Array<{ row: any; draft: ChunkDraft; emb: number[] | null }> = [];
    for (let i = 0; i < drafts.length; i++) {
      const d = drafts[i];
      const vec = embeddings ? embeddings[i] : null;
      const chunkMeta = {
        documentId: doc.id,
        chunkId: "",
        chunkNo: i,
        sourceFile: input.sourceFile ?? null,
        sourceUrl: input.sourceUrl ?? null,
        pageNo: d.pageNo,
        section: d.section,
        category: collection,
        department,
        accessScope,
        ownerKey,
        timestamp: new Date().toISOString(),
        contentHash: d.contentHash,
        embeddingModel: embeddings ? embCfg.model : "",
        embeddingVersion: embeddings ? embCfg.version : "",
        embeddingDim: embeddings ? embCfg.dimension : 0,
        validationStatus,
        trustLevel: safeTrust,
        version: input.version ?? "1.0.0",
        indexStatus: embeddings ? "INDEXED" : "PARTIAL",
        title,
      };
      const row = await db.knowledgeChunkK.create({
        data: {
          documentId: doc.id,
          collection,
          chunkNo: i,
          content: d.text,
          contentHash: d.contentHash,
          embeddingJson: vec ? JSON.stringify(vec) : "",
          metadataJson: JSON.stringify(chunkMeta),
          pageNo: d.pageNo,
          section: d.section,
          tokenCount: Math.ceil(d.text.length / 4),
          embeddingModel: embeddings ? embCfg.model : "",
          embeddingDim: embeddings ? embCfg.dimension : 0,
        },
      });
      chunkMeta.chunkId = row.id;
      await db.knowledgeChunkK.update({ where: { id: row.id }, data: { metadataJson: JSON.stringify(chunkMeta) } });
      created.push({ row, draft: d, emb: vec });
    }

    // Keyword index (FTS5 BM25)
    await updateJob(job.id, { stage: "KEYWORD", progress: 78 });
    let keywordCount = 0;
    for (const c of created) {
      const r = await indexChunkKeyword({ chunkId: c.row.id, documentId: doc.id, collection, department, content: c.draft.text });
      if (r.ok) keywordCount++;
      else warnings.push(`KEYWORD_INDEX_FAILED: ${r.error ?? "unknown"}`);
    }

    // Vector index
    let vectorCount = 0;
    let vectorError: string | undefined;
    if (embeddings) {
      await updateJob(job.id, { stage: "VECTOR", progress: 86 });
      const points = created.filter((c) => c.emb).map((c) => ({
        id: c.row.id,
        vector: c.emb as number[],
        documentId: doc.id,
        namespace: collection,
        model: embCfg.model,
        version: embCfg.version,
        payload: {
          documentId: doc.id, chunkId: c.row.id, collection, namespace: collection, chunkNo: c.row.chunkNo,
          pageNo: c.draft.pageNo, section: c.draft.section, title,
          sourceUrl: input.sourceUrl ?? null, sourceFile: input.sourceFile ?? null,
          version: input.version ?? "1.0.0", validationStatus, trustLevel: safeTrust,
          department, accessScope, ownerKey, sourceType: input.sourceType ?? "INTERNAL",
          embeddingModel: embCfg.model, embeddingVersion: embCfg.version, embeddingDim: embCfg.dimension,
        },
      }));
      if (points.length) {
        const vr = await upsertVectors(points);
        if (vr.ok) vectorCount = vr.count;
        else vectorError = vr.error ?? "VECTOR_UPSERT_FAILED";
      }
    }

    // Final document status reflects reality (never claims indexed if a store failed).
    if (vectorError) warnings.push(`VECTOR_INDEX_FAILED: ${vectorError}`);
    if (!embeddings) warnings.push("VECTOR_INDEX_SKIPPED: embeddings disabled");
    let indexStatus: string;
    if (embeddings && !vectorError && created.length === vectorCount) indexStatus = "INDEXED";
    else if (!embeddings) indexStatus = "PARTIAL";
    else indexStatus = "INDEX_ERROR";

    await db.knowledgeDocument.update({
      where: { id: doc.id },
      data: { indexStatus, keywordIndexed: keywordCount === created.length, chunkCount: created.length },
    });

    await updateJob(job.id, { stage: "EVALUATE", progress: 95 });
    const detail = {
      chunks: created.length,
      embedded: embeddings ? embeddings.length : 0,
      vectorStored: vectorCount,
      keywordIndexed: keywordCount,
      embeddingModel: embeddings ? embCfg.model : null,
      embeddingVersion: embeddings ? embCfg.version : null,
      embeddingDim: embeddings ? embCfg.dimension : 0,
      pages: pages.length,
      warnings,
      avgChunkChars: Math.round(created.reduce((a, c) => a + c.row.content.length, 0) / Math.max(1, created.length)),
    };

    if (vectorError) {
      await updateJob(job.id, {
        status: "FAILED", stage: "FAILED", progress: 100, recordsStored: 1,
        error: `VECTOR_INDEX_FAILED: ${vectorError}`.slice(0, 500), finishedAt: new Date(), detailJson: JSON.stringify(detail),
      });
      await audit("KNOWLEDGE_VECTOR_INDEX_FAILED", `Vector index failed for "${title}"`, { documentId: doc.id, collection, error: vectorError });
      return {
        ok: false, documentId: doc.id, jobId: job.id, status: "FAILED", chunks: created.length, duplicates: 0,
        vectors: 0, keywords: keywordCount, error: `VECTOR_INDEX_FAILED: ${vectorError}`, warnings,
      };
    }

    const finalStatus = embeddings ? "STORED" : "PARTIAL";
    await updateJob(job.id, {
      status: embeddings ? "COMPLETED" : "SKIPPED",
      stage: embeddings ? "DONE" : "KEYWORD_ONLY",
      progress: 100, recordsIn: 1, recordsStored: 1,
      finishedAt: new Date(), detailJson: JSON.stringify(detail),
    });
    await audit("KNOWLEDGE_INGESTED", `Ingested "${title}" into ${collection}`, {
      documentId: doc.id, collection, chunks: created.length, vectors: vectorCount, keywords: keywordCount,
      embeddingModel: embeddings ? embCfg.model : null, department, accessScope, sourceFile: input.sourceFile ?? null,
    });

    return {
      ok: embeddings ? true : false,
      documentId: doc.id, jobId: job.id, status: finalStatus,
      chunks: created.length, duplicates: 0, vectors: vectorCount, keywords: keywordCount,
      ...(embeddings ? {} : { error: "EMBEDDING_DISABLED" }), warnings,
    };
  } catch (e: any) {
    const error = String(e?.message ?? e).slice(0, 500);
    await updateJob(job.id, { status: "FAILED", stage: "FAILED", progress: 100, error, finishedAt: new Date() });
    return { ok: false, jobId: job.id, status: "FAILED", chunks: 0, duplicates: 0, error: error.slice(0, 200), warnings };
  }
}

/** Remove indexes (chunks, FTS keyword rows, vector records) for a document, keeping the document row. */
export async function removeDocumentIndex(documentId: string): Promise<{ ok: boolean; vectorError?: string }> {
  const vec = await deleteVectorsByDocument(documentId).catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
  await deleteDocumentKeyword(documentId).catch(() => {});
  await db.knowledgeChunkK.deleteMany({ where: { documentId } });
  return { ok: true, vectorError: vec.ok ? undefined : vec.error };
}

/** Full delete: indexes + document row (cascade removes chunks). */
export async function deleteDocumentCompletely(id: string): Promise<{ ok: boolean; error?: string }> {
  const doc = await db.knowledgeDocument.findUnique({ where: { id } });
  if (!doc) return { ok: false, error: "NOT_FOUND" };
  const removed = await removeDocumentIndex(id);
  await db.knowledgeDocument.delete({ where: { id } });
  await audit("KNOWLEDGE_DELETED", `Deleted document "${doc.title}"`, { documentId: id, collection: doc.collection, vectorError: removed.vectorError ?? null });
  if (removed.vectorError) return { ok: false, error: `VECTOR_DELETE_FAILED: ${removed.vectorError}` };
  return { ok: true };
}

/** Full upload pipeline: extract → clean → chunk → embed → index (vector + keyword). */
export async function ingestFileBuffer(input: {
  filename: string;
  buffer: Buffer;
  collection: string;
  title?: string;
  department?: string;
  accessScope?: string;
  ownerKey?: string;
  sourceType?: string;
  validationStatus?: string;
  trustLevel?: string;
  version?: string;
  verified?: boolean;
  metadata?: Record<string, any>;
  uploadId?: string;
  sourceId?: string;
}): Promise<{ ok: boolean; extraction?: { format: string; pages: number; title?: string }; result?: IngestResult; error?: string; code?: string; needsOcr?: boolean }> {
  const safeName = input.filename.split(/[\\/]/).pop() || "upload";
  const extracted = extractDocument({ filename: safeName, buffer: input.buffer });
  if (!extracted.ok) {
    return { ok: false, error: extracted.error, code: extracted.code, needsOcr: extracted.needsOcr };
  }
  const title = (input.title?.trim() || extracted.title || safeName.replace(/\.[^.]+$/, "")).slice(0, 300);
  const mimeByExt: Record<string, string> = {
    ".pdf": "application/pdf", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".csv": "text/csv",
    ".html": "text/html", ".htm": "text/html", ".md": "text/markdown", ".markdown": "text/markdown", ".txt": "text/plain",
  };
  const ext = "." + (safeName.split(".").pop() ?? "").toLowerCase();
  const result = await ingestDocument({
    collection: input.collection,
    title,
    content: extracted.text,
    pages: extracted.pages,
    sourceType: input.sourceType ?? "DOCUMENT",
    sourceFile: safeName,
    mimeType: mimeByExt[ext] ?? "application/octet-stream",
    sourceHash: sha256(input.buffer.toString("base64")).slice(0, 64),
    version: input.version ?? "1.0.0",
    validationStatus: input.validationStatus ?? "UNVERIFIED",
    trustLevel: input.trustLevel ?? "REVIEWED",
    verified: input.verified === true,
    department: input.department,
    accessScope: input.accessScope,
    ownerKey: input.ownerKey,
    metadata: { ...(input.metadata ?? {}), format: extracted.format, bytes: input.buffer.length, sourceHash: sha256(input.buffer.toString("base64")) },
    uploadId: input.uploadId,
    sourceId: input.sourceId,
  });
  return {
    ok: result.status === "STORED",
    extraction: { format: extracted.format, pages: extracted.pages.length, title },
    result,
    ...(result.ok ? {} : { error: result.error, code: result.status === "DUPLICATE" ? "DUPLICATE" : result.error }),
  };
}

export async function ingestBatch(inputs: IngestInput[]): Promise<{ results: IngestResult[]; totalStored: number; totalDuplicates: number; totalFailed: number }> {
  const results: IngestResult[] = [];
  let totalStored = 0, totalDuplicates = 0, totalFailed = 0;
  const BATCH = 5;
  for (let i = 0; i < inputs.length; i += BATCH) {
    const slice = inputs.slice(i, i + BATCH);
    for (const inp of slice) {
      const r = await ingestDocument(inp);
      results.push(r);
      if (r.status === "STORED") totalStored++;
      else if (r.status === "DUPLICATE") totalDuplicates++;
      else totalFailed++;
    }
  }
  return { results, totalStored, totalDuplicates, totalFailed };
}

/** Recover jobs left RUNNING by a crash/restart. Marks them FAILED (INTERRUPTED) so they can be retried. */
export async function recoverInterruptedJobs(opts: { staleMs?: number } = {}): Promise<{ recovered: number; ids: string[] }> {
  const staleMs = opts.staleMs ?? 10 * 60 * 1000;
  const cutoff = new Date(Date.now() - staleMs);
  const stale = await db.knowledgeIngestionJob.findMany({
    where: { status: "RUNNING", startedAt: { lt: cutoff } },
    select: { id: true },
  });
  for (const j of stale) {
    await db.knowledgeIngestionJob.update({
      where: { id: j.id },
      data: { status: "FAILED", stage: "FAILED", error: "INTERRUPTED_BY_RESTART", finishedAt: new Date(), progress: 100 },
    });
  }
  const stuckDocs = await db.knowledgeDocument.findMany({ where: { indexStatus: "INDEXING", updatedAt: { lt: cutoff } }, select: { id: true } });
  for (const d of stuckDocs) {
    // Only mark INDEX_ERROR when no chunks were actually written for this document.
    const chunks = await db.knowledgeChunkK.count({ where: { documentId: d.id } });
    await db.knowledgeDocument.update({
      where: { id: d.id },
      data: { indexStatus: chunks > 0 ? "INDEXED" : "INDEX_ERROR" },
    }).catch(() => {});
  }
  return { recovered: stale.length, ids: stale.map((j) => j.id) };
}
