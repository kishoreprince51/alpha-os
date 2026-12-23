import { ownerGuard } from "@/lib/auth";
/**
 * CEO ↔ MANAGER MESSAGING API — the two-way internal communication thread
 * (prompt §13). Managers report to the CEO; the CEO delegates, asks for
 * validation and resolves conflicts. Full history is kept in the frontend
 * and database, with priority, status and correlation IDs.
 */
import { db } from "@/lib/db";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { ROSTER_BY_ROLE, DEPARTMENTS } from "@/lib/office/roster";
import { managerMessageToCeo } from "@/lib/approvals";
import { audit } from "@/lib/audit";
import { emit } from "@/lib/office/bus";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const rows = await db.managerMessage.findMany({ orderBy: { createdAt: "desc" }, take: 120 });
    return ok({
      messages: rows.reverse().map((m) => ({
        id: m.id, fromRole: m.fromRole, fromName: ROSTER_BY_ROLE[m.fromRole]?.name ?? m.fromRole,
        toRole: m.toRole, toName: ROSTER_BY_ROLE[m.toRole]?.name ?? m.toRole,
        deptKey: m.deptKey, deptLabel: DEPARTMENTS[m.deptKey as keyof typeof DEPARTMENTS]?.label ?? m.deptKey,
        priority: m.priority, status: m.status, correlationId: m.correlationId,
        body: m.body, createdAt: m.createdAt.toISOString(),
      })),
    });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const body = await readJson(req);
    if (body.action === "send_to_manager") {
      // the CEO (owner-actuated) sends an instruction to a manager
      const toRole = String(body.toRole ?? "");
      const text = String(body.body ?? "").trim();
      if (!ROSTER_BY_ROLE[toRole]) return fail("BAD_INPUT", "unknown toRole", 422);
      if (!text) return fail("BAD_INPUT", "need body", 422);
      const dept = ROSTER_BY_ROLE[toRole].dept;
      const m = await db.managerMessage.create({
        data: {
          fromRole: "MASTER_MANAGER", toRole, deptKey: dept,
          priority: ["LOW", "NORMAL", "HIGH", "URGENT"].includes(String(body.priority)) ? body.priority : "NORMAL",
          status: "SENT", body: text.slice(0, 4000),
          correlationId: body.correlationId ? String(body.correlationId) : null,
        },
      });
      emit({ type: "manager-message", fromRole: "MASTER_MANAGER", dept, priority: m.priority, ts: new Date().toISOString() });
      await audit("USER", "CEO_TO_MANAGER", "ManagerMessage", m.id, `CEO → ${toRole}: ${text.slice(0, 120)}`, {});
      return ok({ id: m.id });
    }
    if (body.action === "manager_report") {
      // a manager reports to the CEO (used by department flows and diagnostics)
      const fromRole = String(body.fromRole ?? "");
      const text = String(body.body ?? "").trim();
      if (!ROSTER_BY_ROLE[fromRole]) return fail("BAD_INPUT", "unknown fromRole", 422);
      if (!text) return fail("BAD_INPUT", "need body", 422);
      const dept = ROSTER_BY_ROLE[fromRole].dept;
      const m = await managerMessageToCeo(fromRole, dept, text, body.evidence ?? {},
        ["LOW", "NORMAL", "HIGH", "URGENT"].includes(String(body.priority)) ? body.priority : "NORMAL",
        body.correlationId ? String(body.correlationId) : undefined);
      return ok({ id: m.id });
    }
    if (body.action === "update_status") {
      const id = String(body.id ?? "");
      const status = String(body.status ?? "");
      if (!["SENT", "ACKNOWLEDGED", "IN_PROGRESS", "ANSWERED", "REJECTED"].includes(status)) {
        return fail("BAD_INPUT", "bad status", 422);
      }
      await db.managerMessage.update({ where: { id }, data: { status } });
      return ok({ id, status });
    }
    return fail("BAD_INPUT", "supported: send_to_manager | manager_report | update_status", 422);
  } catch (e) {
    return handleError(e);
  }
}
