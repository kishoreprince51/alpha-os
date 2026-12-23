/**
 * SCHEDULER WORKFLOW KINDS — Stage 3.
 *
 * The autonomous office cycles (briefing, monitor, EOD review, off-hours
 * watch) are durable workflows with idempotency keys, so a restart can never
 * duplicate a briefing or a monitoring window, and an interrupted cycle
 * resumes from its last completed step instead of being lost.
 *
 * Also registers TEST_SLEEP (only when ALPHA_TEST_MODE=1) — a clearly
 * labelled test mode used by the crash-recovery test suite.
 */
import { db } from "@/lib/db";
import { runEngine } from "@/lib/engine";
import { llmJson } from "@/lib/llm";
import { getBars } from "@/lib/prices";
import { getRiskConfig } from "@/lib/risklib";
import { audit } from "@/lib/audit";
import { runCommittee } from "@/lib/orchestrator";
import { startTask, endTask, postNoticeboard } from "@/lib/office/store";
import { emit, setTyping } from "@/lib/office/bus";
import { istDayKey, marketPhase } from "@/lib/office/state";
import { sendTelegram } from "@/lib/telegram";
import { registerWorkflowKind, createWorkflow, executeWorkflow, requeueWorkflow } from "@/lib/workflow/engine";
import { runMorningAssignments } from "@/lib/office/assignments";
import { maybeCapitalCheckin } from "@/lib/finance";
import { generateDayEndReports } from "@/lib/office/reports";

const SIGNIFICANT_MOVE_PCT = 1.5;

/**
 * Run a scheduler workflow through the engine (create + execute), idempotent
 * by key. A FAILED earlier run with the same key is requeued (bounded by
 * maxResumes) instead of silently re-created or silently dropped; an
 * exhausted workflow raises a noticeboard incident for the owner.
 */
export async function runSchedulerWorkflow(
  kind: string, input: Record<string, any>, idemKey: string,
): Promise<{ status: string; duplicate: boolean; workflowId: string }> {
  const created = await createWorkflow(kind, input, { idemKey, trigger: "SCHEDULER" });
  if (!created.created) {
    const existing = await db.workflow.findUnique({ where: { id: created.workflowId } });
    if (existing && ["FAILED", "DEAD_LETTERED"].includes(existing.status)) {
      const rq = await requeueWorkflow(existing.id, "SCHEDULER");
      if (rq.reason?.startsWith("RESUME_ATTEMPTS_EXHAUSTED")) {
        await postNoticeboard({
          kind: "ALERT", source: "SYSTEM", dataLabel: "N/A",
          title: `Scheduled ${kind} failed permanently`,
          body: `The ${kind} workflow (${idemKey}) exhausted its resume attempts and is parked in the dead-letter queue: ${existing.error ?? "unknown error"}. No data was fabricated; investigate via Workflows.`,
        }).catch(() => {});
        return { status: "DEAD_LETTERED", duplicate: true, workflowId: existing.id };
      }
      return { status: rq.status, duplicate: true, workflowId: existing.id };
    }
    return { status: existing?.status ?? "DUPLICATE", duplicate: true, workflowId: created.workflowId };
  }
  const res = await executeWorkflow(created.workflowId);
  return { status: res.status, duplicate: false, workflowId: created.workflowId };
}

function changePctFromBars(bars: { close: number }[]): number | null {
  if (bars.length >= 2 && bars[1].close) {
    return Math.round(((bars[0].close - bars[1].close) / bars[1].close) * 10000) / 100;
  }
  return null;
}

// ─────────────────────────── BRIEFING ───────────────────────────
// GATHER (providers/events/scan/kronos) → CEO_MESSAGE (LLM, grounded) → PUBLISH

