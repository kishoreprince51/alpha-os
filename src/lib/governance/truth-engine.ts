import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

const VALID_STATES = ["VERIFIED", "UNVERIFIED", "CONFLICTING", "STALE", "REJECTED"];

export async function classifyEvidence(id: string, state: string, actor = "SYSTEM") {
  if (!VALID_STATES.includes(state)) throw new Error("INVALID_EVIDENCE_STATE");
  const rec = await db.evidenceRecord.update({ where: { id }, data: { state } });
  await audit(actor, "EVIDENCE_CLASSIFIED", "EvidenceRecord", id, `State -> ${state}`, { state }).catch(() => {});
  return rec;
}

export async function verifyClaim(claim: string, source: string, sourceType: string) {
  // Create an UNVERIFIED record; verification must be done by an independent process.
  const rec = await db.evidenceRecord.create({
    data: { claim, source, sourceType, state: "UNVERIFIED", detailJson: JSON.stringify({ createdAt: new Date().toISOString() }) },
  });
  return rec;
}
