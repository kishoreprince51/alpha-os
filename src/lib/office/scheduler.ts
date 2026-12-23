/**
 * AUTONOMOUS OFFICE SCHEDULER — Stage 3 durable edition.
 *
 * The CEO delegates real work on a market-aware cadence; every cycle is now a
 * DURABLE WORKFLOW with an idempotency key (one briefing per IST day, one
 * monitor window per 5-minute slot, one EOD per day, one watch per 30-minute
 * slot). The scheduler itself is a thin ticker: it only decides WHICH
 * workflow to create — the workflow engine handles checkpointing, retries,
 * leases and recovery. A crashed cycle is resumed by the boot reconciler; a
 * restarted server can never duplicate a briefing or a decision.
 *
 *   PRE_MARKET  (08:00–09:15 IST, weekdays): BRIEFING workflow
 *   OPEN        (09:15–15:30 IST, weekdays): MONITOR_CYCLE every 5 min;
 *               significant moves trigger CEO-chaired committee meetings
 *               (rate-limited: max 3/day, 20-min cooldown, 1/symbol/day)
 *   POST_MARKET (15:30–17:30 IST): EOD_REVIEW workflow
 *   CLOSED/WEEKEND: NEWS_WATCH every 30 min (no LLM)
 *
 * Concurrency: an in-memory running flag (correct semantics — it dies with
 * the process) prevents overlapping ticks; durable state lives in the
 * workflow rows, never in a persisted "busy" boolean.
 */
import { db, dbBoot, withSqliteRetry } from "@/lib/db";
import { getRiskConfig } from "@/lib/risklib";
import { postNoticeboard, startTask, endTask } from "@/lib/office/store";
import { istDayKey, marketPhase } from "@/lib/office/state";
import { reconcileWorkflows } from "@/lib/workflow/engine";
import { ensureSchedulerKindsRegistered, runSchedulerWorkflow } from "@/lib/workflow/kinds";
import { ensureCommitteeKindsRegistered } from "@/lib/orchestrator";
import { ensureMarketDataKindsRegistered } from "@/lib/market-data/workflows";

const TICK_MS = 30_000;
const MONITOR_INTERVAL_MS = 5 * 60_000;
const WATCH_INTERVAL_MS = 30 * 60_000;
const MD_QUOTES_INTERVAL_MS = 5 * 60_000; // aligned with the MCP-CM crawl cadence
const MD_EOD_AFTER_IST_MIN = 1125; // 18:45 IST — TejHQ publishes ~18:30
const MD_SWEEP_AFTER_IST_MIN = 1170; // 19:30 IST
const PAPER_TICK_INTERVAL_MS = 60_000; // paper market tick (pending orders, trailing, exits)

const G = globalThis as unknown as { __alphaScheduler?: Scheduler };

class Scheduler {
  private timer: NodeJS.Timeout | null = null;
  private starting = false;
  private running = false; // in-memory cycle overlap guard (crash-safe by design)
  private lastPaperTickAt = 0; // in-memory guard; paper processing is idempotent anyway