async function briefingGather(ctx: Parameters<import("@/lib/workflow/engine").StepHandler>[0]) {
  const day = istDayKey();
  const tConn = await startTask("MARKET_ANALYST", "CONNECTIVITY", "Provider connectivity & overnight check");
  const tNews = await startTask("NEWS_ANALYST", "NEWS", "Overnight news & today's event scan");
  const tScan = await startTask("TECHNICAL_ANALYST", "SCAN", "Universe scan for research candidates");
  const tKronos = await startTask("KRONOS_SPECIALIST", "FORECAST", "Kronos scenario forecast — NIFTY 50");

  const indices = await db.instrument.findMany({ where: { symbol: { in: ["NIFTY50", "BANKNIFTY", "INDIAVIX"] } } });
  const providerRows = await db.dataProviderStatus.findMany();
  const idxSnapshot: Array<{ symbol: string; close: number; changePct: number; barTs: string; source: string }> = [];
  for (const idx of indices) {
    const bars = await db.priceBar.findMany({ where: { instrumentId: idx.id, timeframe: "1d" }, orderBy: { ts: "desc" }, take: 2 });
    const chg = changePctFromBars(bars);
    if (bars.length >= 2 && chg != null) {
      idxSnapshot.push({ symbol: idx.symbol, close: bars[0].close, changePct: chg, barTs: bars[0].ts.toISOString(), source: bars[0].source });
    }
  }
  await endTask(tConn.id, "COMPLETED", {
    providers: providerRows.map((p) => `${p.provider}:${p.mode}/${p.status}`),
    indices: idxSnapshot,
  });

  const dayStart = new Date(day + "T00:00:00+05:30");
  const dayEnd = new Date(day + "T23:59:59+05:30");
  const events = await db.economicEvent.findMany({ where: { eventDate: { gte: dayStart, lte: dayEnd } }, orderBy: { eventDate: "asc" }, take: 8 });
  await endTask(tNews.id, "COMPLETED", { events: events.length });

  let scanTop: any[] = [];
  try {
    const stocks = await db.instrument.findMany({ where: { segment: "EQ", isActive: true }, select: { symbol: true, id: true } });
    const nifty = await db.instrument.findUnique({ where: { symbol: "NIFTY50" } });
    const indexBars = nifty ? await getBars(nifty.id, "1d", 300) : [];
    const universe: Array<{ symbol: string; bars: any[] }> = [];
    for (const s of stocks) {
      const bars = await getBars(s.id, "1d", 130);
      if (bars.length >= 70) universe.push({ symbol: s.symbol, bars });
    }
    if (universe.length && indexBars.length) {
      const res = await runEngine<any>("scan", { universe, index_bars: indexBars, params: { top_n: 5 } }, 180_000);
      scanTop = res.results ?? [];
    }
    await endTask(tScan.id, "COMPLETED", { candidates: scanTop.length });
  } catch (e: any) {
    await endTask(tScan.id, "FAILED", { error: String(e.message ?? e) });
  }

  let kronos: any = null;
  try {
    const nifty = await db.instrument.findUnique({ where: { symbol: "NIFTY50" } });
    if (nifty) {
      const bars = await getBars(nifty.id, "1d", 180);
      kronos = await runEngine<any>("kronos.forecast", { symbol: "NIFTY50", bars, horizon: 5, source: "MIXED" }, 60_000);
      await db.kronosForecastRow.create({
        data: {
          symbol: "NIFTY50", backend: kronos.backend, modelVersion: kronos.model_version,
          horizon: kronos.horizon_bars, forecastJson: JSON.stringify(kronos),
          inputStart: new Date(kronos.input.first_ts), inputEnd: new Date(kronos.input.last_ts),
        },
      });
      if (scanTop[0]) {
        const inst = await db.instrument.findUnique({ where: { symbol: scanTop[0].symbol } });
        if (inst) {
          const b2 = await getBars(inst.id, "1d", 180);
          if (b2.length >= 30) {
            const k2 = await runEngine<any>("kronos.forecast", { symbol: inst.symbol, bars: b2, horizon: 5, source: "MIXED" }, 60_000);
            await db.kronosForecastRow.create({
              data: {
                symbol: inst.symbol, backend: k2.backend, modelVersion: k2.model_version,
                horizon: k2.horizon_bars, forecastJson: JSON.stringify(k2),
                inputStart: new Date(k2.input.first_ts), inputEnd: new Date(k2.input.last_ts),
              },
            });
          }
        }
      }
    }
    await endTask(tKronos.id, "COMPLETED", { backend: kronos?.backend, expectedMovePct: kronos?.expected_move_pct });
  } catch (e: any) {
    await endTask(tKronos.id, "FAILED", { error: String(e.message ?? e) });
  }

  return {
    output: {
      day, idxSnapshot,
      providers: providerRows.map((p) => `${p.provider}:${p.mode}/${p.status}`),
      events: events.map((e) => ({ title: e.title, impact: e.impact, at: e.eventDate.toISOString() })),
      scanTop: scanTop.slice(0, 5).map((s: any) => ({ symbol: s.symbol, score: s.score, note: s.note })),
      kronos: kronos ? { backend: kronos.backend, expected_move_pct: kronos.expected_move_pct, band_width_pct: kronos.band_width_pct, validation: kronos.validation?.verdict } : null,
    },
  };
}

