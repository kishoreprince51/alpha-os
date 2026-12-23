import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

export type SuggestionStatus = "NEW" | "UNDER_REVIEW" | "VERIFIED" | "APPROVED" | "REJECTED" | "EXPERIMENTING" | "VALIDATION_FAILED" | "IMPLEMENTED" | "MONITORING" | "ROLLED_BACK";

const VALID_STATUSES: SuggestionStatus[] = ["NEW","UNDER_REVIEW","VERIFIED","APPROVED","REJECTED","EXPERIMENTING","VALIDATION_FAILED","IMPLEMENTED","MONITORING","ROLLED_BACK"];

export async function listSuggestions(filters?: { status?: string; category?: string }) {
  const where: any = {};
  if (filters?.status) where.status = filters.status;
  if (filters?.category) where.category = filters.category;
  return db.suggestion.findMany({ where, orderBy: { createdAt: "desc" }, take: 100 });
}

export async function createSuggestion(input: any) {
  // Duplicate prevention: same title + category within 7 days.
  const since = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  const dup = await db.suggestion.findFirst({
    where: { title: input.title, category: input.category, createdAt: { gte: since } },
  });
  if (dup) return { duplicate: true, suggestion: dup };

  const s = await db.suggestion.create({
    data: {
      category: String(input.category ?? "SYSTEM"),
      title: String(input.title ?? "Untitled suggestion"),
      problem: String(input.problem ?? ""),
      evidenceJson: JSON.stringify(input.evidence ?? {}),
      why: String(input.why ?? ""),
      expectedBenefit: String(input.expectedBenefit ?? "Hypothesis: benefit to be measured after validation."),
      risks: String(input.risks ?? "Unknown; requires review."),
      complexity: String(input.complexity ?? "MEDIUM"),
      resourceCost: String(input.resourceCost ?? "LOW"),
      dependencies: JSON.stringify(input.dependencies ?? []),
      validationCriteria: String(input.validationCriteria ?? ""),
      confidence: typeof input.confidence === "number" ? Math.max(0, Math.min(1, input.confidence)) : 0.5,
      nextAction: String(input.nextAction ?? "Review and decide."),
      approval: String(input.approval ?? "OWNER"),
      status: "NEW",
      source: String(input.source ?? "SYSTEM"),
    },
  });
  await audit("SYSTEM", "SUGGESTION_CREATED", "Suggestion", s.id, `New suggestion: ${s.title}`, { category: s.category }).catch(() => {});
  return { duplicate: false, suggestion: s };
}

export async function updateSuggestionStatus(id: string, status: string, actor = "SYSTEM") {
  if (!VALID_STATUSES.includes(status as SuggestionStatus)) throw new Error("INVALID_STATUS");
  const s = await db.suggestion.update({ where: { id }, data: { status } });
  await audit(actor, "SUGGESTION_STATUS", "Suggestion", id, `Status -> ${status}`, { status }).catch(() => {});
  return s;
}

export async function generateSuggestions() {
  // Evidence-based, non-fabricated suggestions derived from real backend state.
  const out: any[] = [];

  // 1. Evidence quality: if no VERIFIED evidence, suggest fixing evidence.
  const verifiedCount = await db.evidenceRecord.count({ where: { state: "VERIFIED" } });
  if (verifiedCount === 0) {
    const r = await createSuggestion({
      category: "SYSTEM", title: "Establish verified evidence baseline",
      problem: "No evidence records are in VERIFIED state.",
      why: "Every factual claim in Alpha OS must be backed by verified evidence.",
      evidence: { verifiedEvidence: 0 },
      expectedBenefit: "Hypothesis: verified evidence reduces false claims and improves decision quality.",
      risks: "Requires source audit effort.",
      complexity: "MEDIUM", resourceCost: "LOW", dependencies: ["EvidenceEngine"],
      validationCriteria: "At least one EvidenceRecord in VERIFIED state with provenance.",
      confidence: 0.9, nextAction: "Audit and verify at least one evidence source.",
      approval: "OWNER", source: "OLLIE",
    });
    out.push(r.suggestion);
  }

  // 2. Strategy registry: if no approved strategies, suggest research.
  const approvedStrats = await db.strategyRegistry.count({ where: { status: "APPROVED" } });
  if (approvedStrats === 0) {
    const r = await createSuggestion({
      category: "STRATEGY", title: "Run research pipeline to produce approved strategy",
      problem: "No strategies are in APPROVED status.",
      why: "Research pipeline must produce at least one validated, approved strategy before paper trading.",
      evidence: { approvedStrategies: 0 },
      expectedBenefit: "Hypothesis: a validated strategy enables paper-trading evaluation.",
      risks: "Research may produce no viable candidate.",
      complexity: "HIGH", resourceCost: "MEDIUM", dependencies: ["Pipeline", "Validation"],
      validationCriteria: "StrategyRegistry has at least one APPROVED entry.",
      confidence: 0.7, nextAction: "Run Pipeline Center research pipeline.",
      approval: "BOSS", source: "FYNN",
    });
    out.push(r.suggestion);
  }

  // 3. Capital: check for recent rejections.
  const recentRejections = await db.capitalRejection.count({ where: { createdAt: { gte: new Date(Date.now() - 7 * 24 * 3600 * 1000) } } });
  if (recentRejections > 0) {
    const r = await createSuggestion({
      category: "RISK", title: "Review repeated capital rejections",
      problem: `${recentRejections} capital rejections in the last 7 days.`,
      why: "Repeated rejections indicate configuration or strategy issues.",
      evidence: { rejections: recentRejections },
      expectedBenefit: "Hypothesis: addressing root cause reduces rejected orders.",
      risks: "May require capital reconfiguration with Owner approval.",
      complexity: "MEDIUM", resourceCost: "LOW", dependencies: ["CapitalEnforcement"],
      validationCriteria: "Zero capital rejections for 7 consecutive days.",
      confidence: 0.8, nextAction: "Inspect capital rejection logs and adjust within limits.",
      approval: "OWNER", source: "OLLIE",
    });
    out.push(r.suggestion);
  }

  // 4. Learning: if no trade experiences, suggest collecting data.
  const expCount = await db.tradeExperience.count();
  if (expCount === 0) {
    const r = await createSuggestion({
      category: "ML", title: "Collect post-trade learning data",
      problem: "No trade experiences recorded yet.",
      why: "Learning pipeline requires trade data to generate insights.",
      evidence: { tradeExperiences: 0 },
      expectedBenefit: "Hypothesis: more data improves future model training.",
      risks: "None; data collection only.",
      complexity: "LOW", resourceCost: "LOW", dependencies: ["LearningPipeline"],
      validationCriteria: "At least one TradeExperience record.",
      confidence: 0.9, nextAction: "Run paper trading to generate experiences.",
      approval: "NONE", source: "SYSTEM",
    });
    out.push(r.suggestion);
  }

  return out;
}
