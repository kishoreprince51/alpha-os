/**
 * BOSS (CEO) — overview, delegation and reporting surface.
 * Reuses the existing office state, approvals, reports, risk, capital and
 * assignment tables; adds the Boss → Chief Trading Agent delegation trace.
 */
import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { istDayKey, computeOfficeState } from "@/lib/office/state";
import { ROSTER_BY_ROLE } from "@/lib/office/roster";
import { approvalsView } from "@/lib/approvals";
import { getRiskConfig, computeAccountState } from "@/lib/risklib";
import { getCapitalOverview } from "@/lib/capital";
import { engineTransportHealth } from "@/lib/engine";
import { getHierarchyTree, validateHierarchy, getOrgNode, canDelegate, delegationTrace, ORG_NODES } from "@/lib/org/hierarchy";
import { evaluateChiefOutcomes } from "@/lib/chief/chief";

export interface BossDelegationInput {
  targetId: string;
  objective: string;
  symbol?: string;
  priority?: "LOW" | "NORMAL" | "HIGH";
  taskKind?: string;
}

export async function delegateFromBoss(input: BossDelegationInput) {
  const targetId = String(input.targetId || "").trim().toUpperCase();
  const objective = String(input.objective || "").trim().slice(0, 600);
  if (!targetId) return { ok: false as const, error: "BAD_REQUEST", detail: "targetId is required" };
  if (!objective) return { ok: false as const, error: "BAD_REQUEST", detail: "objective is required" };
  const node = getOrgNode(targetId);
  if (!node) return { ok: false as const, error: "UNKNOWN_TARGET", detail: targetId };
  if (targetId === "BOSS") return { ok: false as const, error: "INVALID_TARGET", detail: "Boss cannot delegate to itself" };
  if (!canDelegate("BOSS", targetId)) return { ok: false as const, error: "DELEGATION_NOT_ALLOWED", detail: "Boss can delegate to nodes below Boss only" };

  const priority = input.priority === "HIGH" || input.priority === "LOW" ? input.priority : "NORMAL";
  const symbol = (input.symbol || "ALL").toUpperCase().slice(0, 40);
  const taskKind = String(input.taskKind || "BOSS_DELEGATION").toUpperCase().slice(0, 60);
  const dayKey = istDayKey();
  // map to an existing roster role where one exists (reuse the office roster)
  const rosterRole = node.rosterRoles.find((r) => (ROSTER_BY_ROLE as any)[r]) ?? node.rosterRoles[0] ?? targetId;
  const deptKey = node.deptKeys[0] ?? "EXEC";
  const trace = delegationTrace("BOSS", targetId);

  const existing = await db.employeeAssignment.findFirst({
    where: { dayKey, agentRole: rosterRole, taskKind, symbol },
  });
  const assignment = existing
    ? await db.employeeAssignment.update({
        where: { id: existing.id },
        data: { objective, status: "PENDING", priority, dueAt: new Date(Date.now() + 6 * 3600 * 1000), completedAt: null },
      })
    : await db.employeeAssignment.create({
        data: {
          agentRole: rosterRole, deptKey, taskKind, symbol, objective, status: "PENDING",
          priority, dayKey, dueAt: new Date(Date.now() + 6 * 3600 * 1000),
        },
      });

  await audit("BOSS", "BOSS_DELEGATION", "EmployeeAssignment", assignment.id,
    `Boss delegated to ${node.name} (${targetId}) via ${trace.join(" → ")}: ${objective}`.slice(0, 500),
    { targetId, rosterRole, deptKey, symbol, taskKind, trace, priority }).catch(() => {});

  return {
    ok: true as const,
    assignment: {
      id: assignment.id, agentRole: assignment.agentRole, deptKey: assignment.deptKey,
      taskKind: assignment.taskKind, symbol: assignment.symbol, objective: assignment.objective,
      status: assignment.status, priority: assignment.priority, dayKey: assignment.dayKey,
    },
    target: { id: node.id, name: node.name, title: node.title, kind: node.kind },
    trace,
  };
}

