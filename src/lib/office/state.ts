/**
 * Office state computation — derives every employee's visual state from REAL
 * backend activity (running tasks, live sessions, recent messages). Nothing is
 * simulated here: idle means idle, discussing means a message was just saved.
 */
import { db } from "@/lib/db";
import { llmStatus } from "@/lib/llm";
import { engineTransportHealth, runEngine } from "@/lib/engine";
import { getTyping } from "@/lib/office/bus";
import { ROSTER, ROSTER_BY_ROLE, TASK_STATE, type OfficeState, type AgentView, type ActivityItem } from "@/lib/office/roster";
import { workflowQueueStats } from "@/lib/workflow/engine";

export type { AgentView, ActivityItem };

const RECENT_MSG_MS = 3 * 60_000; // "speaking" window
const RECENT_DONE_MS = 4 * 60_000; // "just finished" window
const ERROR_WINDOW_MS = 15 * 60_000;

/* Real engine-transport probe, cached for 60s: every state poll used to report
 * a hardcoded engineUp=true; a per-module tracker alone cannot see calls made
 * through other route bundles, so we probe the actual Python transport here
 * (bounded to one lightweight subprocess per minute) and merge both signals. */
let engineProbe: { at: number; up: boolean; detail: { ok: boolean; at: string; command: string; error?: string } } = {
  at: 0, up: false, detail: { ok: false, at: "never-probed", command: "—" },
};
async function engineUpProbe(): Promise<{ up: boolean; detail: { ok: boolean; at: string; command: string; error?: string } }> {
  const tracker = engineTransportHealth();
  if (Date.now() - engineProbe.at < 60_000) {
    return { up: engineProbe.up || tracker.ok, detail: tracker.ok ? tracker : engineProbe.detail };
  }
  let up = false;
  try {
    const h = await runEngine<any>("health", {}, 8_000);
    up = !!h?.engine_version;
  } catch {
    up = false;
  }
  engineProbe = { at: Date.now(), up, detail: engineTransportHealth() };
  return { up: up || tracker.ok, detail: engineTransportHealth() };
}

function iso(d: Date | null | undefined): string | null {
  return d ? d.toISOString() : null;
}

/** IST day key, e.g. 2026-11-11 */
export function istDayKey(d = new Date()): string {
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function istHour(): number {
  return parseInt(
    new Date().toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }),
    10,
  );
}

export type MarketPhase = "PRE_MARKET" | "OPEN" | "POST_MARKET" | "CLOSED" | "WEEKEND";

export function marketPhase(d = new Date()): MarketPhase {
  const day = d.toLocaleDateString("en-US", { timeZone: "Asia/Kolkata", weekday: "short" });
  if (day === "Sat" || day === "Sun") return "WEEKEND";
  const mins =
    parseInt(d.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }), 10) * 60 +
    parseInt(d.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", minute: "2-digit", hour12: false }), 10);
  if (mins >= 480 && mins < 555) return "PRE_MARKET"; // 08:00–09:15
  if (mins >= 555 && mins <= 930) return "OPEN"; // 09:15–15:30
  if (mins > 930 && mins <= 1050) return "POST_MARKET"; // 15:30–17:30
  return "CLOSED";
}

