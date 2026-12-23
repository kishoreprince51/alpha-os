import "server-only";
import { db } from "@/lib/db";

const APPROVED_STATUSES = new Set(["VERIFIED_OPEN_LICENSE","VERIFIED_PUBLIC_DOMAIN","VERIFIED_AUTHORIZED_ACCESS","VERIFIED_LIMITED_PERMISSION","APPROVED_FOR_PROCESSING"]);

export function isApproved(status: string) { return status === "APPROVED_FOR_PROCESSING"; }

import { notifyRejection } from "@/lib/boss/notifications";

export async function setComplianceStatus(sourceId: string, input: {
  status: string; reason?: string; reviewer?: string; conditions?: string; decision?: "APPROVED" | "REJECTED" | "NEEDS_REVIEW";
}) {
  const src = await db.knowledgeSource.findUnique({ where: { id: sourceId } });
  if (!src) return { ok: false, error: "NOT_FOUND" };
  const extractionAllowed = input.status === "APPROVED_FOR_PROCESSING";
  await db.knowledgeSource.update({
    where: { id: sourceId },
    data: {
      complianceStatus: input.status,
      extractionAllowed,
      acquisitionStatus: extractionAllowed ? "APPROVED" : (input.status === "REJECTED" ? "REJECTED" : "COMPLIANCE_REVIEW"),
      verifiedAt: new Date(),
    },
  });
  await db.complianceDecision.create({
    data: {
      sourceId,
      decision: input.decision ?? (extractionAllowed ? "APPROVED" : (input.status === "REJECTED" ? "REJECTED" : "NEEDS_REVIEW")),
      status: input.status,
      reason: input.reason ?? "",
      reviewer: input.reviewer ?? "COMPLIANCE_AGENT",
      conditions: input.conditions ?? "",
    },
  });
  // provenance update
  await db.sourceProvenance.update({
    where: { sourceId },
    data: { verificationNotes: input.reason ?? "", verifiedBy: input.reviewer ?? "COMPLIANCE_AGENT" },
  }).catch(() => {});

  if (input.status === "REJECTED" || input.decision === "REJECTED") {
    // Resolve associated upload job / discovery candidate for traceability.
    const uploadJob = await db.uploadJob.findFirst({ where: { sourceId } }).catch(() => null);
    const candidate = await db.discoveryCandidate.findFirst({ where: { sourceId } }).catch(() => null);
    await notifyRejection({ sourceId, uploadJobId: uploadJob?.id, candidateId: candidate?.id, reason: input.reason ?? "Compliance rejection", evidence: input.conditions ?? "", permanent: false, requiresHumanReview: input.status === "LEGAL_REVIEW_REQUIRED", sourceIdentity: src.title, sourceType: src.sourceType, sourceUrl: src.sourceUrl ?? undefined, publisher: src.publisher ?? undefined }).catch(() => {});
  }
  return { ok: true };
}

export async function getSource(sourceId: string) {
  return db.knowledgeSource.findUnique({ where: { id: sourceId }, include: { provenance: true, docs: true } });
}

export async function listSources(filter?: { complianceStatus?: string; acquisitionStatus?: string }) {
  const where: any = {};
  if (filter?.complianceStatus) where.complianceStatus = filter.complianceStatus;
  if (filter?.acquisitionStatus) where.acquisitionStatus = filter.acquisitionStatus;
  return db.knowledgeSource.findMany({ where, orderBy: { createdAt: "desc" }, include: { provenance: true } });
}

export async function listComplianceDecisions(sourceId: string) {
  return db.complianceDecision.findMany({ where: { sourceId }, orderBy: { createdAt: "desc" } });
}

// Gate check used by documentation agent.
export async function canProcess(sourceId: string): Promise<boolean> {
  const src = await db.knowledgeSource.findUnique({ where: { id: sourceId } });
  return !!src && src.extractionAllowed === true && src.complianceStatus === "APPROVED_FOR_PROCESSING";
}