export async function getBossOverview() {
  await evaluateChiefOutcomes(10).catch(() => {});
  const dayKey = istDayKey();
  const [
    office, capital, riskCfg, acct, assignments, pendingRecs, approvals, reports,
    chiefDecisions, agents, modelRuns, auditTail,
  ] = await Promise.all([
    computeOfficeState().catch(() => null),
    getCapitalOverview().catch(() => null),
    getRiskConfig().catch(() => null),
    computeAccountState().catch(() => null),
    db.employeeAssignment.findMany({ where: { dayKey }, orderBy: [{ priority: "desc" }, { dueAt: "asc" }], take: 60 }).catch(() => []),
    db.recommendation.findMany({ where: { status: "PROPOSED" }, orderBy: { createdAt: "desc" }, take: 10, include: { instrument: true } }).catch(() => []),
    approvalsView().catch(() => null),
    db.reportRecord.findMany({ orderBy: { submittedAt: "desc" }, take: 6 }).catch(() => []),
    db.chiefDecision.findMany({ orderBy: { createdAt: "desc" }, take: 6 }).catch(() => []),
    db.agentProfile.findMany().catch(() => []),
    db.modelRun.findMany({ where: { status: "COMPLETE" }, orderBy: { trainedAt: "desc" }, take: 3 }).catch(() => []),
    db.auditLog.findMany({ orderBy: { ts: "desc" }, take: 8 }).catch(() => []),
  ]);

  const agentByRole = new Map<string, any>((agents as any[]).map((a) => [a.role, a] as [string, any]));
  const hierarchyStatus = ORG_NODES.map((n) => {
    const mappedRoles = n.rosterRoles.filter((r) => (ROSTER_BY_ROLE as any)[r] || agentByRole.has(r));
    const enabledProfiles = n.rosterRoles.filter((r) => agentByRole.get(r)?.enabled).length;
    return {
      id: n.id, name: n.name, kind: n.kind, department: n.department, reportsTo: n.parent,
      status: n.existingModules.length > 0 && (mappedRoles.length > 0 || n.kind === "BOSS" || n.kind === "CHIEF") ? "MAPPED_TO_EXISTING" : "PARTIAL",
      mappedRoles, enabledAgentProfiles: enabledProfiles, existingModules: n.existingModules,
      canOverrideRisk: n.canOverrideRisk, canChangeTradingBudget: n.canChangeTradingBudget,
    };
  });

  const parse = (s: string | null | undefined) => { try { return JSON.parse(s || "{}"); } catch { return {}; } };

  return {
    boss: { name: "Boss (CEO)", role: "BOSS", authority: "Highest-level controller; can delegate to every department; cannot override risk or force an over-budget trade." },
    hierarchy: getHierarchyTree(),
    hierarchyValidation: validateHierarchy(),
    hierarchyStatus,
    agents: agents.map((a) => ({
      role: a.role, name: a.name, description: a.description, enabled: a.enabled, weight: a.weight, stats: parse(a.statsJson),
      orgNode: ORG_NODES.find((n) => n.rosterRoles.includes(a.role))?.id ?? null,
    })),
    activeTasks: assignments.map((a) => ({
      id: a.id, agentRole: a.agentRole, deptKey: a.deptKey, taskKind: a.taskKind, symbol: a.symbol,
      objective: a.objective, status: a.status, priority: a.priority, dueAt: a.dueAt?.toISOString() ?? null,
      outputRef: a.outputRef, sessionRef: a.sessionRef,
    })),
    trading: {
      paper: capital?.paper ?? null,
      live: capital?.live ?? null,
      enforcement: capital?.enforcement ?? null,
      account: acct ? {
        equity: acct.equity, cash: acct.cash, marketValue: acct.marketValue,
        unrealizedPnl: acct.unrealizedPnl, realizedToDate: acct.realizedToDate,
        todayPnl: acct.todayPnl, openPositions: acct.positions.length,
      } : null,
    },
    risk: {
      killSwitch: !!riskCfg?.killSwitch, killSwitchReason: riskCfg?.killSwitchReason ?? null,
      tradingEnabled: riskCfg?.tradingEnabled ?? false,
      maxRiskPerTradePct: riskCfg?.maxRiskPerTradePct ?? null,
      maxOpenPositions: riskCfg?.maxOpenPositions ?? null,
      liveTradingEnabled: capital?.live?.liveEnabled ?? false,
    },
    pendingDecisions: pendingRecs.map((r) => ({
      id: r.id, symbol: r.instrument.symbol, recommendation: r.recommendation, status: r.status,
      createdAt: r.createdAt.toISOString(), strategy: r.strategy,
    })),
    pendingApprovals: (approvals as any)?.pending ?? (approvals as any)?.approvals?.filter((a: any) => a.status === "PENDING") ?? [],
    recentChiefDecisions: chiefDecisions.map((d) => ({
      id: d.id, decisionId: d.decisionId, symbol: d.symbol, action: d.action,
      selectedCandidateId: d.selectedCandidateId, riskResult: d.riskResult,
      executionStatus: d.executionStatus, orderId: d.orderId, createdAt: d.createdAt.toISOString(),
    })),
    reports: reports.map((r) => ({
      id: r.id, kind: r.kind, dayKey: r.dayKey, deptKey: r.deptKey, agentRole: r.agentRole,
      title: r.title, generatedVia: r.generatedVia, submittedAt: r.submittedAt.toISOString(),
      summary: parse(r.summaryJson), bodyPreview: r.body.slice(0, 400),
    })),
    systemHealth: {
      officePhase: (office as any)?.phase ?? null,
      activeMeeting: (office as any)?.activeMeeting?.title ?? null,
      todayMeetings: (office as any)?.counts?.meetingsToday ?? null,
      engine: engineTransportHealth(),
      riskEngine: (office as any)?.health?.riskEngine ?? null,
      dataSources: (office as any)?.health?.dataSources ?? null,
      killSwitch: !!riskCfg?.killSwitch,
      latestModelRuns: modelRuns.map((m) => ({ id: m.id, name: m.name ?? null, instrumentSymbol: m.instrumentSymbol ?? null, trainedAt: m.trainedAt })),
      auditTail: auditTail.map((a) => ({ id: a.id, actor: a.actor, action: a.action, entity: a.entity, summary: a.summary, ts: a.ts.toISOString() })),
    },
  };
}
