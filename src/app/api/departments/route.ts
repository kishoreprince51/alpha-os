import { ownerGuard } from "@/lib/auth";
/**
 * DEPARTMENTS API — the 19-department company tree: manager, specialist
 * employees, current tasks, recent messages, skill coverage. Every field is
 * derived from real backend rows; nothing is simulated.
 */
import { db } from "@/lib/db";
import { ok, handleError } from "@/lib/api";
import { DEPARTMENTS, DEPT_SEQ, ROSTER, type DeptKey } from "@/lib/office/roster";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const url = new URL(req.url);
    const focus = url.searchParams.get("dept");
    const since = new Date(Date.now() - 24 * 3600 * 1000);
    const [tasks, messages, assignments, skills, profiles] = await Promise.all([
      db.officeTask.findMany({ where: { startedAt: { gte: since } }, orderBy: { startedAt: "desc" }, take: 400 }),
      db.managerMessage.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
      db.skillAssignment.findMany({ where: { status: "ACTIVE" } }),
      db.skillRecord.findMany(),
      db.agentProfile.findMany(),
    ]);
    const skillById = new Map(skills.map((s) => [s.id, s]));
    const skillsByRole = new Map<string, Array<{ name: string; category: string; version: string; shared: boolean }>>();
    for (const a of assignments) {
      const s = skillById.get(a.skillId);
      if (!s) continue;
      const list = skillsByRole.get(a.agentRole) ?? [];
      list.push({ name: s.name, category: s.category, version: a.version, shared: a.shared });
      skillsByRole.set(a.agentRole, list);
    }
    const profileByRole = new Map(profiles.map((p) => [p.role, p]));

    const deptList = DEPT_SEQ.filter((d) => !focus || d.key === focus).map(({ key, manager }, idx) => {
      const members = ROSTER.filter((r) => r.dept === key);
      const roles = new Set<string>(members.map((m) => m.role as string));
      return {
        key,
        seq: DEPT_SEQ.findIndex((x) => x.key === key) + 1,
        label: DEPARTMENTS[key as DeptKey].label,
        blurb: DEPARTMENTS[key as DeptKey].blurb,
        managerRole: manager,
        manager: ROSTER.find((r) => r.role === manager) ?? null,
        employees: members.map((m) => ({
          role: m.role, name: m.name, title: m.title, onFloor: m.desk != null,
          profile: profileByRole.get(m.role)?.description ?? null,
          skills: (skillsByRole.get(m.role) ?? []).map((s) => ({ ...s })),
          runningTask: (() => {
            const t = tasks.find((t2) => t2.agentRole === m.role && t2.status === "RUNNING");
            return t ? { id: t.id, kind: t.kind, title: t.title, startedAt: t.startedAt.toISOString() } : null;
          })(),
          tasks24h: tasks.filter((t) => roles.has(t.agentRole) && t.agentRole === m.role).length,
        })),
        messagesToCeo: messages.filter((m) => m.deptKey === key).slice(0, 8).map((m) => ({
          id: m.id, fromRole: m.fromRole, priority: m.priority, status: m.status,
          body: m.body, createdAt: m.createdAt.toISOString(),
        })),
      };
    });
    return ok({
      departments: deptList,
      totals: { departments: DEPT_SEQ.length, employees: ROSTER.length, managers: DEPT_SEQ.length },
    });
  } catch (e) {
    return handleError(e);
  }
}