  async start() {
    if (this.starting) return;
    this.starting = true;
    try {
      ensureSchedulerKindsRegistered();
      ensureCommitteeKindsRegistered();
      ensureMarketDataKindsRegistered();
      // Safety net: the instrumentation hook awaits dbBoot() before calling
      // this, but any other entry point (tests, API) gets the same guarantee —
      // the first scheduler write never races the DB bootstrap.
      await dbBoot().catch((e) => console.error("[office] dbBoot failed before scheduler start:", e?.message ?? e));
      await withSqliteRetry(
        () => db.schedulerState.upsert({
          where: { id: "singleton" },
          create: { id: "singleton", bootAt: new Date(), phase: "BOOT", busy: false },
          update: { bootAt: new Date(), busy: false },
        }),
        { label: "scheduler singleton upsert" },
        );
    } catch (e) {
      // A failed start must not latch the starting flag — otherwise every
      // later attempt returns silently and the scheduler never runs again.
      this.starting = false;
      throw e;
    }
    // Boot catch-up with jitter — the CEO "arrives at the office".
    const jitter = 20_000 + Math.floor(Math.random() * 25_000);
    setTimeout(() => { this.tick().catch(() => {}); }, jitter);
    this.timer = setInterval(() => { this.tick().catch(() => {}); }, TICK_MS);
    console.log(`[office] autonomous scheduler started (first tick in ${Math.round(jitter / 1000)}s)`);

    // Recover workflows interrupted by the previous shutdown/crash.
    reconcileWorkflows()
      .then((r) => { if (r.reclaimed > 0) console.log(`[workflow] reconciled ${r.reclaimed} interrupted workflow(s)`); })
      .catch((e) => console.error("[workflow] reconcile failed:", e?.message));
    // and keep reclaiming expired leases on every tick (a workflow whose owner
    // died mid-run keeps a live-looking lease until it expires)
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.starting = false;
  }

  private async setState(patch: Record<string, any>) {
    await db.schedulerState.update({ where: { id: "singleton" }, data: patch }).catch(() => {});
  }

