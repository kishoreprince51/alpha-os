import "server-only";
import { db } from "@/lib/db";

const DEFAULT_AGENTS = [
  { role: "DISCOVERY_AGENT", name: "Discovery Agent", title: "Knowledge Source Discovery", department: "KNOWLEDGE_QA", capabilities: ["web_research","source_discovery","candidate_registration"], permissions: ["knowledge:read"] },
  { role: "COMPLIANCE_AGENT", name: "Compliance & Source Verification Agent", title: "Source Compliance Gate", department: "COMPLIANCE", capabilities: ["license_check","authenticity","access_verification"], permissions: ["knowledge:read","compliance:write"] },
  { role: "DOCUMENTATION_AGENT", name: "Documentation Agent", title: "Knowledge Engineering", department: "KNOWLEDGE_QA", capabilities: ["ocr","extraction","structuring","anonymization","publishing"], permissions: ["knowledge:read","knowledge:write","source:read"] },
  { role: "SKILL_AGENT", name: "Skill Agent", title: "Skill Development", department: "SKILLS_LAB", capabilities: ["skill_gap","skill_draft","testing"], permissions: ["knowledge:read","skills:write"] },
  { role: "ML_INTELLIGENCE_AGENT", name: "ML Intelligence Agent", title: "ML Feature Research", department: "AI_RESEARCH", capabilities: ["feature_research","experimentation"], permissions: ["knowledge:read","ml:write"] },
  { role: "STRATEGY_AGENT", name: "Strategy Agent", title: "Strategy Development", department: "STRATEGY_RESEARCH", capabilities: ["strategy_spec","candidate_generation"], permissions: ["knowledge:read","strategy:write"] },
  { role: "PLANNING_AGENT", name: "Planning Agent", title: "Research Planning", department: "KNOWLEDGE_QA", capabilities: ["roadmap","prioritization"], permissions: ["knowledge:read","planning:write"] },
  { role: "PIA", name: "PIA", title: "Pipeline Coordinator", department: "STRATEGY_VALIDATION", capabilities: ["pipeline_orchestration"], permissions: ["knowledge:read","pipeline:write"] },
  { role: "OLLIE", name: "Ollie", title: "Governance & Compliance", department: "COMPLIANCE", capabilities: ["governance","audit"], permissions: ["knowledge:read","governance:write"] },
];

export async function seedAgents() {
  for (const a of DEFAULT_AGENTS) {
    await db.agentRegistry.upsert({
      where: { role: a.role },
      create: { ...a, capabilities: JSON.stringify(a.capabilities), permissions: JSON.stringify(a.permissions), status: "ACTIVE" },
      update: { name: a.name, title: a.title, capabilities: JSON.stringify(a.capabilities), permissions: JSON.stringify(a.permissions) },
    });
  }
}

export async function listAgents() {
  await seedAgents();
  return db.agentRegistry.findMany({ orderBy: { role: "asc" } });
}

export async function getAgent(role: string) {
  await seedAgents();
  return db.agentRegistry.findUnique({ where: { role } });
}

export async function updateAgentStatus(role: string, status: string) {
  return db.agentRegistry.update({ where: { role }, data: { status } });
}

export async function logTask(agentRole: string, taskType: string, details?: string) {
  return db.agentTaskLog.create({ data: { agentRole, taskType, status: "RUNNING", details: details ?? "" } });
}

export async function completeTask(taskId: string, status: "COMPLETED" | "FAILED" = "COMPLETED", details?: string) {
  return db.agentTaskLog.update({ where: { id: taskId }, data: { status, completedAt: new Date(), details: details ?? undefined } });
}

export async function listTasks(agentRole?: string, limit = 50) {
  const where: any = {};
  if (agentRole) where.agentRole = agentRole;
  return db.agentTaskLog.findMany({ where, orderBy: { startedAt: "desc" }, take: limit });
}
