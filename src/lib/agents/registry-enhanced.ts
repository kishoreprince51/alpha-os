/** Agent Registry — Phase 4 enhancements.
 * Extends the existing AgentRegistry model with formal department hierarchy,
 * lifecycle states, and tool permission framework.
 * Does NOT modify existing Prisma models; adds new services and API routes.
 * Interfaces with existing db.agentRegistry, db.agentTaskLog, db.Department.
 */
import "server-only";
import { db } from "@/lib/db";
import { randomUUID } from "node:crypto";

// ---- Department hierarchy (19 existing departments) ----
export const DEPARTMENT_HIERARCHY = {
  STRATEGY_RESEARCH: { level: 1, reportsTo: "COMPLIANCE" },
  MARKET_INTEL: { level: 1, reportsTo: "COMPLIANCE" },
  TECH_RESEARCH: { level: 1, reportsTo: "COMPLIANCE" },
  FNO_RESEARCH: { level: 1, reportsTo: "COMPLIANCE" },
  QUANT_RESEARCH: { level: 1, reportsTo: "COMPLIANCE" },
  PORTFOLIO_INTELLIGENCE: { level: 1, reportsTo: "COMPLIANCE" },
  RISK: { level: 2, reportsTo: "COMPLIANCE" },
  RED_TEAM: { level: 2, reportsTo: "COMPLIANCE" },
  COMPLIANCE: { level: 0, reportsTo: "OWNER" },
  KNOWLEDGE_QA: { level: 1, reportsTo: "COMPLIANCE" },
  AI_RESEARCH: { level: 1, reportsTo: "COMPLIANCE" },
  STRATEGY_VALIDATION: { level: 1, reportsTo: "COMPLIANCE" },
  MARKET_DATA: { level: 1, reportsTo: "COMPLIANCE" },
  OPERATIONS: { level: 1, reportsTo: "COMPLIANCE" },
  DOCUMENTATION: { level: 1, reportsTo: "COMPLIANCE" },
  ADMIN: { level: 2, reportsTo: "COMPLIANCE" },
  TELEGRAM: { level: 1, reportsTo: "COMPLIANCE" },
  MODEL_OPS: { level: 1, reportsTo: "COMPLIANCE" },
};

// ---- Lifecycle states ----
export const AGENT_LIFECYCLE = [
  "REGISTERED",
  "CONFIGURED",
  "READY",
  "RUNNING",
  "COMPLETED",
  "FAILED",
  "PAUSED",
  "DISABLED",
] as const;

export type AgentLifecycle = (typeof AGENT_LIFECYCLE)[number];

// ---- Tool permission categories ----
export const TOOL_PERMISSION_CATEGORIES = {
  RESEARCH: "research",
  ANALYSIS: "analysis",
  CALCULATION: "calculation",
  REPORTING: "reporting",
  TASK_CREATION: "task_creation",
  PIPELINE_EXECUTION: "pipeline_execution",
  TELEGRAM: "telegram",
  MODEL_ACCESS: "model_access",
  FINANCIAL: "financial",
  TRADE_EXECUTION: "trade_execution",
  RISK_GATE: "risk_gate",
  CAPITAL_CONFIG: "capital_config",
  DATABASE_WRITE: "database_write",
  SECRET_ACCESS: "secret_access",
} as const;

export type ToolPermissionCategory = (typeof TOOL_PERMISSION_CATEGORIES)[keyof typeof TOOL_PERMISSION_CATEGORIES];

// ---- Permission levels ----
export const PERMISSION_LEVELS = {
  READ: "read",
  WRITE: "write",
  EXECUTE: "execute",
  HIGH_IMPACT: "high_impact",
} as const;

export type PermissionLevel = (typeof PERMISSION_LEVELS)[keyof typeof PERMISSION_LEVELS];

// ---- Agent capability interface ----
export interface AgentCapability {
  name: string;
  category: string;
  description: string;
  inputs?: any;
  output_schema?: any;
  timeout_seconds?: number;
  resource_limit?: string;
}

/** Seed enhanced agent registry entries with departments, lifecycle, and permissions.
 * Idempotent: safe to run multiple times. */
