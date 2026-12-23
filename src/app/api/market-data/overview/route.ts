/**
 * MARKET DATA ENGINEERING — Department Overview (screen A).
 * Manager + 8 specialist profiles with REAL states/assignments (derived from
 * OfficeTask activity), department health from the actual pipeline, and the
 * latest manager report to the CEO. Nothing decorative.
 */
import { db } from "@/lib/db";
import { ok, handleError, requireOwner } from "@/lib/api";
import { ROSTER, TASK_STATE } from "@/lib/office/roster";
import { departmentHealth } from "@/lib/market-data/engine";
import { loadMdConfig, resolveEnabled } from "@/lib/market-data/config";
import { getSessionInfo } from "@/lib/market-data/session";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DATA_ENG_ROLES = [
  "DATA_ENG_MANAGER",
  "DATA_SOURCE_DISCOVERY_AGENT",
  "LIVE_MARKET_DATA_AGENT",
  "HISTORICAL_DATA_AGENT",
  "FNO_DATA_AGENT",
  "DATA_VALIDATION_AGENT",
  "DATA_NORMALISATION_AGENT",
  "API_INTEGRATION_AGENT",
  "DATA_STORAGE_AGENT",
];

export async function GET() {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const since = new Date(Date.now() - 24 * 3600_000);
    const [tasks, health, session, lastReport, sources] = await Promise.all([
      db.officeTask.findMany({
        where: { agentRole: { in: DATA_ENG_ROLES }, startedAt: { gte: new Date(Date.now() - 7 * 24 * 3600_000) } },
        orderBy: { startedAt: "desc" },
        take: 150,
      }),
      departmentHealth(),
      getSessionInfo("NSE"),
      db.managerMessage.findFirst({
        where: { fromRole: "DATA_ENG_MANAGER" },
        orderBy: { createdAt: "desc" },
      }),
      db.marketDataSource.findMany(),
    ]);

    const runningByRole = new Map<string, typeof tasks[number]>();
    const lastByRole = new Map<string, typeof tasks[number]>();
    for (const t of tasks) {
      if (t.status === "RUNNING" && !runningByRole.has(t.agentRole)) runningByRole.set(t.agentRole, t);
      if (!lastByRole.has(t.agentRole)) lastByRole.set(t.agentRole, t);
    }

    const agents = DATA_ENG_ROLES.map((role) => {
      const r = ROSTER.find((x) => x.role === role)!;
      const running = runningByRole.get(role) ?? null;
      const last = lastByRole.get(role) ?? null;
      const agentTasks = tasks.filter((t) => t.agentRole === role);
      const state = running
        ? (TASK_STATE[running.kind] ?? "ANALYSING")
        : last
          ? (last.status === "FAILED" ? "ERROR" : "IDLE")
          : "IDLE";
      return {
        role, name: r.name, title: r.title, accent: r.accent, state,
        assignment: running ? { id: running.id, kind: running.kind, title: running.title, startedAt: running.startedAt.toISOString() } : null,
        lastCompleted: last && last.status !== "RUNNING"
          ? { kind: last.kind, title: last.title, status: last.status, at: (last.completedAt ?? last.startedAt).toISOString() }
          : null,
        tasks24h: agentTasks.filter((t) => t.startedAt >= since).length,
        errors7d: agentTasks.filter((t) => t.status === "FAILED").length,
      };
    });

    const quarantinedRecent = await db.marketDataQuarantine.count({ where: { createdAt: { gte: since } } });
    const operationalCount = health.providersOperational.length;
    const deptHealth =
      operationalCount === 0 ? "CONFIGURATION_REQUIRED"
        : quarantinedRecent > 10 ? "DEGRADED"
          : health.errors24h > 20 ? "DEGRADED"
            : "OPERATIONAL";

    return ok({
      department: {
        key: "DATA_ENG",
        label: "Market Data Engineering",
        manager: { role: "DATA_ENG_MANAGER", name: ROSTER.find((r) => r.role === "DATA_ENG_MANAGER")!.name },
        agents,
        health: deptHealth,
      },
      session,
      pipelineHealth: health,
      latestManagerReport: lastReport
        ? { body: lastReport.body, priority: lastReport.priority, at: lastReport.createdAt.toISOString() }
        : null,
      config: { mode: loadMdConfig().mode },
      enabledProviders: sources.filter((s) => resolveEnabled(s.id).enabled).map((s) => s.id),
    });
  } catch (e) {
    return handleError(e);
  }
}
