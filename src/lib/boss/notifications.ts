import "server-only";
import { db } from "@/lib/db";

export async function notifyBoss(input: { type: "REJECTION" | "SKILL_UPDATE" | "COMPLETION" | "FAILURE"; title: string; message: string; sourceId?: string; uploadJobId?: string; skillId?: string }) {
  const n = await db.bossNotification.create({
    data: {
      type: input.type,
      title: input.title,
      message: input.message,
      sourceId: input.sourceId ?? null,
      uploadJobId: input.uploadJobId ?? null,
      skillId: input.skillId ?? null,
      delivered: true,
      deliveredAt: new Date(),
    },
  });
  return { ok: true, notification: n };
}

export async function listBossNotifications(filter?: { type?: string; delivered?: boolean }) {
  const where: any = {};
  if (filter?.type) where.type = filter.type;
  if (typeof filter?.delivered === "boolean") where.delivered = filter.delivered;
  return db.bossNotification.findMany({ where, orderBy: { createdAt: "desc" } });
}

export async function notifyRejection(input: { sourceId?: string; uploadJobId?: string; candidateId?: string; reason: string; evidence?: string; permanent?: boolean; requiresHumanReview?: boolean; sourceIdentity?: string; sourceType?: string; sourceUrl?: string; publisher?: string }) {
  const ev = await db.rejectionEvent.create({
    data: {
      sourceId: input.sourceId ?? null,
      uploadJobId: input.uploadJobId ?? null,
      discoveryCandidateId: input.candidateId ?? null,
      reason: input.reason,
      evidence: input.evidence ?? "",
      permanent: input.permanent ?? false,
      requiresHumanReview: input.requiresHumanReview ?? false,
    },
  });
  const msg = [
    `Source: ${input.sourceIdentity ?? "Unknown"}`,
    `Type: ${input.sourceType ?? "Unknown"}`,
    input.sourceUrl ? `URL: ${input.sourceUrl}` : null,
    input.publisher ? `Publisher: ${input.publisher}` : null,
    `Source ID: ${input.sourceId ?? "N/A"}`,
    `Decision: REJECTED`,
    `Reason: ${input.reason}`,
    `Evidence: ${input.evidence ?? "N/A"}`,
    `Permanent: ${input.permanent ? "Yes" : "No"}`,
    `Human review required: ${input.requiresHumanReview ? "Yes" : "No"}`,
    `Processing: Not permitted`,
  ].filter(Boolean).join("\\n");
  await notifyBoss({ type: "REJECTION", title: `Knowledge Source Rejected — ${input.sourceIdentity ?? "Source"}`, message: msg, sourceId: input.sourceId, uploadJobId: input.uploadJobId });
  return { ok: true, rejectionEvent: ev };
}
