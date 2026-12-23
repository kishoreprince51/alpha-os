import "server-only";
import { db } from "@/lib/db";
import { ingestDocument } from "./ingestion";

export const KNOWLEDGE_LAYERS = ["SOURCE", "RESEARCH", "VALIDATED"] as const;
export const EVIDENCE_LABELS = [
  "VERIFIED","SOURCE_SUPPORTED","EXPERIMENTALLY_SUPPORTED","INDEPENDENTLY_VALIDATED",
  "HISTORICAL","UNVERIFIED","CONFLICTING","REJECTED","SUPERSEDED",
] as const;

export function isValidLayer(v: string) { return (KNOWLEDGE_LAYERS as readonly string[]).includes(v); }
export function isValidEvidence(v: string) { return (EVIDENCE_LABELS as readonly string[]).includes(v); }

// Create a knowledge gap.
export async function createKnowledgeGap(input: { topic: string; description?: string; identifiedBy?: string; priority?: string }) {
  if (!input.topic?.trim()) return { ok: false, error: "topic required" };
  const g = await db.knowledgeGap.create({
    data: {
      topic: input.topic.trim(),
      description: input.description ?? "",
      identifiedBy: input.identifiedBy ?? "RESEARCH_AGENT",
      priority: input.priority ?? "MEDIUM",
    },
  });
  return { ok: true, gap: g };
}

export async function listKnowledgeGaps(filter?: { status?: string; priority?: string }) {
  const where: any = {};
  if (filter?.status) where.status = filter.status;
  if (filter?.priority) where.priority = filter.priority;
  return db.knowledgeGap.findMany({ where, orderBy: { createdAt: "desc" } });
}

export async function updateKnowledgeGap(id: string, patch: any) {
  const data: any = {};
  if (patch.status) data.status = patch.status;
  if (patch.priority) data.priority = patch.priority;
  if (patch.description) data.description = patch.description;
  if (patch.resolvedDocId) data.resolvedDocId = patch.resolvedDocId;
  const g = await db.knowledgeGap.update({ where: { id }, data });
  return { ok: true, gap: g };
}

// Research experiment lifecycle.
export async function createExperiment(input: any) {
  if (!input.title?.trim()) return { ok: false, error: "title required" };
  const e = await db.researchExperiment.create({
    data: {
      title: input.title.trim(),
      hypothesis: input.hypothesis ?? "",
      strategyName: input.strategyName ?? null,
      indicatorName: input.indicatorName ?? null,
      methodology: input.methodology ?? "",
      dataSource: input.dataSource ?? "",
      status: "PLANNED",
      evidenceLabel: "UNVERIFIED",
    },
  });
  return { ok: true, experiment: e };
}

export async function updateExperiment(id: string, patch: any) {
  const data: any = {};
  if (patch.status) data.status = patch.status;
  if (patch.resultSummary) data.resultSummary = patch.resultSummary;
  if (patch.metricsJson) data.metricsJson = typeof patch.metricsJson === "string" ? patch.metricsJson : JSON.stringify(patch.metricsJson);
  if (patch.evidenceLabel && isValidEvidence(patch.evidenceLabel)) data.evidenceLabel = patch.evidenceLabel;
  if (patch.validatedBy) data.validatedBy = patch.validatedBy;
  if (patch.validationNotes) data.validationNotes = patch.validationNotes;
  if (patch.documentId) data.documentId = patch.documentId;
  const e = await db.researchExperiment.update({ where: { id }, data });
  return { ok: true, experiment: e };
}

export async function listExperiments(filter?: { status?: string; strategyName?: string }) {
  const where: any = {};
  if (filter?.status) where.status = filter.status;
  if (filter?.strategyName) where.strategyName = filter.strategyName;
  return db.researchExperiment.findMany({ where, orderBy: { createdAt: "desc" } });
}

// Validated finding.
export async function createFinding(input: any) {
  if (!input.title?.trim()) return { ok: false, error: "title required" };
  const f = await db.validatedFinding.create({
    data: {
      title: input.title.trim(),
      summary: input.summary ?? "",
      sourceLayer: input.sourceLayer && isValidLayer(input.sourceLayer) ? input.sourceLayer : "RESEARCH",
      evidenceLabel: input.evidenceLabel && isValidEvidence(input.evidenceLabel) ? input.evidenceLabel : "UNVERIFIED",
      originalDocId: input.originalDocId ?? null,
      experimentId: input.experimentId ?? null,
      status: "PENDING",
    },
  });
  return { ok: true, finding: f };
}

export async function approveFinding(id: string, approver: string) {
  const f = await db.validatedFinding.update({
    where: { id },
    data: { status: "APPROVED", approver, approvedAt: new Date(), evidenceLabel: "INDEPENDENTLY_VALIDATED" },
  });
  return { ok: true, finding: f };
}

export async function rejectFinding(id: string, notes?: string) {
  const existing = await db.validatedFinding.findUnique({ where: { id } });
  const summary = existing ? `${existing.summary}\nRejection notes: ${notes ?? ""}`.trim() : (notes ?? "");
  const f = await db.validatedFinding.update({
    where: { id },
    data: { status: "REJECTED", summary, evidenceLabel: "REJECTED" },
  });
  return { ok: true, finding: f };
}