export async function seedEnhancedAgents() {
  const defaultAgents = [
    {
      role: "MASTER_MANAGER",
      name: "Master Investment Manager",
      title: "Chief AI Officer — CEO equivalent",
      department: "STRATEGY_RESEARCH" as const,
      lifecycle: "CONFIGURED" as AgentLifecycle,
      capabilities: [
        "market_overview",
        "research_committee",
        "task_delegation",
        "red_team_coordination",
        "final_decision",
      ] as string[],
      permissions: {
        research: ["read"],
        analysis: ["read", "write"],
        calculation: ["read"],
        reporting: ["read", "write"],
        task_creation: ["write"],
        pipeline_execution: ["write"],
        telegram: ["write"],
        model_access: ["read"],
        financial: ["read"],
        trade_execution: ["deny"],
        risk_gate: ["write"],
        capital_config: ["write"],
        database_write: ["deny"],
        secret_access: ["deny"],
      } as any,
    },
    {
      role: "MARKET_ANALYST",
      name: "Market Analyst",
      title: "Market Intelligence",
      department: "MARKET_INTEL" as const,
      lifecycle: "CONFIGURED" as AgentLifecycle,
      capabilities: ["regime_analysis", "market_breadth", "sector_intelligence"] as string[],
      permissions: {
        research: ["read"],
        analysis: ["read"],
        calculation: ["read"],
        reporting: ["read"],
        task_creation: ["deny"],
        pipeline_execution: ["read"],
        telegram: ["deny"],
        model_access: ["read"],
        financial: ["deny"],
        trade_execution: ["deny"],
        risk_gate: ["read"],
        capital_config: ["deny"],
        database_write: ["deny"],
        secret_access: ["deny"],
      } as any,
    },
    {
      role: "TECHNICAL_ANALYST",
      name: "Technical Analyst",
      title: "Technical Research",
      department: "TECH_RESEARCH" as const,
      lifecycle: "CONFIGURED" as AgentLifecycle,
      capabilities: ["indicators", "candle_patterns", "trend_identification"] as string[],
      permissions: {
        research: ["read"],
        analysis: ["read"],
        calculation: ["read"],
        reporting: ["read"],
        task_creation: ["deny"],
        pipeline_execution: ["read"],
        telegram: ["deny"],
        model_access: ["read"],
        financial: ["deny"],
        trade_execution: ["deny"],
        risk_gate: ["read"],
        capital_config: ["deny"],
        database_write: ["deny"],
        secret_access: ["deny"],
      } as any,
    },
    {
      role: "FUNDAMENTAL_ANALYST",
      name: "Fundamental Analyst",
      title: "Fundamental Research",
      department: "STRATEGY_RESEARCH" as const,
      lifecycle: "CONFIGURED" as AgentLifecycle,
      capabilities: ["company_fundamentals", "valuation", "financial_statements"] as string[],
      permissions: {
        research: ["read"],
        analysis: ["read"],
        calculation: ["read"],
        reporting: ["read"],
        task_creation: ["deny"],
        pipeline_execution: ["read"],
        telegram: ["deny"],
        model_access: ["read"],
        financial: ["read"],
        trade_execution: ["deny"],
        risk_gate: ["read"],
        capital_config: ["deny"],
        database_write: ["deny"],
        secret_access: ["deny"],
      } as any,
    },
    {
      role: "QUANTITATIVE_ANALYST",
      name: "Quantitative Analyst",
      title: "Quantitative Research",
      department: "QUANT_RESEARCH" as const,
      lifecycle: "CONFIGURED" as AgentLifecycle,
      capabilities: ["backtesting", "walk_forward", "monte_carlo", "performance_metrics"] as string[],
      permissions: {
        research: ["read"],
        analysis: ["read"],
        calculation: ["read", "write"],
        reporting: ["read"],
        task_creation: ["deny"],
        pipeline_execution: ["read"],
        telegram: ["deny"],
        model_access: ["read"],
        financial: ["read"],
        trade_execution: ["deny"],
        risk_gate: ["read"],
        capital_config: ["deny"],
        database_write: ["deny"],
        secret_access: ["deny"],
      } as any,
    },
    {
      role: "FNO_SPECIALIST",
      name: "F&O Specialist",
      title: "Options Research",
      department: "FNO_RESEARCH" as const,
      lifecycle: "CONFIGURED" as AgentLifecycle,
      capabilities: ["option_chain", "greeks", "pcr", "oi_analysis", "multi_leg_payoff"] as string[],
      permissions: {
        research: ["read"],
        analysis: ["read"],
        calculation: ["read"],
        reporting: ["read"],
        task_creation: ["deny"],
        pipeline_execution: ["read"],
        telegram: ["deny"],
        model_access: ["read"],
        financial: ["read"],
        trade_execution: ["deny"],
        risk_gate: ["read"],
        capital_config: ["deny"],
        database_write: ["deny"],
        secret_access: ["deny"],
      } as any,
    },
    {
      role: "RED_TEAM_AUDITOR",
      name: "Red Team Auditor",
      title: "Independent Review",
      department: "RED_TEAM" as const,
      lifecycle: "CONFIGURED" as AgentLifecycle,
      capabilities: ["challenge_assumptions", "detect_hallucination", "evidence_audit", "risk_assessment"] as string[],
      permissions: {
        research: ["read"],
        analysis: ["read", "write"],
        calculation: ["read"],
        reporting: ["read", "write"],
        task_creation: ["deny"],
        pipeline_execution: ["read"],
        telegram: ["write"],
        model_access: ["read"],
        financial: ["read"],
        trade_execution: ["deny"],
        risk_gate: ["write"],
        capital_config: ["write"],
        database_write: ["write"],
        secret_access: ["deny"],
      } as any,
    },
    {
      role: "RISK_MANAGER",
      name: "Risk Manager",
      title: "Risk Assessment",
      department: "RISK" as const,
      lifecycle: "CONFIGURED" as AgentLifecycle,
      capabilities: ["capital_constitution", "position_monitoring", "exposure_check", "risk_gating"] as string[],
      permissions: {
        research: ["read"],
        analysis: ["read"],
        calculation: ["read"],
        reporting: ["read", "write"],
        task_creation: ["deny"],
        pipeline_execution: ["read"],
        telegram: ["write"],
        model_access: ["read"],
        financial: ["read"],
        trade_execution: ["deny"],
        risk_gate: ["write"],
        capital_config: ["write"],
        database_write: ["write"],
        secret_access: ["deny"],
      } as any,
    },
    {
      role: "PIPELINE_ENGINEER",
      name: "Pipeline Engineer",
      title: "Orchestration",
      department: "DATA_ENG" as const,
      lifecycle: "CONFIGURED" as AgentLifecycle,
      capabilities: ["workflow_orchestration", "scheduler", "workflow_recovery"] as string[],
      permissions: {
        research: ["read"],
        analysis: ["read"],
        calculation: ["read"],
        reporting: ["read"],
        task_creation: ["write"],
        pipeline_execution: ["write"],
        telegram: ["write"],
        model_access: ["read"],
        financial: ["read"],
        trade_execution: ["deny"],
        risk_gate: ["write"],
        capital_config: ["write"],
        database_write: ["write"],
        secret_access: ["deny"],
      } as any,
    },
  ];

  for (const a of defaultAgents) {
    // Upsert by role — existing agents preserved, new ones added
    await db.agentRegistry.upsert({
      where: { role: a.role },
      create: {
        ...a,
        capabilities: JSON.stringify(a.capabilities),
        permissions: JSON.stringify(a.permissions),
        status: a.lifecycle,
      },
      update: {
        name: a.name,
        title: a.title,
        department: a.department,
        status: a.lifecycle,
        capabilities: JSON.stringify(a.capabilities),
        permissions: JSON.stringify(a.permissions),
      },
    });
  }

  // Ensure all 19 departments exist
  const deptNames = [
    "STRATEGY_RESEARCH",
    "MARKET_INTEL",
    "TECH_RESEARCH",
    "FNO_RESEARCH",
    "QUANT_RESEARCH",
    "PORTFOLIO_INTELLIGENCE",
    "RISK",
    "RED_TEAM",
    "COMPLIANCE",
    "KNOWLEDGE_QA",
    "AI_RESEARCH",
    "STRATEGY_VALIDATION",
    "MARKET_DATA",
    "OPERATIONS",
    "DOCUMENTATION",
    "ADMIN",
    "TELEGRAM",
    "MODEL_OPS",
  ];
  for (const dept of deptNames) {
    await db.department.upsert({
      where: { id: dept },
      create: { id: dept, seq: 0, label: dept, sign: "", managerRole: "", blurb: "", room: null },
      update: {
        label: dept,
        managerRole: "",
        blurb: "",
        room: null,
      },
    });
  }
}