  private async tick() {
    if (this.running) return; // a cycle is in flight — durable, will finish or be reconciled
    this.running = true;
    try {
      // reclaim workflows whose lease expired (owner died) — cheap query, runs every tick.
      // The Operations Manager owns recovery: real work, really attributed.
      const rec = await reconcileWorkflows().catch(() => ({ resumed: [], reclaimed: 0 }) as Awaited<ReturnType<typeof reconcileWorkflows>>);
      if (rec.reclaimed > 0) {
        const t = await startTask("OPERATIONS_MANAGER", "RECOVERY", `Recovered ${rec.reclaimed} interrupted workflow(s)`);
        await endTask(t.id, "COMPLETED", { reclaimed: rec.reclaimed, ids: rec.resumed.slice(0, 5) });
      }
      const state = await db.schedulerState.findUnique({ where: { id: "singleton" } });
      if (!state) return;
      const phase = marketPhase();
      const day = istDayKey();
      await this.setState({ phase });

      // daily counters reset
      if (state.committeeRunsDay !== day) {
        await this.setState({ committeeRunsDay: day, committeeRuns: 0 });
        state.committeeRuns = 0;
      }

      const briefedToday = state.lastBriefingAt && istDayKey(state.lastBriefingAt) === day;
      const cfg = await getRiskConfig();

      // ── KILL SWITCH: hard halt of autonomous research ──
      if (cfg.killSwitch) {
        const alerted = await db.noticeboardPost.findFirst({
          where: { kind: "ALERT", createdAt: { gte: new Date(Date.now() - 60 * 60_000) } },
        });
        if (!alerted) {
          await postNoticeboard({
            kind: "ALERT", source: "RISK", dataLabel: "N/A",
            title: "Emergency research halt active",
            body: `The kill switch is ENGAGED (${cfg.killSwitchReason ?? "manual"}). The CEO has suspended all autonomous research and meetings. No new recommendations will be published until it is lifted.`,
          });
        }
        return;
      }

      // ── Owner pause (Telegram "pause research" / web): softer halt ──
      const paused = await db.setting.findUnique({ where: { key: "research_paused" } });
      if (paused?.value === "true") {
        await this.setState({ phase: "PAUSED_BY_OWNER" });
        return; // no scheduled cycles while the Owner has paused research
      }

      // ── briefing (pre-market, or boot catch-up within 10 min of boot) ──
      if (!briefedToday && (phase === "PRE_MARKET" || Date.now() - state.bootAt.getTime() < 10 * 60_000)) {
        const res = await runSchedulerWorkflow("BRIEFING", {}, `briefing:${day}`);
        if (!res.duplicate) await this.setState({ lastBriefingAt: new Date() });
        return;
      }

      // ── Investment Office v4: morning assignment plan (after the briefing) ──
      // Pre-market on weekdays, or boot catch-up: a server started later in the
      // day still produces today's plan (honestly, and late). Idempotent per day.
      const istWeekday = !["Sat", "Sun"].includes(new Date().toLocaleDateString("en-US", { timeZone: "Asia/Kolkata", weekday: "short" }));
      if (
        state.assignmentsDay !== day && istWeekday &&
        (phase === "PRE_MARKET" || Date.now() - state.bootAt.getTime() < 10 * 60_000)
      ) {
        const res = await runSchedulerWorkflow("MORNING_ASSIGNMENTS", { day }, `assignments:${day}`);
        if (!res.duplicate) await this.setState({ assignmentsDay: day, lastAssignmentsAt: new Date() });
      }

      // ── Paper market tick (OPEN and POST_MARKET; CLOSED runs once for expiry) ──
      await this.paperTick();

      if (phase === "OPEN") {
        const due = !state.lastMonitorAt || Date.now() - state.lastMonitorAt.getTime() >= MONITOR_INTERVAL_MS;
        if (due) {
          const slot = Math.floor(Date.now() / MONITOR_INTERVAL_MS);
          const res = await runSchedulerWorkflow("MONITOR_CYCLE", { slot }, `monitor:${slot}`);
          if (!res.duplicate) await this.setState({ lastMonitorAt: new Date() });
        }
        // ── Market Data Engineering: quote collection cycle (5-min slots) ──
        const mdDue = !state.lastMdQuotesAt || Date.now() - state.lastMdQuotesAt.getTime() >= MD_QUOTES_INTERVAL_MS;
        if (mdDue) {
          const slot = Math.floor(Date.now() / MD_QUOTES_INTERVAL_MS);
          const res = await runSchedulerWorkflow("MARKET_DATA_QUOTES", { slot }, `md-quotes:${slot}`);
          if (!res.duplicate) await this.setState({ lastMdQuotesAt: new Date() });
        }
        return;
      }

      if (phase === "POST_MARKET") {
        const eodDone = state.lastEodAt && istDayKey(state.lastEodAt) === day;
        if (!eodDone) {
          const res = await runSchedulerWorkflow("EOD_REVIEW", {}, `eod:${day}`);
          if (!res.duplicate) await this.setState({ lastEodAt: new Date() });
        }
        await this.maybeMarketDataCycles(state, day);
        await this.maybeDayEndReports(state, day);
        return;
      }

      // CLOSED / WEEKEND — light provider/event watch
      const watchDue = !state.lastNewsCheckAt || Date.now() - state.lastNewsCheckAt.getTime() >= WATCH_INTERVAL_MS;
      if (watchDue) {
        const slot = Math.floor(Date.now() / WATCH_INTERVAL_MS);
        const res = await runSchedulerWorkflow("NEWS_WATCH", { slot }, `watch:${slot}`);
        if (!res.duplicate) await this.setState({ lastNewsCheckAt: new Date() });
      }
      await this.maybeMarketDataCycles(state, day);
      await this.maybeDayEndReports(state, day);
    } catch (e: any) {
      await this.setState({ lastError: String(e.message ?? e).slice(0, 300) }).catch(() => {});
      console.error("[office] scheduler tick failed:", e?.message);
      await postNoticeboard({
        kind: "ANNOUNCEMENT", source: "SYSTEM", dataLabel: "N/A",
        title: "Scheduled cycle error",
        body: `A scheduled cycle failed and was recorded: ${String(e.message ?? e).slice(0, 200)}. The office will retry on the next schedule tick. No data was fabricated.`,
      }).catch(() => {});
    } finally {
      this.running = false;
    }
  }

