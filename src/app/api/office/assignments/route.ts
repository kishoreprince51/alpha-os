import { ownerGuard } from "@/lib/auth";
/**
 * INVESTMENT OFFICE v4 — Employee Assignment Board.
 * GET  : today's (or ?day=) assignments with real statuses, findings copied
 *        from actual execution records, sources used, and the freshest
 *        validated quote per symbol. PENDING means no matching execution
 *        record exists yet — never decorated.
 * POST : { action: "run" } — create the morning assignment plan now
 *        (idempotent per day/role/kind/symbol; the scheduler also runs this
 *        pre-market after the briefing).
 */
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { assignmentBoard, runMorningAssignments } from "@/lib/office/assignments";
import { istDayKey } from "@/lib/office/state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const url = new URL(req.url);
    const day = url.searchParams.get("day") ?? istDayKey();
    if (!DAY_RE.test(day)) return fail("BAD_VALUE", "day must be YYYY-MM-DD");
    const board = await assignmentBoard(day);
    const byStatus = board.reduce<Record<string, number>>((m, a) => {
      m[a.status] = (m[a.status] ?? 0) + 1;
      return m;
    }, {});
    return ok({
      day,
      assignments: board,
      summary: {
        total: board.length,
        completed: byStatus.COMPLETED ?? 0,
        active: byStatus.ACTIVE ?? 0,
        pending: byStatus.PENDING ?? 0,
        failed: byStatus.FAILED ?? 0,
      },
      honestyNote: "An assignment reaches COMPLETED only when a real execution record (committee session, scan run, forecast, data-quality report or portfolio snapshot) matches its symbol and day.",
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
    const action = String(body.action ?? "");
    if (action !== "run") return fail("BAD_ACTION", "expected run");

    const day = typeof body.day === "string" && DAY_RE.test(body.day) ? body.day : istDayKey();
    const res = await runMorningAssignments(day);
    await audit("OWNER", "ASSIGNMENTS_RUN", "EmployeeAssignment", day,
      `Morning assignment plan executed manually: ${res.created} created, ${res.total} total for ${day}`, res);
    return ok({ day, ...res });
  } catch (e) {
    return handleError(e);
  }
}