/** Get agent with full hierarchy and permissions. */
export async function getAgentWithHierarchy(role: string) {
  const agent = await db.agentRegistry.findUnique({ where: { role } });
  if (!agent) return null;
  const hierarchy = DEPARTMENT_HIERARCHY[agent.department as keyof typeof DEPARTMENT_HIERARCHY] ?? null;
  return {
    ...agent,
    hierarchy,
    lifecycle: agent.status as AgentLifecycle,
    permissions: agent.permissions ? JSON.parse(agent.permissions) : {},
    capabilities: agent.capabilities ? JSON.parse(agent.capabilities) : [],
  };
}

/** Validate that an agent has permission for a tool category and level. */
export async function checkAgentToolPermission(
  agentRole: string,
  category: ToolPermissionCategory,
  level: PermissionLevel,
): Promise<{ allowed: boolean; detail?: string }> {
  if (category === "secret_access") {
    return { allowed: false, detail: "secret_access is always denied" };
  }
  const agent = await db.agentRegistry.findUnique({ where: { role: agentRole } });
  if (!agent) return { allowed: false, detail: "AGENT_NOT_FOUND" };

  let perms: any = {};
  try {
    perms = agent.permissions ? JSON.parse(agent.permissions as string) : {};
  } catch {
    perms = {};
  }

  const categoryPerms = perms?.[category];
  const granted = (Array.isArray(categoryPerms) && !categoryPerms.includes("deny") &&
      (categoryPerms.includes(level) ||
        (level === "read" && (categoryPerms.includes("execute") || categoryPerms.includes("write"))))) ||
    (categoryPerms && typeof categoryPerms === "object" && categoryPerms.deny !== true &&
      (categoryPerms[level] === true ||
        (level === "read" && (categoryPerms.execute === true || categoryPerms.write === true))));

  if (!granted) {
    return {
      allowed: false,
      detail: `Agent ${agentRole} lacks ${level} permission on ${category}`,
    };
  }
  return { allowed: true };
}

