import "server-only";
import { db } from "@/lib/db";
import { KNOWLEDGE_COLLECTIONS, COLLECTION_LABELS } from "./collections";
import { embeddingStatus, embeddingConfig, embeddingFingerprint } from "./embeddings";
import { vectorStatus, vectorDbConfig, bumpIndexVersion } from "./vectorstore";
import { keywordIndexStats, rebuildKeywordIndex } from "./keyword";
import { ensureKnowledgePermissions, listAllPermissions } from "./permissions";
import { ingestDocument, ingestBatch, ingestFileBuffer, deleteDocumentCompletely, recoverInterruptedJobs, removeDocumentIndex } from "./ingestion";
import { seedBookCatalog, bookCatalogStats } from "./books";
import { searchKnowledge, searchKnowledgeDetailed, evaluateRetrieval } from "./retrieval";
import { backupKnowledge, restoreKnowledge, listKnowledgeBackups } from "./backup";
import { retrieveForAgent, listAgentKnowledgeProfiles } from "./agents";

export * from "./collections";
export * from "./embeddings";
export * from "./vectorstore";
export * from "./permissions";
export * from "./ingestion";
export * from "./retrieval";
export * from "./keyword";
export * from "./extract";
export * from "./context";
export * from "./agents";
export * from "./backup";
export * from "./books";
export * from "./trading";
export * from "../skills";
export * from "../discovery";
export * from "../compliance";
export * from "../documentation";
export * from "../agents/registry";
export * from "./relations";
export * from "../routing";
export * from "../upload";
export * from "../boss/notifications";
export * from "../communication";

export async function kisStatus() {
  await ensureKnowledgePermissions();
  await seedBookCatalog();
  const [docs, chunks, jobs, failedJobs, perms, vectorRecords] = await Promise.all([
    db.knowledgeDocument.count(),
    db.knowledgeChunkK.count(),
    db.knowledgeIngestionJob.count(),
    db.knowledgeIngestionJob.count({ where: { status: "FAILED" } }),
    db.knowledgePermission.count(),
    db.vectorRecord.count().catch(() => 0),
  ]);
  const byCollection = await db.knowledgeDocument.groupBy({ by: ["collection"], _count: { _all: true } });
  const collectionStats = KNOWLEDGE_COLLECTIONS.map((c) => ({
    collection: c,
    label: COLLECTION_LABELS[c],
    documents: byCollection.find((b) => b.collection === c)?._count._all ?? 0,
  }));
  const emb = await embeddingStatus();
  const vec = await vectorStatus();
  const kw = await keywordIndexStats();
  const byIndexStatus = await db.knowledgeDocument.groupBy({ by: ["indexStatus"], _count: { _all: true } }).catch(() => []);
  const byDepartment = await db.knowledgeDocument.groupBy({ by: ["department"], _count: { _all: true } }).catch(() => []);
  return {
    documents: docs,
    chunks,
    jobs,
    failedJobs,
    permissions: perms,
    collections: collectionStats,
    embedding: emb,
    vector: vec,
    vectorEnabled: true,
    embeddingEnabled: emb.enabled,
    vectorRecords,
    keyword: kw,
    indexStatus: Object.fromEntries(byIndexStatus.map((b: any) => [b.indexStatus, b._count._all])),
    departments: Object.fromEntries(byDepartment.map((b: any) => [b.department, b._count._all])),
    embeddingFingerprint: embeddingFingerprint(),
    books: await bookCatalogStats(),
  };
}

export async function kisHealth() {
  const [status, vec, emb, kw, recovered] = await Promise.all([
    kisStatus(),
    vectorStatus(),
    embeddingStatus(),
    keywordIndexStats(),
    recoverInterruptedJobs().catch(() => ({ recovered: 0, ids: [] })),
  ]);
  const vectorState = vec.state; // ONLINE | OFFLINE | DEGRADED | INDEX_ERROR | UNKNOWN
  const embeddingState = emb.state; // ONLINE | OFFLINE | MODEL_UNAVAILABLE | DEGRADED | DISABLED
  const overall =
    vectorState === "ONLINE" && (embeddingState === "ONLINE" || embeddingState === "DISABLED") && kw.ok
      ? "ONLINE"
      : vectorState === "OFFLINE" || embeddingState === "OFFLINE"
        ? "DEGRADED"
        : "DEGRADED";
  return {
    state: overall,
    backend: vec.provider,
    vector: vec,
    embedding: emb,
    keyword: kw,
    ingestion: { totalJobs: status.jobs, failedJobs: status.failedJobs, recoveredOnCheck: recovered.recovered },
    documents: status.documents,
    chunks: status.chunks,
    indexStatus: status.indexStatus,
    storage: await kisStorageUsage(),
    checkedAt: new Date().toISOString(),
  };
}

