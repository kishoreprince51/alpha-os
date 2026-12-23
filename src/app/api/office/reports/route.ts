import { ownerGuard } from "@/lib/auth";
/**
 * INVESTMENT OFFICE v4 — Day-End Reporting.
 * GET  : ?day= (default today) submission status per department + the report
 *        list; ?id= returns one full report. Missing departments are shown as
 *        "Not submitted" — the office never fabricates a report.
 * POST : { action: "generate", day? } — run the reporting chain now:
 *        employees → departments → CEO consolidated report, built only from
 *        the day's real recorded activity (idempotent upsert per day).
 */
import { ok, fail, handleError, readJson } from "@/lib/api";
import { dayEndStatus, generateDayEndReports, listReports, getReport } from "@/lib/office/reports";
import { istDayKey } from "@/lib/office/state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request) {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");
    if (id) {
      const report = await getReport(id);
      if (!report) return fail("NOT_FOUND", `no report with id ${id}`, 404);
      return ok({ report });
    }
    const day = url.searchParams.get("day") ?? istDayKey();
    if (!DAY_RE.test(day)) return fail("BAD_VALUE", "day must be YYYY-MM-DD");
    const kind = url.searchParams.get("kind") ?? undefined;
    const [status, reports] = await Promise.all([
      dayEndStatus(day),
      listReports({ day, kind, limit: 120 }),
    ]);
    return ok({
      day,
      status,
      reports,
      recentDays: await listReports({ limit: 60 }),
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
    if (action !== "generate") return fail("BAD_ACTION", "expected generate");

    const day = typeof body.day === "string" && DAY_RE.test(body.day) ? body.day : istDayKey();
    const res = await generateDayEndReports(day);
    const status = await dayEndStatus(day);
    return ok({ result: res, status });
  } catch (e) {
    return handleError(e);
  }
}
