import { ownerGuard } from "@/lib/auth";
/**
 * Scheduler status + DIAGNOSTIC triggers. The office runs autonomously; these
 * manual triggers exist for testing/demos only and are labelled DIAGNOSTIC in
 * the audit trail — they do not bypass any rate limit or risk control.
 */
import { db } from "@/lib/db";
import { scheduler } from "@/lib/office/scheduler";
import { computeOfficeState } from "@/lib/office/state";
import { ok, fail, handleError, readJson } from "@/lib/api";
import { audit } from "@/lib/audit";
import { getRiskConfig } from "@/lib/risklib";
export const runtime = "nodejs"; // Prisma + Python engine require Node APIs

export const dynamic = "force-dynamic";

export async function GET() {
  const __authDenied = await ownerGuard();
  if (__authDenied) return __authDenied;
  try {
    const state = await computeOfficeState();
    return ok({
      runtime: scheduler().status(),
      phase: state.phase,
      scheduler: state.scheduler,
      counts: state.counts,
      killSwitch: state.health.killSwitch,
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
    const cfg = await getRiskConfig();

    if (action === "briefing" || action === "monitor" || action === "eod") {
      if (cfg.killSwitch) {
        return fail("KILL_SWITCH_ENGAGED", "Research actions blocked by kill switch", 423);
      }
      // briefings/EOD are idempotent per-day; monitor is rate-limited by design
      await audit("USER", "SCHEDULER_DIAGNOSTIC", "SchedulerState", "singleton", `Diagnostic trigger: ${action}`, {});
      const s = scheduler() as any;
      const fn = action === "briefing" ? s.runBriefing : action === "monitor" ? s.runMonitorCycle : s.runEodReview;
      await fn.call(s);
      return ok({ triggered: action });
    }

    if (action === "meeting") {
      if (cfg.killSwitch) {
        return fail("KILL_SWITCH_ENGAGED", "Research actions blocked by kill switch", 423);
      }
      const symbol = String(body.symbol ?? "").toUpperCase();
      const inst = await db.instrument.findUnique({ where: { symbol } });
      if (!inst) return fail("INSTRUMENT_NOT_FOUND", `unknown symbol ${symbol}`, 404);
      await audit("USER", "SCHEDULER_DIAGNOSTIC", "CommitteeSession", symbol, `Diagnostic meeting trigger: ${symbol}`, {});
      const res = await (scheduler() as any).runAutoMeeting(symbol, "STOCK_REVIEW", `Opportunity review — ${symbol}`);
      return ok(res);
    }

    return fail("BAD_INPUT", "action must be briefing | monitor | eod | meeting", 422);
  } catch (e) {
    return handleError(e);
  }
}
