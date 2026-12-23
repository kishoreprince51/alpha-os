import "server-only";
import { db } from "@/lib/db";
import { createHash } from "node:crypto";
import { chunkText } from "@/lib/office/knowledge";
import { embedTexts, embeddingConfig } from "./embeddings";
import { upsertVectors } from "./vectorstore";
import { isCollection, type KnowledgeCollection } from "./collections";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function cleanContent(raw: string): string {
  return String(raw ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/\t/g, " ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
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
  validationStatus?: string; // default UNVERIFIED
  trustLevel?: string; // default UNTRUSTED
  knowledgeLayer?: string; // SOURCE | RESEARCH | VALIDATED
  evidenceLabel?: string;
  formulaText?: string | null;
  strategyName?: string | null;
  indicatorName?: string | null;
  experimentId?: string | null;
  metadata?: Record<string, any>;
  verified?: boolean;
};

export type IngestResult = {
  ok: boolean;
  documentId?: string;
  jobId: string;
  status: string; // STORED | DUPLICATE | SKIPPED | FAILED
  chunks: number;
  duplicates: number;
  error?: string;
};

async function createJob(collection: string, source: string) {
  return db.knowledgeIngestionJob.create({
    data: { collection, source, stage: "DISCOVER", status: "RUNNING", startedAt: new Date() },
  });
}

async function updateJob(id: string, patch: any) {
  await db.knowledgeIngestionJob.update({ where: { id }, data: patch }).catch(() => {});
}

export async function ingestDocument(input: IngestInput): Promise<IngestResult> {
  const collection = input.collection;
  if (!isCollection(collection)) {
    const job = await createJob(collection, input.sourceUrl ?? input.title);
    await updateJob(job.id, { status: "FAILED", stage: "FAILED", error: "UNKNOWN_COLLECTION", finishedAt: new Date() });
    return { ok: false, jobId: job.id, status: "FAILED", chunks: 0, duplicates: 0, error: "UNKNOWN_COLLECTION" };
  }

  const job = await createJob(collection, input.sourceUrl ?? input.title);
  const source = input.sourceUrl ?? input.title;

  try {
    await updateJob(job.id, { stage: "VERIFY", recordsIn: 1 });

    // Source verification: untrusted by default unless explicitly verified.
    const verified = input.verified === true;
    const validationStatus = input.validationStatus ?? (verified ? "VERIFIED" : "UNVERIFIED");
    const trustLevel = input.trustLevel ?? (verified ? "REVIEWED" : "UNTRUSTED");

    // Do not index unverified/malicious repo instructions as trusted system instructions.
    // trustLevel stays UNTRUSTED unless verified; collection of governance docs may be TRUSTED only if verified.
    const safeTrust = (collection === "CONSTITUTIONAL_GOVERNANCE" && verified) ? "TRUSTED" : trustLevel;

    await updateJob(job.id, { stage: "EXTRACT" });
    const cleaned = cleanContent(input.content);
    if (!cleaned) {
      await updateJob(job.id, { status: "SKIPPED", stage: "FAILED", error: "EMPTY_CONTENT", finishedAt: new Date() });
      return { ok: false, jobId: job.id, status: "SKIPPED", chunks: 0, duplicates: 0, error: "EMPTY_CONTENT" };
    }

    await updateJob(job.id, { stage: "CLEAN" });
    const contentHash = sha256(cleaned);

    await updateJob(job.id, { stage: "DEDUP" });
    // Dedup by content hash within collection.
    const existingByHash = await db.knowledgeDocument.findFirst({
      where: { collection, contentHash },
    });
    if (existingByHash) {
      await updateJob(job.id, { status: "DUPLICATE", stage: "DONE", duplicates: 1, finishedAt: new Date(), detailJson: JSON.stringify({ existingDocumentId: existingByHash.id }) });
      return { ok: true, documentId: existingByHash.id, jobId: job.id, status: "DUPLICATE", chunks: 0, duplicates: 1 };
    }
    // Dedup by sourceUrl + version.
    if (input.sourceUrl) {
      const existingBySource = await db.knowledgeDocument.findFirst({
        where: { collection, sourceUrl: input.sourceUrl, version: input.version ?? "1.0.0" },
      });
      if (existingBySource) {
        await updateJob(job.id, { status: "DUPLICATE", stage: "DONE", duplicates: 1, finishedAt: new Date(), detailJson: JSON.stringify({ existingDocumentId: existingBySource.id }) });
        return { ok: true, documentId: existingBySource.id, jobId: job.id, status: "DUPLICATE", chunks: 0, duplicates: 1 };
      }
    }

    await updateJob(job.id, { stage: "CHUNK" });
    const chunks = chunkText(cleaned);
    if (!chunks.length) {
      await updateJob(job.id, { status: "SKIPPED", stage: "FAILED", error: "NO_CHUNKS", finishedAt: new Date() });
      return { ok: false, jobId: job.id, status: "SKIPPED", chunks: 0, duplicates: 0, error: "NO_CHUNKS" };
    }

    await updateJob(job.id, { stage: "EMBED" });
    const embeddings = await embedTexts(chunks);

    await updateJob(job.id, { stage: "STORE" });
    const doc = await db.knowledgeDocument.create({
      data: {
        collection,
        title: input.title,
        content: cleaned.slice(0, 200000),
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
        chunkCount: chunks.length,
        embeddingModel: embeddings ? embeddingConfig().model : "",
        metadataJson: JSON.stringify(input.metadata ?? {}),
      },
    });

    const chunkRows: any[] = [];
    for (let i = 0; i < chunks.length; i++) {
      const emb = embeddings && embeddings[i] ? embeddings[i] : null;
      const row = await db.knowledgeChunkK.create({
        data: {
          documentId: doc.id,
          collection,
          chunkNo: i,
          content: chunks[i],
          contentHash: sha256(chunks[i]),
          embeddingJson: emb ? JSON.stringify(emb) : "",
          metadataJson: JSON.stringify({ sourceUrl: input.sourceUrl ?? null, version: input.version ?? "1.0.0", title: input.title }),
        },
      });
      chunkRows.push({ row, emb, content: chunks[i] });
    }

    // Vector storage (optional).
    if (embeddings) {
      const points = chunkRows
        .filter((c) => c.emb)
        .map((c) => ({
          id: c.row.id,
          vector: c.emb as number[],
          payload: { documentId: doc.id, collection, chunkNo: c.row.chunkNo, title: input.title, sourceUrl: input.sourceUrl ?? null, version: input.version ?? "1.0.0" },
        }));
      if (points.length) await upsertVectors(points);
    }

    await updateJob(job.id, { stage: "EVALUATE" });
    // Retrieval quality evaluation: basic integrity check.
    const evalDetail = {
      chunks: chunks.length,
      embedded: embeddings ? embeddings.length : 0,
      vectorStored: embeddings ? chunkRows.filter((c) => c.emb).length : 0,
      avgChunkChars: Math.round(chunks.reduce((a, c) => a + c.length, 0) / chunks.length),
    };

    await updateJob(job.id, {
      status: "COMPLETED",
      stage: "DONE",
      recordsIn: 1,
      recordsStored: 1,
      finishedAt: new Date(),
      detailJson: JSON.stringify(evalDetail),
    });

    return { ok: true, documentId: doc.id, jobId: job.id, status: "STORED", chunks: chunks.length, duplicates: 0 };
  } catch (e: any) {
    await updateJob(job.id, { status: "FAILED", stage: "FAILED", error: String(e?.message ?? e).slice(0, 500), finishedAt: new Date() });
    return { ok: false, jobId: job.id, status: "FAILED", chunks: 0, duplicates: 0, error: String(e?.message ?? e).slice(0, 200) };
  }
}

export async function ingestBatch(inputs: IngestInput[]): Promise<{ results: IngestResult[]; totalStored: number; totalDuplicates: number; totalFailed: number }> {
  const results: IngestResult[] = [];
  let totalStored = 0, totalDuplicates = 0, totalFailed = 0;
  // Bounded batches.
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