export async function listFindings(filter?: { status?: string; evidenceLabel?: string }) {
  const where: any = {};
  if (filter?.status) where.status = filter.status;
  if (filter?.evidenceLabel) where.evidenceLabel = filter.evidenceLabel;
  return db.validatedFinding.findMany({ where, orderBy: { createdAt: "desc" } });
}

// Supersede a finding (mark old as SUPERSEDED, link to new).
export async function supersedeFinding(oldId: string, newId: string) {
  await db.validatedFinding.update({ where: { id: oldId }, data: { status: "SUPERSEDED", supersededById: newId, evidenceLabel: "SUPERSEDED" } });
  return { ok: true };
}

// Search helpers for strategy/indicator/formula.
export async function searchStrategies(query: string, opts?: { agentRole?: string; topK?: number }) {
  const { searchKnowledge } = await import("./retrieval");
  return searchKnowledge({ query, collections: ["STRATEGY_RESEARCH","BACKTEST_VALIDATION","VALIDATED_KNOWLEDGE","FAILED_EXPERIMENTS"], agentRole: opts?.agentRole ?? "BOSS", topK: opts?.topK ?? 10, mode: "hybrid" });
}

export async function searchIndicators(query: string, opts?: { agentRole?: string; topK?: number }) {
  const { searchKnowledge } = await import("./retrieval");
  return searchKnowledge({ query, collections: ["INDICATOR_RESEARCH","FORMULA_REFERENCE","VALIDATED_KNOWLEDGE"], agentRole: opts?.agentRole ?? "BOSS", topK: opts?.topK ?? 10, mode: "hybrid" });
}

export async function searchFormulas(query: string, opts?: { agentRole?: string; topK?: number }) {
  const { searchKnowledge } = await import("./retrieval");
  return searchKnowledge({ query, collections: ["FORMULA_REFERENCE","INDICATOR_RESEARCH","VALIDATED_KNOWLEDGE"], agentRole: opts?.agentRole ?? "BOSS", topK: opts?.topK ?? 10, mode: "keyword" });
}

// Ingest a finding into VALIDATED_KNOWLEDGE collection with layer/evidence.
export async function ingestValidatedFinding(findingId: string) {
  const f = await db.validatedFinding.findUnique({ where: { id: findingId } });
  if (!f) return { ok: false, error: "NOT_FOUND" };
  if (f.status !== "APPROVED") return { ok: false, error: "NOT_APPROVED" };
  const res = await ingestDocument({
    collection: "VALIDATED_KNOWLEDGE",
    title: f.title,
    content: f.summary,
    sourceType: "INTERNAL",
    validationStatus: "VERIFIED",
    trustLevel: "TRUSTED",
    verified: true,
    knowledgeLayer: "VALIDATED",
    evidenceLabel: f.evidenceLabel,
    metadata: { findingId: f.id, approver: f.approver, experimentId: f.experimentId },
  });
  return res;
}

// Ingest a failed experiment into FAILED_EXPERIMENTS (searchable lessons).
export async function ingestFailedExperiment(experimentId: string) {
  const e = await db.researchExperiment.findUnique({ where: { id: experimentId } });
  if (!e) return { ok: false, error: "NOT_FOUND" };
  const res = await ingestDocument({
    collection: "FAILED_EXPERIMENTS",
    title: `Failed/Rejected: ${e.title}`,
    content: `Hypothesis: ${e.hypothesis}\nMethodology: ${e.methodology}\nResult: ${e.resultSummary}\nValidation: ${e.validationNotes ?? ""}`,
    sourceType: "BACKTEST",
    validationStatus: "REJECTED",
    trustLevel: "REVIEWED",
    verified: false,
    knowledgeLayer: "RESEARCH",
    evidenceLabel: "REJECTED",
    metadata: { experimentId: e.id, strategyName: e.strategyName, indicatorName: e.indicatorName, metrics: e.metricsJson },
  });
  return res;
}

// Trading RAG stats.
export async function getKnowledgeDocument(id: string) {
  return db.knowledgeDocument.findUnique({ where: { id } });
}

export async function getFinding(id: string) {
  return db.validatedFinding.findUnique({ where: { id } });
}

export async function tradingKnowledgeStats() {
  const layers = await db.knowledgeDocument.groupBy({ by: ["knowledgeLayer"] as any, _count: { _all: true } });
  const evidence = await db.knowledgeDocument.groupBy({ by: ["evidenceLabel"] as any, _count: { _all: true } });
  const gaps = await db.knowledgeGap.count({ where: { status: "OPEN" } });
  const experiments = await db.researchExperiment.count();
  const findings = await db.validatedFinding.count();
  const failed = await db.researchExperiment.count({ where: { status: { in: ["FAILED","REJECTED"] } } });
  return {
    layers: Object.fromEntries(layers.map((l: any) => [l.knowledgeLayer, l._count?._all ?? 0])),
    evidence: Object.fromEntries(evidence.map((e: any) => [e.evidenceLabel, e._count?._all ?? 0])),
    openGaps: gaps,
    experiments,
    findings,
    failedExperiments: failed,
  };
}