function fallbackBriefing(g: any): string {
  const idx = g.idxSnapshot.map((i: any) => `${i.symbol} ${i.changePct >= 0 ? "+" : ""}${i.changePct}%`).join(", ") || "index data unavailable";
  const ev = g.events.length ? `${g.events.length} scheduled event(s) today (first: ${g.events[0].title}).` : "No scheduled market events today.";
  const scan = g.scanTop.length
    ? `The scanner ranked ${g.scanTop.slice(0, 3).map((s: any) => s.symbol).join(", ")} as the strongest research candidates.`
    : "The scanner found no high-quality candidates today — that itself is information.";
  const k = g.kronos
    ? `Kronos desk (${g.kronos.backend}) models a ${g.kronos.expected_move_pct >= 0 ? "+" : ""}${g.kronos.expected_move_pct}% median 5-session scenario for the index with a ${g.kronos.band_width_pct}% uncertainty band (${g.kronos.validation} vs random-walk baseline).`
    : "The Kronos forecast desk is unavailable this morning.";
  return `Good morning. Overnight summary: ${idx} (SIMULATED data). ${ev} ${scan} ${k} The team is monitoring; I will call a meeting if a significant move warrants one. All prices in this office are clearly labelled — nothing is represented as a live feed.`;
}

async function briefingPublish(ctx: Parameters<import("@/lib/workflow/engine").StepHandler>[0]) {
  const g = ctx.outputs.GATHER as any;
  const tCeo = await startTask("MASTER_MANAGER", "BRIEFING", "Preparing the morning briefing");
  const evidence = {
    phase: marketPhase(), ist_date: g.day,
    indices: g.idxSnapshot,
    providers: g.providers,
    events: g.events,
    scan_top: g.scanTop.slice(0, 3),
    kronos: g.kronos ?? "unavailable",
    data_honesty: "Prices are SIMULATED (seeded MOCK bars). Provider status is listed. Nothing here is a live feed.",
  };
  setTyping("MASTER_MANAGER", null, true);
  const llm = await llmJson<{ message: string; watchlist: string[] }>(
    { budgetLeft: 2, callsUsed: 0 },
    "You are the CEO (Chief Investment Officer) of Project Alpha, an AI investment research office. Write the morning briefing to the owner. Use ONLY the supplied evidence. Be concise, specific and honest about data quality (prices are SIMULATED unless stated). Never promise profits. It is fine to say there is nothing attractive today. 120-180 words.",
    `EVIDENCE:\n${JSON.stringify(evidence).slice(0, 6000)}\n\nRespond as JSON: {"message": str (the briefing text), "watchlist": [max 3 symbols to watch, from evidence only]}`,
  );
  setTyping("MASTER_MANAGER", null, false);
  const message = llm?.message ?? fallbackBriefing(g);
  const watch = llm?.watchlist?.filter((w) => typeof w === "string").slice(0, 3) ?? g.scanTop.slice(0, 3).map((s: any) => s.symbol);

  await postNoticeboard({
    kind: "CEO_MESSAGE", source: "CEO", pinned: true, dataLabel: "SIMULATED",
    title: `CEO morning briefing — ${g.day}`,
    body: message,
    payload: { watchlist: watch, evidence_summary: evidence, mode: llm ? "LLM" : "FALLBACK" },
  });
  if (g.events.length) {
    await postNoticeboard({
      kind: "EVENTS", source: "SCHEDULER", dataLabel: "SIMULATED",
      title: "Today's market events",
      body: g.events.map((e: any) => `• ${new Date(e.at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} IST — ${e.title} (${e.impact} impact)`).join("\n"),
      payload: { events: g.events },
    });
  }
  await postNoticeboard({
    kind: "ANNOUNCEMENT", source: "SCHEDULER", dataLabel: "N/A",
    title: "Morning market briefing completed",
    body: `Provider connectivity checked, ${g.events.length} events reviewed, ${g.scanTop.length} scan candidates, Kronos forecast ${g.kronos ? `produced (${g.kronos.backend})` : "unavailable"}. Watchlist: ${watch.join(", ") || "—"}.`,
  });
  await endTask(tCeo.id, "COMPLETED", { mode: llm ? "LLM" : "FALLBACK", watchlist: watch });

  await sendTelegram("BRIEFING",
    `Project Alpha — Morning briefing (${g.day})\n\n${message.slice(0, 1200)}\n\nWatchlist: ${watch.join(", ") || "—"}\n— CEO, Project Alpha (research only, not investment advice)`);
  await audit("AGENT:MASTER_MANAGER", "MORNING_BRIEFING", "NoticeboardPost", g.day,
    `Briefing published (mode ${llm ? "LLM" : "FALLBACK"}, watchlist: ${watch.join(", ") || "—"})`, {});
  emit({ type: "agent-state", role: "MASTER_MANAGER", state: "COMPLETED", ts: new Date().toISOString() });
  return { output: { published: true, mode: llm ? "LLM" : "FALLBACK" } };
}

