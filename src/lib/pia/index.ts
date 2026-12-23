import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { queueResearchPipeline } from "@/lib/pipeline/research";
import { generateSuggestions } from "@/lib/suggestions/engine";

export const PIA_IDENTITY = {
  name: "Pipeline Intelligence Agent",
  role: "Head of Pipeline Operations and Research Workflow Intelligence",
  reportsTo: "Boss (CEO)",
  governance: "Ollie (Constitutional Guardian)",
};

export async function ensurePiaProfile() {
  await db.agentProfile.upsert({
    where: { role: "PIA" },
    create: { role: "PIA", name: "Pipeline Intelligence Agent", description: PIA_IDENTITY.role, weight: 1, enabled: true },
    update: { name: "Pipeline Intelligence Agent", description: PIA_IDENTITY.role, enabled: true },
  });
}

export async function piaKpis() {
  const [totalRuns, completedRuns, failedRuns, pendingRuns] = await Promise.all([
    db.pipelineRun.count(),
    db.pipelineRun.count({ where: { status: "COMPLETED" } }),
    db.pipelineRun.count({ where: { status: "FAILED" } }),
    db.pipelineRun.count({ where: { status: { in: ["QUEUED", "RUNNING"] } } }),
  ]);
  const totalSuggestions = await db.suggestion.count();
  const approvedSuggestions = await db.suggestion.count({ where: { status: "APPROVED" } });
  const implementedSuggestions = await db.suggestion.count({ where: { status: "IMPLEMENTED" } });
  const verifiedEvidence = await db.evidenceRecord.count({ where: { state: "VERIFIED" } });
  const totalEvidence = await db.evidenceRecord.count();
  const totalStrategies = await db.strategyRegistry.count();
  const approvedStrategies = await db.strategyRegistry.count({ where: { status: "APPROVED" } });
  const totalIndicators = await db.indicatorRegistry.count();

  return {
    pipeline: {
      total: totalRuns, completed: completedRuns, failed: failedRuns, pending: pendingRuns,
      completionRate: totalRuns > 0 ? completedRuns / totalRuns : 0,
      failureRate: totalRuns > 0 ? failedRuns / totalRuns : 0,
    },
    suggestions: { total: totalSuggestions, approved: approvedSuggestions, implemented: implementedSuggestions },
    evidence: { total: totalEvidence, verified: verifiedEvidence, verificationRate: totalEvidence > 0 ? verifiedEvidence / totalEvidence : 0 },
    registries: { strategies: totalStrategies, approvedStrategies, indicators: totalIndicators },
  };
}

export async function piaStatus() {
  await ensurePiaProfile();
  const profile = await db.agentProfile.findUnique({ where: { role: "PIA" } });
  const kpis = await piaKpis();
  const recentRuns = await db.pipelineRun.findMany({ orderBy: { createdAt: "desc" }, take: 5, include: { stages: true } });
  const recentSuggestions = await db.suggestion.findMany({ orderBy: { createdAt: "desc" }, take: 5 });
  return {
    identity: PIA_IDENTITY,
    profile: profile ? { role: profile.role, name: profile.name, enabled: profile.enabled, updatedAt: profile.updatedAt.toISOString() } : null,
    online: true,
    kpis,
    recentRuns,
    recentSuggestions,
  };
}

export async function piaCoordinate() {
  await ensurePiaProfile();
  await audit("PIA", "COORDINATE", "Pipeline", "PIA", "PIA coordinating pipeline run and suggestion generation", {}).catch(() => {});
  const run = await queueResearchPipeline({ trigger: "PIA" });
  const suggestions = await generateSuggestions();
  return { run, suggestionsCreated: suggestions.length };
}

export async function piaReport() {
  const kpis = await piaKpis();
  const lines = [
    "PIA pipeline report:",
    `Pipelines: ${kpis.pipeline.completed}/${kpis.pipeline.total} completed, ${kpis.pipeline.failed} failed, ${kpis.pipeline.pending} pending.`,
    `Evidence: ${kpis.evidence.verified}/${kpis.evidence.total} verified.`,
    `Strategies: ${kpis.registries.approvedStrategies}/${kpis.registries.strategies} approved; indicators: ${kpis.registries.indicators}.`,
    `Suggestions: ${kpis.suggestions.implemented}/${kpis.suggestions.total} implemented.`,
  ];
  return lines.join(" ");
}
