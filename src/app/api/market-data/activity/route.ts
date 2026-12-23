/**
 * MARKET DATA ENGINEERING — Agent Activity (screen H).
 * Which specialist is working (real OfficeTask rows), current assignments,
 * last completed tasks, errors, manager instructions (ManagerMessage) and
 * CEO communications for this department.
 */
import { db } from "@/lib/db";
import { ok, handleError, requireOwner } from "@/lib/api";
import { ROSTER, TASK_STATE } from "@/lib/office/roster";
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
    const [tasks, messages] = await Promise.all([
      db.officeTask.findMany({
        where: { agentRole: { in: DATA_ENG_ROLES } },
        orderBy: { startedAt: "desc" },
        take: 100,
      }),
      db.managerMessage.findMany({
        where: { OR: [{ deptKey: "DATA_ENG" }, { fromRole: "DATA_ENG_MANAGER" }, { toRole: "DATA_ENG_MANAGER" }] },
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
    ]);

    const agents = DATA_ENG_ROLES.map((role) => {
      const r = ROSTER.find((x) => x.role === role)!;
      const own = tasks.filter((t) => t.agentRole === role);
      const running = own.find((t) => t.status === "RUNNING") ?? null;
      return {
        role, name: r.name, title: r.title,
        state: running ? (TASK_STATE[running.kind] ?? "ANALYSING") : own[0] ? (own[0].status === "FAILED" ? "ERROR" : "IDLE") : "IDLE",
        current: running ? { id: running.id, kind: running.kind, title: running.title, startedAt: running.startedAt.toISOString() } : null,
        tasks: own.slice(0, 8).map((t) => ({
          id: t.id, kind: t.kind, title: t.title, status: t.status,
          startedAt: t.startedAt.toISOString(), completedAt: t.completedAt?.toISOString() ?? null,
          detail: safeParse(t.detailJson),
        })),
        errors: own.filter((t) => t.status === "FAILED").length,
      };
    });

    return ok({
      agents,
      communications: messages.map((m) => ({
        id: m.id, fromRole: m.fromRole, toRole: m.toRole,
        fromName: ROSTER.find((r) => r.role === m.fromRole)?.name ?? m.fromRole,
        toName: ROSTER.find((r) => r.role === m.toRole)?.name ?? m.toRole,
        direction: m.fromRole === "MASTER_MANAGER" ? "CEO_TO_MANAGER" : "MANAGER_TO_CEO",
        priority: m.priority, status: m.status, body: m.body,
        at: m.createdAt.toISOString(),
      })),
    });
  } catch (e) {
    return handleError(e);
  }
}

function safeParse(s: string): any {
  try { return JSON.parse(s); } catch { return {}; }
}