// ─────────────────────────── MONITOR CYCLE ───────────────────────────

async function monitorScan(ctx: Parameters<import("@/lib/workflow/engine").StepHandler>[0]) {
  const tMon = await startTask("MARKET_ANALYST", "MONITOR", "Intraday significant-move watch");
  const stocks = await db.instrument.findMany({
    where: { segment: "EQ", isActive: true }, orderBy: { mcapCr: "desc" }, take: 12,
    select: { symbol: true, id: true, sector: true },
  });
  const movers: Array<{ symbol: string; sector: string; changePct: number }> = [];
  for (const s of stocks) {
    const bars = await db.priceBar.findMany({ where: { instrumentId: s.id, timeframe: "1d" }, orderBy: { ts: "desc" }, take: 2 });
    const chg = changePctFromBars(bars);
    if (chg != null && Math.abs(chg) >= SIGNIFICANT_MOVE_PCT) movers.push({ symbol: s.symbol, sector: s.sector, changePct: chg });
  }
  await endTask(tMon.id, "COMPLETED", { significant: movers });
  return { output: { movers } };
}

async function monitorMaybeMeeting(ctx: Parameters<import("@/lib/workflow/engine").StepHandler>[0]) {
  const s = ctx.outputs.SCAN_MOVERS as any;
  const state = await db.schedulerState.findUnique({ where: { id: "singleton" } });
  const runs = state?.committeeRuns ?? 0;
  const lastMeeting = await db.committeeSession.findFirst({ orderBy: { startedAt: "desc" } });
  const cooldownOk = !lastMeeting || Date.now() - lastMeeting.startedAt.getTime() >= 20 * 60_000;
  const MAX_MEETINGS_PER_DAY = 3;

  if (!(s.movers?.length) || runs >= MAX_MEETINGS_PER_DAY || !cooldownOk) {
    return { output: { meetingHeld: false, reason: s.movers?.length ? "rate limits" : "no significant moves" } };
  }
  s.movers.sort((a: any, b: any) => Math.abs(b.changePct) - Math.abs(a.changePct));
  const target = s.movers[0];
  await postNoticeboard({
    kind: "RESEARCH", source: "CEO", dataLabel: "SIMULATED",
    title: `Significant move: ${target.symbol} ${target.changePct >= 0 ? "+" : ""}${target.changePct}%`,
    body: `The Market Analyst flagged ${target.symbol} (${target.sector}) moving ${target.changePct}% on SIMULATED data. The CEO is convening an opportunity-review meeting.`,
  });
  // CEO-triggered committee runs are idempotent per symbol/day
  const res = await runCommittee(target.symbol, "SINGLE", { meetingType: "STOCK_REVIEW", title: `Opportunity review — ${target.symbol}`, triggeredBy: "CEO" });
  if ((res as any).duplicate) {
    return { output: { meetingHeld: false, reason: "duplicate (already reviewed today)" } };
  }
  const rec = await db.recommendation.findUnique({ where: { id: (res as any).recommendationId } });
  const payload = rec ? JSON.parse(rec.payloadJson) : {};
  await postNoticeboard({
    kind: "RECOMMENDATION", source: "CEO", dataLabel: "SIMULATED",
    title: `${(res as any).decision} — ${target.symbol} (committee decision)`,
    body: [
      payload.final_decision_reason ?? "",
      payload.entry_zone ? `Entry zone ₹${payload.entry_zone[0]}–₹${payload.entry_zone[1]} · SL ₹${payload.stop_loss} · T1 ₹${payload.target_1} · R:R ${payload.risk_reward_ratio}` : "",
      payload.position_size ? `Position ${payload.position_size} (max loss ₹${payload.maximum_loss_estimate})` : "",
      `Research basis: ${payload.bull_analysts ?? 0} bullish / ${payload.bear_analysts ?? 0} bearish analysts, committee mode ${payload.committee_mode}.`,
      "AI research output — not investment advice. Paper-trading approval only.",
    ].filter(Boolean).join("\n"),
    payload: { sessionId: (res as any).sessionId, recommendationId: (res as any).recommendationId, decision: (res as any).decision },
  });
  if ((res as any).decision === "BUY" || (res as any).decision === "SELL") {
    await sendTelegram("RECOMMENDATION",
      `${(res as any).decision} — ${target.symbol}\n${payload.entry_zone ? `Entry ₹${payload.entry_zone[0]}–₹${payload.entry_zone[1]} · SL ₹${payload.stop_loss} · T1 ₹${payload.target_1} · R:R ${payload.risk_reward_ratio}` : ""}\nMax loss ₹${payload.maximum_loss_estimate} · Confidence ${payload.confidence_score}\n— CEO, Project Alpha (research only, not advice)`);
  }
  await db.schedulerState.update({
    where: { id: "singleton" },
    data: { committeeRuns: runs + 1 },
  }).catch(() => {});
  return { output: { meetingHeld: true, decision: (res as any).decision } };
}

