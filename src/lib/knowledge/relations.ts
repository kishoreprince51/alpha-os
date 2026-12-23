import "server-only";
import { db } from "@/lib/db";

export async function addRelation(input: { fromDocId: string; toDocId?: string; toSkillId?: string; toExperimentId?: string; relationType: string; notes?: string }) {
  return db.knowledgeRelation.create({
    data: {
      fromDocId: input.fromDocId,
      toDocId: input.toDocId ?? null,
      toSkillId: input.toSkillId ?? null,
      toExperimentId: input.toExperimentId ?? null,
      relationType: input.relationType,
      notes: input.notes ?? "",
    },
  });
}

export async function listRelations(fromDocId?: string) {
  const where: any = {};
  if (fromDocId) where.fromDocId = fromDocId;
  return db.knowledgeRelation.findMany({ where, orderBy: { createdAt: "desc" } });
}

export async function deleteRelation(id: string) {
  await db.knowledgeRelation.delete({ where: { id } }).catch(() => {});
  return { ok: true };
}