export async function computeOfficeState(): Promise<{
  now: string;
  phase: MarketPhase;
  istTime: string;
  agents: AgentView[];
  activeMeeting: any | null;
  meetings: any[];
  recentActivity: ActivityItem[];
  typing: Array<{ role: string; sessionId: string | null; since: string }>;
  ticker: Array<{ symbol: string; value: number; changePct: number; ts: string; source: string }>;
  counts: { meetingsToday: number; recommendationsToday: number; postsToday: number };
  workflows: { pending: number; running: number; failedToday: number; deadLetters: number; lastCompletedAt: string | null };
  scheduler: any | null;
  health: { engineUp: boolean; engineLastCall: { ok: boolean; at: string; command: string; error?: string }; llm: any; killSwitch: boolean; tradingEnabled: boolean; providers: any[]; telegram: any };
}> {
  const dayStart = new Date(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) + "T00:00:00+05:30");

  const [runningTasks, recentDoneTasks, liveSession, recentMessages, schedulerRow, riskCfg, providers, tg, sessionsToday, recsToday, postsToday, posts, deliveries, tickerRows, wfStats] =
    await Promise.all([
      db.officeTask.findMany({ where: { status: "RUNNING" }, orderBy: { startedAt: "asc" } }),
      db.officeTask.findMany({
        where: { status: { in: ["COMPLETED", "FAILED"] }, completedAt: { gte: new Date(Date.now() - ERROR_WINDOW_MS) } },
        orderBy: { completedAt: "desc" }, take: 40,
      }),
      db.committeeSession.findFirst({ where: { status: "RUNNING" }, orderBy: { startedAt: "desc" } }),
      // full recent conversation history (not just 3 minutes) — scrollable, replayable
      db.committeeMessage.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
      db.schedulerState.findUnique({ where: { id: "singleton" } }),
      db.riskConfig.findUnique({ where: { id: "default" } }),
      db.dataProviderStatus.findMany(),
      db.telegramConfig.findUnique({ where: { id: "singleton" } }),
      db.committeeSession.count({ where: { startedAt: { gte: dayStart } } }),
      db.recommendation.count({ where: { createdAt: { gte: dayStart } } }),
      db.noticeboardPost.count({ where: { createdAt: { gte: dayStart } } }),
      db.noticeboardPost.findMany({ orderBy: { createdAt: "desc" }, take: 12 }),
      db.telegramDelivery.findMany({ orderBy: { createdAt: "desc" }, take: 5 }),
      db.instrument.findMany({ where: { symbol: { in: ["NIFTY50", "BANKNIFTY", "INDIAVIX"] } } }),
      workflowQueueStats(),
    ]);

  // latest message per agent (for speech bubbles)
  const lastMsgByRole = new Map<string, any>();
  for (const m of recentMessages) if (!lastMsgByRole.has(m.agentRole)) lastMsgByRole.set(m.agentRole, m);

  // live meeting participants — in order of first message (agents "enter the room"
  // as the meeting progresses); speaker = most recent author within 4 minutes
  let liveParticipants: string[] = [];
  let speakerRole: string | null = null;
  if (liveSession) {
    const sessionMsgs = await db.committeeMessage.findMany({
      where: { sessionId: liveSession.id }, orderBy: { seq: "asc" },
      select: { agentRole: true, createdAt: true },
    });
    for (const m of sessionMsgs) if (!liveParticipants.includes(m.agentRole)) liveParticipants.push(m.agentRole);
    const last = [...sessionMsgs].reverse().find((m) => Date.now() - m.createdAt.getTime() < 4 * 60_000);
    speakerRole = last?.agentRole ?? null;
  }

  const agents: AgentView[] = ROSTER.map((r) => {
    const running = runningTasks.find((t) => t.agentRole === r.role) ?? null;
    const done = recentDoneTasks.find((t) => t.agentRole === r.role) ?? null;
    const msg = lastMsgByRole.get(r.role) ?? null;
    const inLiveMeeting = liveSession && (liveParticipants.includes(r.role) || (liveParticipants.length === 0 && r.role === "MASTER_MANAGER"));

    let state: OfficeState = "IDLE";
    let task: AgentView["task"] = null;
    if (running) {
      task = { id: running.id, kind: running.kind, title: running.title, status: running.status, startedAt: running.startedAt.toISOString() };
      state = TASK_STATE[running.kind] ?? "ANALYSING";
    }
    if (liveSession && inLiveMeeting) {
      // during a live meeting, participants attend; the current speaker discusses
      const isSpeaking = msg && msg.sessionId === liveSession.id &&
        Date.now() - msg.createdAt.getTime() < RECENT_MSG_MS;
      state = r.role === "MASTER_MANAGER" ? "CHAIRING" : isSpeaking ? "DISCUSSING" : "ATTENDING_MEETING";
    } else if (!running) {
      if (msg && Date.now() - msg.createdAt.getTime() < RECENT_MSG_MS) state = "DISCUSSING";
      else if (done) state = done.status === "FAILED" ? "ERROR" : "COMPLETED";
    }
    const seat = liveSession && inLiveMeeting ? meetingSeatIndex(r.role, liveParticipants) : null;

    return {
      role: r.role, name: r.name, title: r.title, dept: r.dept,
      desk: r.desk, accent: r.accent, state,
      task,
      lastMessage: msg
        ? { content: msg.content, ts: msg.createdAt.toISOString(), sessionId: msg.sessionId, phase: msg.phase }
        : null,
      meetingSeat: seat,
    };
  });

  // ── unified activity feed ──
  const activity: ActivityItem[] = [];
  for (const m of recentMessages.slice(0, 30).reverse()) {
    let evidence: unknown = null;
    try { evidence = JSON.parse(m.evidenceJson || "{}"); } catch { evidence = null; }
    activity.push({
      id: m.id, ts: m.createdAt.toISOString(), kind: "MESSAGE", agentRole: m.agentRole, agentName: m.agentName,
      title: `${m.agentName} · ${m.phase}`, text: m.content, sessionId: m.sessionId, verdict: m.verdict,
      phase: m.phase, roundNo: m.roundNo, evidence,
    });
  }
  for (const t of [...runningTasks, ...recentDoneTasks].slice(0, 20)) {
    activity.push({
      id: t.id, ts: (t.completedAt ?? t.startedAt).toISOString(), kind: "TASK", agentRole: t.agentRole,
      agentName: ROSTER_BY_ROLE[t.agentRole]?.name ?? t.agentRole,
      title: t.title, text: `${t.kind} · ${t.status}`, status: t.status,
    });
  }
  // suppress near-identical reposts (e.g. the overnight watcher re-posting the
  // same event list every 30 min) — keep the newest of each, honest and tidy
  const keptPosts: typeof posts = [];
  for (const p of posts) {
    const dup = keptPosts.find((k) => k.title === p.title && k.body === p.body
      && Math.abs(p.createdAt.getTime() - k.createdAt.getTime()) < 4 * 3600_000);
    if (dup) continue;
    keptPosts.push(p);
  }
  for (const p of keptPosts) {
    activity.push({
      id: p.id, ts: p.createdAt.toISOString(), kind: "POST",
      title: p.title, text: p.body, status: p.kind,
    });
  }
  for (const d of deliveries) {
    activity.push({
      id: d.id, ts: d.createdAt.toISOString(), kind: "TELEGRAM",
      title: `Telegram ${d.kind}`, text: d.status, status: d.status,
    });
  }
  // dedupe by id (a task/message can appear via two sources) then newest-first
  const seen = new Set<string>();
  const deduped = activity.filter((a) => {
    const key = a.id ?? `${a.kind}|${a.ts}|${a.title}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  deduped.sort((a, b) => (a.ts < b.ts ? 1 : -1));

  // ── wall-screen ticker (real latest bars, honestly labelled) ──
  const ticker: Array<{ symbol: string; value: number; changePct: number; ts: string; source: string }> = [];
  for (const idx of tickerRows) {
    const bars = await db.priceBar.findMany({
      where: { instrumentId: idx.id, timeframe: "1d" }, orderBy: { ts: "desc" }, take: 2,
    });
    if (bars.length >= 2 && bars[1].close) {
      ticker.push({
        symbol: idx.symbol, value: Math.round(bars[0].close * 100) / 100,
        changePct: Math.round(((bars[0].close - bars[1].close) / bars[1].close) * 10000) / 100,
        ts: bars[0].ts.toISOString(), source: bars[0].source,
      });
    }
  }

  // latest 10 sessions as meetings (for the conference room)
  const meetings = await db.committeeSession.findMany({
    orderBy: { startedAt: "desc" }, take: 10,
    select: { id: true, title: true, meetingType: true, symbol: true, status: true, decision: true, mode: true, startedAt: true, finishedAt: true, triggeredBy: true },
  });

  return {
    now: new Date().toISOString(),
    phase: marketPhase(),
    istTime: new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour12: false }),
    agents,
    activeMeeting: liveSession
      ? {
          id: liveSession.id, title: liveSession.title ?? defaultTitle(liveSession),
          meetingType: liveSession.meetingType ?? "STOCK_REVIEW", symbol: liveSession.symbol,
          status: liveSession.status, startedAt: liveSession.startedAt.toISOString(),
          triggeredBy: liveSession.triggeredBy, participants: liveParticipants, speakerRole,
        }
      : null,
    meetings,
    recentActivity: deduped.slice(0, 60),
    typing: getTyping(),
    ticker,
    counts: { meetingsToday: sessionsToday, recommendationsToday: recsToday, postsToday },
    workflows: wfStats,
    scheduler: schedulerRow
      ? {
          bootAt: iso(schedulerRow.bootAt), phase: schedulerRow.phase, busy: schedulerRow.busy,
          lastBriefingAt: iso(schedulerRow.lastBriefingAt), lastMonitorAt: iso(schedulerRow.lastMonitorAt),
          lastEodAt: iso(schedulerRow.lastEodAt), committeeRunsToday: schedulerRow.committeeRunsDay === istDayKey() ? schedulerRow.committeeRuns : 0,
          lastError: schedulerRow.lastError,
        }
      : null,
    health: {
      engineUp: (await engineUpProbe()).up, // real transport probe (60s cache) merged with in-bundle tracker
      engineLastCall: engineTransportHealth(),
      llm: llmStatus(),
      killSwitch: !!riskCfg?.killSwitch,
      tradingEnabled: riskCfg?.tradingEnabled ?? false,
      providers: providers.map((p) => ({ provider: p.provider, mode: p.mode, status: p.status })),
      telegram: { enabled: !!tg?.enabled && !!tg?.botToken && !!tg?.chatId, username: tg?.botUsername ?? null },
    },
  };
}

function meetingSeatIndex(role: string, participants: string[]): number | null {
  const ordered = participants.length ? participants : ["MASTER_MANAGER"];
  const idx = ordered.indexOf(role);
  return idx >= 0 ? idx : null;
}

function defaultTitle(s: { symbol: string | null; scope: string }): string {
  return s.symbol ? `Committee review — ${s.symbol}` : "Committee session";
}

/** Agent deep-dive: profile + recent messages + recent tasks + prediction stats. */
export async function agentDetail(role: string) {
  const r = ROSTER_BY_ROLE[role];
  if (!r) return null;
  const [profile, messages, tasks, preds] = await Promise.all([
    db.agentProfile.findUnique({ where: { role } }),
    db.committeeMessage.findMany({ where: { agentRole: role }, orderBy: { createdAt: "desc" }, take: 12 }),
    db.officeTask.findMany({ where: { agentRole: role }, orderBy: { startedAt: "desc" }, take: 10 }),
    db.agentPrediction.findMany({ where: { agentRole: role, resolvedAt: { not: null } }, orderBy: { madeAt: "desc" }, take: 50 }),
  ]);
  const hits = preds.filter((p) => p.outcome === "HIT").length;
  return {
    role: r.role, name: r.name, title: r.title, dept: r.dept, desk: r.desk, accent: r.accent,
    profile: profile ? { description: profile.description, weight: profile.weight } : null,
    messages: messages.map((m) => ({
      sessionId: m.sessionId, phase: m.phase, roundNo: m.roundNo, content: m.content,
      verdict: m.verdict, confidence: m.confidence, ts: m.createdAt.toISOString(),
    })),
    tasks: tasks.map((t) => ({ id: t.id, kind: t.kind, title: t.title, status: t.status, startedAt: t.startedAt.toISOString(), completedAt: iso(t.completedAt) })),
    stats: {
      resolvedPredictions: preds.length,
      hitRate: preds.length ? Math.round((hits / preds.length) * 100) / 100 : null,
    },
  };
}