// ─────────────────────────── EOD REVIEW ───────────────────────────

async function eodGather(ctx: Parameters<import("@/lib/workflow/engine").StepHandler>[0]) {
  const day = istDayKey();
  const dayStart = new Date(day + "T00:00:00+05:30");
  const [sessions, recs, preds, snapshot] = await Promise.all([
    db.committeeSession.findMany({ where: { startedAt: { gte: dayStart } }, include: { messages: true } }),
    db.recommendation.findMany({ where: { createdAt: { gte: dayStart } } }),
    db.agentPrediction.findMany({ where: { resolvedAt: { gte: dayStart } } }),
    db.portfolioSnapshot.findFirst({ where: { dayLabel: day }, orderBy: { ts: "desc" } }),
  ]);
  return {
    output: {
      day,
      meetings: sessions.length,
      decisions: sessions.map((s) => ({ title: s.title, decision: s.decision })),
      recommendations: recs.length,
      predictionsResolved: preds.length,
      hits: preds.filter((p) => p.outcome === "HIT").length,
      paper: snapshot
        ? `Paper portfolio ₹${Math.round(snapshot.totalValue).toLocaleString("en-IN")} (day P&L ₹${Math.round(snapshot.dayPnl).toLocaleString("en-IN")}).`
        : "No paper snapshot recorded.",
    },
  };
}