  /** Paper market tick — pending-order processing, trailing stops, exit
   * triggers. Direct in-process job (fast + idempotent): a repeat after a
   * restart is harmless because fills re-check order status. During market
   * hours every 60s; post-market settles final exits and DAY expiries. */
  private async paperTick() {
    if (Date.now() - this.lastPaperTickAt < PAPER_TICK_INTERVAL_MS) return;
    this.lastPaperTickAt = Date.now();
    try {
      const { processPendingOrders } = await import("@/lib/paper-orders");
      const res = await processPendingOrders();
      if (res.filled.length || res.exits.length || res.expired) {
        console.log(`[paper] tick: ${res.filled.length} filled, ${res.exits.length} exits, ${res.expired} expired`);
      }
    } catch (e: any) {
      console.error("[paper] tick failed (recorded, will retry next tick):", String(e?.message ?? e).slice(0, 200));
    }
  }

  /** Investment Office v4: day-end reporting chain — after the EOD review
   * has had time to settle (17:00 IST), once per IST weekday. Employees →
   * departments → CEO consolidated report, built only from real activity. */
  private async maybeDayEndReports(state: { dayEndReportsDay: string | null }, day: string) {
    const istMin =
      parseInt(new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }), 10) * 60 +
      parseInt(new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", minute: "2-digit" }), 10);
    const istWeekday = !["Sat", "Sun"].includes(new Date().toLocaleDateString("en-US", { timeZone: "Asia/Kolkata", weekday: "short" }));

    if (istMin >= 1020 && istWeekday && state.dayEndReportsDay !== day) { // 17:00 IST
      const res = await runSchedulerWorkflow("DAY_END_REPORTS", { day }, `day-end:${day}`);
      if (!res.duplicate) await this.setState({ dayEndReportsDay: day, lastDayEndAt: new Date() });
    }
  }

  /** Market Data Engineering off-hours cycles: daily EOD sync (after TejHQ
   * publication, ~18:45 IST) and the daily provider verification sweep
   * (19:30 IST). Weekends included — sources publish/can be verified then. */
  private async maybeMarketDataCycles(state: { mdEodSyncDay: string | null; mdSweepDay: string | null }, day: string) {
    const istMin =
      parseInt(new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }), 10) * 60 +
      parseInt(new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", minute: "2-digit" }), 10);

    if (istMin >= MD_EOD_AFTER_IST_MIN && state.mdEodSyncDay !== day) {
      const res = await runSchedulerWorkflow("MARKET_DATA_EOD_SYNC", { day }, `md-eod:${day}`);
      if (!res.duplicate) await this.setState({ mdEodSyncDay: day, lastMdEodSyncAt: new Date() });
    }
    if (istMin >= MD_SWEEP_AFTER_IST_MIN && state.mdSweepDay !== day) {
      const res = await runSchedulerWorkflow("MARKET_DATA_SOURCE_SWEEP", { day }, `md-sweep:${day}`);
      if (!res.duplicate) await this.setState({ mdSweepDay: day, lastMdSweepAt: new Date() });
    }
  }

  /** Manual CEO-chaired meeting (from the UI "convene" button). */
  async runAutoMeeting(symbol: string, meetingType: string, title: string) {
    ensureSchedulerKindsRegistered();
    ensureCommitteeKindsRegistered();
    const { runCommittee } = await import("@/lib/orchestrator");
    const phase = marketPhase();
    const state = await db.schedulerState.findUnique({ where: { id: "singleton" } });
    if (phase === "OPEN") {
      if ((state?.committeeRuns ?? 0) >= 3) return { skipped: "daily limit" };
    }
    const res = await runCommittee(symbol, "SINGLE", { meetingType, title, triggeredBy: "CEO" });
    if (!(res as any).duplicate && phase === "OPEN") {
      await this.setState({ committeeRuns: (state?.committeeRuns ?? 0) + 1 }).catch(() => {});
    }
    return res;
  }

  status() {
    return { running: !!this.timer, tickMs: TICK_MS };
  }
}

export function scheduler(): Scheduler {
  if (!G.__alphaScheduler) G.__alphaScheduler = new Scheduler();
  return G.__alphaScheduler;
}

/** Called from instrumentation.ts on server boot. */
export function startOfficeScheduler() {
  return scheduler().start();
}
