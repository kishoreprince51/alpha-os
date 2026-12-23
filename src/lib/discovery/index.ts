import "server-only";
import { db } from "@/lib/db";

export async function registerCandidate(input: {
  topic: string; title: string; url?: string; author?: string; publisher?: string;
  sourceType?: string; relevanceScore?: number; notes?: string; submittedBy?: string;
}) {
  if (!input.topic?.trim() || !input.title?.trim()) return { ok: false, error: "topic and title required" };
  const c = await db.discoveryCandidate.create({
    data: {
      topic: input.topic.trim(),
      title: input.title.trim(),
      url: input.url ?? null,
      author: input.author ?? null,
      publisher: input.publisher ?? null,
      sourceType: input.sourceType ?? "BOOK",
      relevanceScore: input.relevanceScore ?? 0,
      notes: input.notes ?? "",
      submittedBy: input.submittedBy ?? "DISCOVERY_AGENT",
    },
  });
  return { ok: true, candidate: c };
}

export async function listCandidates(filter?: { status?: string; topic?: string }) {
  const where: any = {};
  if (filter?.status) where.status = filter.status;
  if (filter?.topic) where.topic = filter.topic;
  return db.discoveryCandidate.findMany({ where, orderBy: { createdAt: "desc" } });
}

export async function submitCandidate(candidateId: string) {
  const c = await db.discoveryCandidate.findUnique({ where: { id: candidateId } });
  if (!c) return { ok: false, error: "NOT_FOUND" };
  // Create a KnowledgeSource in compliance review and link.
  const src = await db.knowledgeSource.create({
    data: {
      title: c.title,
      author: c.author,
      publisher: c.publisher,
      sourceUrl: c.url,
      sourceType: c.sourceType,
      discoveryMethod: "DISCOVERY_AGENT",
      acquisitionStatus: "SUBMITTED",
      complianceStatus: "PENDING",
      relevanceScore: c.relevanceScore,
      proposedScope: c.notes,
    },
  });
  await db.discoveryCandidate.update({ where: { id: candidateId }, data: { status: "SUBMITTED", sourceId: src.id } });
  // Restricted provenance record.
  await db.sourceProvenance.create({
    data: {
      sourceId: src.id,
      originalTitle: c.title,
      originalAuthor: c.author,
      originalPublisher: c.publisher,
      originalUrl: c.url,
      discoveredBy: c.submittedBy,
    },
  });
  return { ok: true, source: src };
}

export async function updateCandidateStatus(id: string, status: string) {
  const c = await db.discoveryCandidate.update({ where: { id }, data: { status } });
  return { ok: true, candidate: c };
}