async function eodPublish(ctx: Parameters<import("@/lib/workflow/engine").StepHandler>[0]) {
  const g = ctx.outputs.GATHER as any;
  const t = await startTask("MASTER_MANAGER", "REVIEW", "End-of-day review");
  const decisions = g.decisions.map((d: any) => `${d.title}: ${d.decision}`).join("; ") || "no meetings held";
  setTyping("MASTER_MANAGER", null, true);
  const llm = await llmJson<{ summary: string }>(
    { budgetLeft: 1, callsUsed: 0 },
    "You are the CEO of an AI research office writing the end-of-day owner report. 80-120 words, honest, no profit promises, note data is SIMULATED.",
    `TODAY: meetings=[${decisions}] recommendations=${g.recommendations} resolved_predictions=${g.predictionsResolved} (hits ${g.hits}) ${g.paper}\nRespond as JSON: {"summary": str}`,
  );
  setTyping("MASTER_MANAGER", null, false);
  const body = llm?.summary ?? `End-of-day: ${decisions}. ${g.predictionsResolved} predictions resolved (${g.hits} hits). ${g.paper} Data is SIMULATED — this is a research log, not live results.`;
  await postNoticeboard({
    kind: "PERFORMANCE", source: "CEO", dataLabel: "SIMULATED",
    title: `End-of-day report — ${g.day}`,
    body,
    payload: { meetings: g.meetings, decisions: g.decisions, predictionsResolved: g.predictionsResolved, hits: g.hits },
  });
  await endTask(t.id, "COMPLETED", { meetings: g.meetings });
  await sendTelegram("EOD", `Project Alpha — End-of-day (${g.day})\n\n${body}\n— CEO (research only, not advice)`);
  return { output: { published: true } };
}

// ─────────────────────────── OFF-HOURS WATCH ───────────────────────────

async function watchCheck(ctx: Parameters<import("@/lib/workflow/engine").StepHandler>[0]) {
  const t = await startTask("MARKET_ANALYST", "NEWS", "Off-hours news & provider watch");
  const providers = await db.dataProviderStatus.findMany();
  const down = providers.filter((p) => p.status === "DOWN" && p.mode !== "DISABLED");
  const nextEvents = await db.economicEvent.findMany({
    where: { eventDate: { gte: new Date(), lte: new Date(Date.now() + 48 * 3600_000) } },
    orderBy: { eventDate: "asc" }, take: 5,
  });
  await endTask(t.id, "COMPLETED", { down: down.map((d) => d.provider), upcoming: nextEvents.length });
  if (down.length) {
    await postNoticeboard({
      kind: "ALERT", source: "SYSTEM", dataLabel: "N/A",
      title: "Market-data connection issue",
      body: `Provider(s) ${down.map((d) => d.provider).join(", ")} reported DOWN. Live-market recommendations are paused until data quality is restored; existing research remains available.`,
    });
  }
  if (nextEvents.length) {
    await postNoticeboard({
      kind: "EVENTS", source: "SCHEDULER", dataLabel: "SIMULATED",
      title: "Upcoming events (next 48h)",
      body: nextEvents.map((e) => `• ${e.eventDate.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST — ${e.title} (${e.impact})`).join("\n"),
    });
  }
  return { output: { down: down.map((d) => d.provider), upcoming: nextEvents.length } };
}

// ─────────────────────────── INVESTMENT OFFICE V4 ───────────────────────────
// MORNING_ASSIGNMENTS: the CEO plans the day — real EmployeeAssignment rows
// created from the owner's watchlist — then asks the owner about capital when
// the figure is missing or stale (at most once per IST day, never nagging).
// DAY_END_REPORTS: employees → departments → one CEO consolidated owner
// report, built ONLY from the day's real recorded activity (reports.ts).

async function assignmentsPlan(ctx: Parameters<import("@/lib/workflow/engine").StepHandler>[0]) {
  const day = istDayKey();
  const t = await startTask("MASTER_MANAGER", "ASSIGNMENTS", "Planning today's employee assignments");
  const { created, total } = await runMorningAssignments(day);
  await endTask(t.id, "COMPLETED", { created, total, day });
  await postNoticeboard({
    kind: "ANNOUNCEMENT", source: "CEO", dataLabel: "N/A",
    title: `Day plan — ${created} new assignment(s), ${total} active`,
    body: `The CEO assigned today's work from the owner's watchlist: ${total} assignment(s). An assignment is marked complete only when a real execution record (committee session, scan, forecast or data-quality run) matches its symbol and day — the office never fabricates activity.`,
  });
  return { output: { day, created, total } };
}

