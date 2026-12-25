/** Red Team / Independent Review Service — Phase 4.
 * Formal review workflow that challenges recommendations, audits evidence,
 * and produces structured decisions. Integrates with existing orchestrator
 * Red Team step but adds standalone service API.
 */
import "server-only";
import { db } from "@/lib/db";

export const RED_TEAM_DECISIONS = {
  PASS: "PASS",
  PASS_WITH_WARNINGS: "PASS_WITH_WARNINGS",
  NEEDS_MORE_EVIDENCE: "NEEDS_MORE_EVIDENCE",
  REJECTED: "REJECTED",
} as const;

export type RedTeamDecision = (typeof RED_TEAM_DECISIONS)[keyof typeof RED_TEAM_DECISIONS];

export const FINDING_SEVERITY = {
  LOW: "LOW",
  MEDIUM: "MEDIUM",
  HIGH: "HIGH",
  CRITICAL: "CRITICAL",
} as const;

export type FindingSeverity = (typeof FINDING_SEVERITY)[keyof typeof FINDING_SEVERITY];

export interface RedTeamFinding {
  id: string;
  category: string;
  severity: FindingSeverity;
  description: string;
  evidence: string;
  recommendation: string;
}

export interface RedTeamReview {
  id: string;
  subjectType: string;
  subjectRef: string;
  decision: RedTeamDecision;
  findings: RedTeamFinding[];
  originalRecommendationPreserved: boolean;
  reviewedBy: string;
  reviewedAt: Date;
  evidenceCompleteness: number;
  confidence: number;
}

/** Create a Red Team review for a subject. */
export async function createRedTeamReview(params: {
  subjectType: string;
  subjectRef: string;
  subjectContent: any;
  originalRecommendation: string;
  evidence: any[];
  dataFreshnessHours?: number;
  modelEdgeAvailable?: boolean;
  reviewedBy?: string;
}): Promise<RedTeamReview> {
  const findings: RedTeamFinding[] = [];

  // Data freshness check
  if (params.dataFreshnessHours !== undefined && params.dataFreshnessHours > 72) {
    findings.push({
      id: `RT-${Date.now()}-STALE`,
      category: "DATA_FRESHNESS",
      severity: FINDING_SEVERITY.CRITICAL,
      description: `Data is ${params.dataFreshnessHours} hours old (>72h threshold)`,
      evidence: `Last data timestamp: ${params.dataFreshnessHours}h ago`,
      recommendation: "Reject recommendation until fresh data is available",
    });
  }

  // Evidence completeness
  const evidenceCount = params.evidence?.length ?? 0;
  if (evidenceCount === 0) {
    findings.push({
      id: `RT-${Date.now()}-NOEVID`,
      category: "EVIDENCE",
      severity: FINDING_SEVERITY.HIGH,
      description: "No supporting evidence provided",
      evidence: "Evidence array is empty",
      recommendation: "Require at least one evidence source before proceeding",
    });
  }

  // Model edge check
  if (params.modelEdgeAvailable === false) {
    findings.push({
      id: `RT-${Date.now()}-NOEDGE`,
      category: "MODEL_EDGE",
      severity: FINDING_SEVERITY.MEDIUM,
      description: "Quantitative models show no out-of-sample edge",
      evidence: "Model evaluation: NO_EDGE",
      recommendation: "Require converging non-model evidence before directional conviction",
    });
  }

  // Grounding check
  const ungroundedNumbers = checkUngroundedNumbers(
    JSON.stringify(params.subjectContent ?? {}),
    params.evidence ?? [],
  );
  if (ungroundedNumbers.length > 2) {
    findings.push({
      id: `RT-${Date.now()}-HALLUC`,
      category: "HALLUCINATION",
      severity: FINDING_SEVERITY.CRITICAL,
      description: `Ungrounded numbers in content: ${ungroundedNumbers.join(", ")}`,
      evidence: `Found ${ungroundedNumbers.length} numbers not traceable to evidence`,
      recommendation: "Reject until all numbers are grounded in evidence",
    });
  }

  // Determine decision
  const criticalCount = findings.filter((f) => f.severity === FINDING_SEVERITY.CRITICAL).length;
  const highCount = findings.filter((f) => f.severity === FINDING_SEVERITY.HIGH).length;
  let decision: RedTeamDecision = RED_TEAM_DECISIONS.PASS;
  if (criticalCount > 0) decision = RED_TEAM_DECISIONS.REJECTED;
  else if (highCount > 0) decision = RED_TEAM_DECISIONS.NEEDS_MORE_EVIDENCE;
  else if (findings.length > 0) decision = RED_TEAM_DECISIONS.PASS_WITH_WARNINGS;

  const evidenceCompleteness = Math.min(1, evidenceCount / 3);

  const review: RedTeamReview = {
    id: `rt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    subjectType: params.subjectType,
    subjectRef: params.subjectRef,
    decision,
    findings,
    originalRecommendationPreserved: true,
    reviewedBy: params.reviewedBy ?? "RED_TEAM_AUDITOR",
    reviewedAt: new Date(),
    evidenceCompleteness,
    confidence: Math.max(0.3, 1 - findings.length * 0.15),
  };

  // Persist to database (using existing audit log)
  await db.auditLog.create({
    data: {
      actor: params.reviewedBy ?? "RED_TEAM_AUDITOR",
      action: "RED_TEAM_REVIEW",
      entity: params.subjectType,
      entityId: params.subjectRef,
      summary: `${decision}: ${findings.length} findings`,
      detailsJson: JSON.stringify({
        decision,
        findings: findings.map((f) => ({ id: f.id, severity: f.severity, category: f.category })),
        evidenceCount,
        dataFreshnessHours: params.dataFreshnessHours,
      }),
    },
  });

  return review;
}

/** List Red Team reviews for a subject. */
export async function listRedTeamReviews(params: {
  subjectType?: string;
  subjectRef?: string;
  limit?: number;
}): Promise<RedTeamReview[]> {
  const where: any = { action: "RED_TEAM_REVIEW" };
  if (params.subjectType) where.entity = params.subjectType;
  if (params.subjectRef) where.entityId = params.subjectRef;

  const logs = await db.auditLog.findMany({
    where,
    orderBy: { ts: "desc" },
    take: params.limit ?? 50,
  });

  return logs.map((l) => {
    let details: any = {};
    try { details = JSON.parse(l.detailsJson || "{}"); } catch { details = {}; }
    return {
      id: l.id,
      subjectType: l.entity,
      subjectRef: l.entityId ?? "",
      decision: details.decision ?? "PASS",
      findings: details.findings ?? [],
      originalRecommendationPreserved: true,
      reviewedBy: l.actor,
      reviewedAt: l.ts,
      evidenceCompleteness: 0,
      confidence: 0,
    };
  });
}

function checkUngroundedNumbers(content: string, evidence: any[]): string[] {
  const numbers = content.match(/\d+(?:\.\d+)?/g) ?? [];
  const evBlob = JSON.stringify(evidence);
  const evNumbers = new Set(evBlob.match(/\d+(?:\.\d+)?/g) ?? []);
  return numbers.filter((n) => !evNumbers.has(n) && n.length >= 3);
}

export default {
  createRedTeamReview,
  listRedTeamReviews,
  RED_TEAM_DECISIONS,
  FINDING_SEVERITY,
};