/** Transition agent lifecycle state. */
export async function transitionAgentLifecycle(
  agentRole: string,
  from: AgentLifecycle,
  to: AgentLifecycle,
  reason?: string,
  actor: string = "SYSTEM",
) {
  const agent = await db.agentRegistry.findUnique({ where: { role: agentRole } });
  if (!agent) throw new Error("AGENT_NOT_FOUND");

  if (agent.status !== from) {
    return {
      already: true,
      current: agent.status,
      requested: to,
      note: `Agent already in ${agent.status}; cannot transition from ${from}`,
    };
  }

  const updated = await db.agentRegistry.update({
    where: { role: agentRole },
    data: {
      status: to,
      updatedAt: new Date(),
      ...(reason ? { ...(agent as any)._extensions?.update ?? {} } : {}),
    },
  });

  // Audit the transition
  await db.auditLog.create({
    data: {
      actor,
      action: "AGENT_LIFECYCLE_TRANSITION",
      entity: "AgentRegistry",
      entityId: updated.id,
      summary: `${agentRole} ${from} → ${to}${reason ? ` — ${reason}` : ""}`,
      detailsJson: JSON.stringify({ from, to, actor }),
    },
  });

  return { updated, transitioned: true };
}

export default {
  seedEnhancedAgents,
  getAgentWithHierarchy,
  checkAgentToolPermission,
  transitionAgentLifecycle,
  DEPARTMENT_HIERARCHY,
  AGENT_LIFECYCLE,
  TOOL_PERMISSION_CATEGORIES,
  PERMISSION_LEVELS,
};