async function capitalCheckinStep(ctx: Parameters<import("@/lib/workflow/engine").StepHandler>[0]) {
  const question = await maybeCapitalCheckin(); // null → already asked today / figure fresh
  if (!question) return { output: { asked: false, reason: "capital figure current or already asked today" } };
  const t = await startTask("MASTER_MANAGER", "CHECKIN", "Owner capital check-in");
  await postNoticeboard({
    kind: "CEO_MESSAGE", source: "CEO", pinned: true, dataLabel: "N/A",
    title: "Capital check-in",
    body: question,
  });
  await sendTelegram("CHECKIN",
    `${question}\n\nReply "capital <amount>" to set a new figure, or "confirmed" to keep the current one.\n— CEO, Project Alpha (research only, not investment advice)`);
  await endTask(t.id, "COMPLETED", { asked: true });
  return { output: { asked: true } };
}

async function dayEndGenerate(ctx: Parameters<import("@/lib/workflow/engine").StepHandler>[0]) {
  const day = String(ctx.input?.day ?? istDayKey());
  const t = await startTask("MASTER_MANAGER", "DAY_END", "Consolidating the day-end reporting chain");
  try {
    const res = await generateDayEndReports(day);
    await endTask(t.id, "COMPLETED", res as unknown as Record<string, unknown>);
    return { output: res as unknown as Record<string, unknown> };
  } catch (e: any) {
    await endTask(t.id, "FAILED", { error: String(e.message ?? e) });
    throw e;
  }
}

// ─────────────────────────── registration ───────────────────────────

let registered = false;
export function ensureSchedulerKindsRegistered(): void {
  if (registered) return;
  registered = true;
  registerWorkflowKind("BRIEFING", [
    { name: "GATHER", handler: briefingGather, maxAttempts: 2 },
    { name: "PUBLISH", handler: briefingPublish, maxAttempts: 2 },
  ]);
  registerWorkflowKind("MONITOR_CYCLE", [
    { name: "SCAN_MOVERS", handler: monitorScan, maxAttempts: 2 },
    { name: "MAYBE_MEETING", handler: monitorMaybeMeeting, maxAttempts: 1 },
  ]);
  registerWorkflowKind("EOD_REVIEW", [
    { name: "GATHER", handler: eodGather, maxAttempts: 1 },
    { name: "PUBLISH", handler: eodPublish, maxAttempts: 2 },
  ]);
  registerWorkflowKind("NEWS_WATCH", [
    { name: "CHECK", handler: watchCheck, maxAttempts: 2 },
  ]);
  registerWorkflowKind("MORNING_ASSIGNMENTS", [
    { name: "ASSIGN", handler: assignmentsPlan, maxAttempts: 2 },
    { name: "CHECKIN", handler: capitalCheckinStep, maxAttempts: 1 },
  ]);
  registerWorkflowKind("DAY_END_REPORTS", [
    { name: "GENERATE", handler: dayEndGenerate, maxAttempts: 2 },
  ]);

  if (process.env.ALPHA_TEST_MODE === "1") {
    registerWorkflowKind("TEST_SLEEP", [
      { name: "SLEEP_1", handler: async ({ input }) => { await sleep(input.ms ?? 2000); return { output: { slept1: true } }; }, maxAttempts: 2 },
      { name: "SLEEP_2", handler: async ({ input }) => { await sleep(input.ms ?? 2000); return { output: { slept2: true } }; }, maxAttempts: 2 },
    ]);
    registerWorkflowKind("TEST_FAIL", [
      { name: "FAIL_1", handler: async () => { throw new Error("deterministic failure for the dead-letter test"); }, maxAttempts: 2 },
    ]);
  }
}

function sleep(ms: number): Promise<void> { return new Promise((r) => setTimeout(r, ms)); }
