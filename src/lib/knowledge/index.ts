import "server-only";
import { db } from "@/lib/db";
import { KNOWLEDGE_COLLECTIONS, COLLECTION_LABELS } from "./collections";
import { embeddingStatus, embeddingConfig } from "./embeddings";
import { vectorStatus, vectorDbConfig } from "./vectorstore";
import { ensureKnowledgePermissions, listAllPermissions } from "./permissions";
import { ingestDocument, ingestBatch } from "./ingestion";
import { seedBookCatalog, bookCatalogStats } from "./books";
import { searchKnowledge, evaluateRetrieval } from "./retrieval";

export * from "./collections";
export * from "./embeddings";
export * from "./vectorstore";
export * from "./permissions";
export * from "./ingestion";
export * from "./retrieval";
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
  const [docs, chunks, jobs, failedJobs, perms] = await Promise.all([
    db.knowledgeDocument.count(),
    db.knowledgeChunkK.count(),
    db.knowledgeIngestionJob.count(),
    db.knowledgeIngestionJob.count({ where: { status: "FAILED" } }),
    db.knowledgePermission.count(),
  ]);
  const byCollection = await db.knowledgeDocument.groupBy({ by: ["collection"], _count: { _all: true } });
  const collectionStats = KNOWLEDGE_COLLECTIONS.map((c) => ({
    collection: c,
    label: COLLECTION_LABELS[c],
    documents: byCollection.find((b) => b.collection === c)?._count._all ?? 0,
  }));
  const emb = await embeddingStatus();
  const vec = await vectorStatus();
  return {
    documents: docs,
    chunks,
    jobs,
    failedJobs,
    permissions: perms,
    collections: collectionStats,
    embedding: emb,
    vector: vec,
    vectorEnabled: vectorDbConfig().enabled,
    embeddingEnabled: embeddingConfig().enabled,
    books: await bookCatalogStats(),
  };
}

export async function kisCollections() {
  await ensureKnowledgePermissions();
  const byCollection = await db.knowledgeDocument.groupBy({ by: ["collection"], _count: { _all: true } });
  const chunkCounts = await db.knowledgeChunkK.groupBy({ by: ["collection"], _count: { _all: true } });
  return KNOWLEDGE_COLLECTIONS.map((c) => ({
    collection: c,
    label: COLLECTION_LABELS[c],
    documents: byCollection.find((b) => b.collection === c)?._count._all ?? 0,
    chunks: chunkCounts.find((b) => b.collection === c)?._count._all ?? 0,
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
  // Approximate storage: content lengths.
  const docs = await db.knowledgeDocument.findMany({ select: { content: true } });
  const chunks = await db.knowledgeChunkK.findMany({ select: { content: true, embeddingJson: true } });
  const docBytes = docs.reduce((a, d) => a + (d.content?.length ?? 0), 0);
  const chunkBytes = chunks.reduce((a, c) => a + (c.content?.length ?? 0), 0);
  const embBytes = chunks.reduce((a, c) => a + (c.embeddingJson?.length ?? 0), 0);
  return { documents: docs.length, chunks: chunks.length, documentChars: docBytes, chunkChars: chunkBytes, embeddingChars: embBytes, approxBytes: docBytes + chunkBytes + embBytes };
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
      createdAt: true, updatedAt: true, metadataJson: true,
    },
  });
}

export async function deleteDocument(id: string) {
  const doc = await db.knowledgeDocument.findUnique({ where: { id } });
  if (!doc) return { ok: false, error: "NOT_FOUND" };
  await db.knowledgeDocument.delete({ where: { id } });
  // Vector cleanup best-effort: delete chunk vectors.
  const { deleteVectors } = await import("./vectorstore");
  const chunks = await db.knowledgeChunkK.findMany({ where: { documentId: id }, select: { id: true } }).catch(() => []);
  await deleteVectors(chunks.map((c) => c.id));
  return { ok: true, id };
}

export async function reindexDocument(id: string) {
  const doc = await db.knowledgeDocument.findUnique({ where: { id } });
  if (!doc) return { ok: false, error: "NOT_FOUND" };
  // Re-ingest from stored content.
  const { ingestDocument } = await import("./ingestion");
  const res = await ingestDocument({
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
    verified: doc.validationStatus === "VERIFIED",
    metadata: safeJson(doc.metadataJson),
  });
  return res;
}

function safeJson(s: string) {
  try { return JSON.parse(s); } catch { return {}; }
}

export { ingestDocument, ingestBatch, searchKnowledge, evaluateRetrieval };