export async function kisCollections() {
  await ensureKnowledgePermissions();
  const byCollection = await db.knowledgeDocument.groupBy({ by: ["collection"], _count: { _all: true } });
  const chunkCounts = await db.knowledgeChunkK.groupBy({ by: ["collection"], _count: { _all: true } });
  const vectorCounts = await db.vectorRecord.groupBy({ by: ["namespace"], _count: { _all: true } }).catch(() => []);
  return KNOWLEDGE_COLLECTIONS.map((c) => ({
    collection: c,
    label: COLLECTION_LABELS[c],
    documents: byCollection.find((b) => b.collection === c)?._count._all ?? 0,
    chunks: chunkCounts.find((b) => b.collection === c)?._count._all ?? 0,
    vectors: (vectorCounts as any[]).find((b) => b.namespace === c)?._count._all ?? 0,
  }));
}

export async function kisJobs(limit = 50) {
  return db.knowledgeIngestionJob.findMany({ orderBy: { startedAt: "desc" }, take: limit });
}

export async function kisFailedJobs(limit = 50) {
  return db.knowledgeIngestionJob.findMany({ where: { status: "FAILED" }, orderBy: { startedAt: "desc" }, take: limit });
}

export async function kisRetrievalActivity(limit = 50) {
  return db.knowledgeRetrievalLog.findMany({ orderBy: { createdAt: "desc" }, take: limit });
}

export async function kisStorageUsage() {
  const docs = await db.knowledgeDocument.findMany({ select: { content: true } });
  const chunks = await db.knowledgeChunkK.findMany({ select: { content: true, embeddingJson: true } });
  const vectors = await db.vectorRecord.findMany({ select: { vectorJson: true } }).catch(() => []);
  const docBytes = docs.reduce((a, d) => a + (d.content?.length ?? 0), 0);
  const chunkBytes = chunks.reduce((a, c) => a + (c.content?.length ?? 0), 0);
  const embBytes = chunks.reduce((a, c) => a + (c.embeddingJson?.length ?? 0), 0);
  const vectorBytes = vectors.reduce((a, v) => a + (v.vectorJson?.length ?? 0), 0);
  let dbFileBytes: number | null = null;
  try {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const url = process.env.DATABASE_URL ?? "file:../db/custom.db";
    const p = url.startsWith("file:") ? url.slice(5).split("?")[0] : url;
    const resolved = path.isAbsolute(p) ? p : path.resolve(process.cwd(), "prisma", p);
    if (fs.existsSync(resolved)) dbFileBytes = fs.statSync(resolved).size;
  } catch { /* ignore */ }
  return {
    documents: docs.length,
    chunks: chunks.length,
    vectors: vectors.length,
    documentChars: docBytes,
    chunkChars: chunkBytes,
    embeddingChars: embBytes,
    vectorChars: vectorBytes,
    approxBytes: docBytes + chunkBytes + embBytes + vectorBytes,
    dbFileBytes,
    keyword: await keywordIndexStats(),
  };
}

export async function kisDocuments(collection?: string, limit = 100) {
  return db.knowledgeDocument.findMany({
    where: collection ? { collection } : {},
    orderBy: { updatedAt: "desc" },
    take: limit,
    select: {
      id: true, collection: true, title: true, sourceUrl: true, sourceType: true,
      repoName: true, commitSha: true, version: true, licence: true,
      validationStatus: true, trustLevel: true, chunkCount: true, embeddingModel: true,
      embeddingVersion: true, embeddingDim: true, indexStatus: true, keywordIndexed: true,
      department: true, accessScope: true, ownerKey: true, sourceFile: true, mimeType: true,
      pageCount: true, createdAt: true, updatedAt: true, metadataJson: true,
    },
  });
}

export async function getKnowledgeDocument(id: string) {
  const doc = await db.knowledgeDocument.findUnique({
    where: { id },
    include: {
      chunks: {
        orderBy: { chunkNo: "asc" },
        select: {
          id: true, chunkNo: true, pageNo: true, section: true, content: true, contentHash: true,
          tokenCount: true, embeddingModel: true, embeddingDim: true, metadataJson: true,
        },
      },
    },
  });
  if (!doc) return null;
  return { ...doc, contentPreview: doc.content.slice(0, 4000), contentLength: doc.content.length };
}

export async function deleteDocument(id: string) {
  return deleteDocumentCompletely(id);
}

export async function reindexDocument(id: string) {
  const doc = await db.knowledgeDocument.findUnique({ where: { id } });
  if (!doc) return { ok: false, error: "NOT_FOUND" };
  let metadata: Record<string, any> = {};
  try { metadata = JSON.parse(doc.metadataJson || "{}"); } catch { metadata = {}; }
  return ingestDocument({
    collection: doc.collection,
    title: doc.title,
    content: doc.content,
    sourceUrl: doc.sourceUrl,
    sourceType: doc.sourceType,
    repoName: doc.repoName,
    commitSha: doc.commitSha,
    version: doc.version,
    licence: doc.licence,
    validationStatus: doc.validationStatus,
    trustLevel: doc.trustLevel,
    knowledgeLayer: doc.knowledgeLayer,
    evidenceLabel: doc.evidenceLabel,
    formulaText: doc.formulaText,
    strategyName: doc.strategyName,
    indicatorName: doc.indicatorName,
    experimentId: doc.experimentId,
    verified: doc.validationStatus === "VERIFIED" && doc.trustLevel === "TRUSTED",
    metadata,
    department: doc.department,
    accessScope: doc.accessScope,
    ownerKey: doc.ownerKey,
    sourceFile: doc.sourceFile,
    mimeType: doc.mimeType,
    sourceId: doc.sourceId,
    replaceDocumentId: doc.id,
    dedupe: false,
  });
}

/** Re-embed / re-index documents whose embedding model/version differs from the current config. */
export async function reindexAllDocuments(opts: { onlyStaleModel?: boolean; collection?: string; limit?: number } = {}) {
  const cfg = embeddingConfig();
  const where: any = {};
  if (opts.collection) where.collection = opts.collection;
  const docs = await db.knowledgeDocument.findMany({ where, orderBy: { updatedAt: "asc" }, take: opts.limit ?? 500 });
  const targets = opts.onlyStaleModel
    ? docs.filter((d) => d.embeddingModel !== cfg.model || d.embeddingVersion !== cfg.version || d.embeddingDim !== cfg.dimension)
    : docs;
  const results: Array<{ id: string; title: string; ok: boolean; status: string; chunks: number; error?: string }> = [];
  for (const d of targets) {
    const r: any = await reindexDocument(d.id);
    results.push({ id: d.id, title: d.title, ok: r.ok, status: r.status ?? "FAILED", chunks: r.chunks ?? 0, error: r.error });
  }
  const kw = await rebuildKeywordIndex();
  const version = await bumpIndexVersion();
  return {
    totalDocuments: docs.length,
    reindexed: targets.length,
    succeeded: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
    keywordRebuild: kw,
    indexVersion: version,
  };
}

/** Retry a failed ingestion job by re-indexing its stored document (when available). */
export async function retryIngestionJob(jobId: string) {
  const job = await db.knowledgeIngestionJob.findUnique({ where: { id: jobId } });
  if (!job) return { ok: false, error: "JOB_NOT_FOUND" };
  if (!job.documentId) return { ok: false, error: "NO_STORED_DOCUMENT_FOR_JOB — re-upload the source file" };
  return reindexDocument(job.documentId);
}

function safeJson(s: string) {
  try { return JSON.parse(s); } catch { return {}; }
}

export {
  ingestDocument, ingestBatch, ingestFileBuffer, searchKnowledge, searchKnowledgeDetailed, evaluateRetrieval,
  backupKnowledge, restoreKnowledge, listKnowledgeBackups, retrieveForAgent, listAgentKnowledgeProfiles,
  removeDocumentIndex, recoverInterruptedJobs,
};
