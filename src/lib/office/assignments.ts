/**
 * EMPLOYEE ASSIGNMENTS (prompt Phase 6) — every employee has a real assignment
 * with an activity history, and every task links to actual execution records.
 *
 * Honesty rules:
 *  - assignments are created by the morning workflow from the owner's real
 *    watchlist and the office's real capabilities — never decorative;
 *  - an assignment only reaches COMPLETED when a real execution record
 *    exists (committee session, scan run, data-quality report, market-data
 *    cycle) that matches its symbol/day — findings are copied from that
 *    record's actual output, with its data sources;
 *  - assignments with no execution record stay PENDING/ACTIVE and are shown
 *    as such — the office never fabricates activity.
 */
import "server-only";
import { db } from "@/lib/db";
import { ROSTER_BY_ROLE, DEPARTMENTS } from "@/lib/office/roster";
import { istDayKey } from "@/lib/office/state";
import { emit } from "@/lib/office/bus";

export type TaskKind =
  | "STOCK_ANALYSIS" | "INDEX_SCREENING" | "VOLATILITY" | "MOMENTUM"
  | "MEAN_REVERSION" | "EXPOSURE_CHECK" | "DATA_QUALITY" | "NEWS_MONITORING";

const TASK_LABELS: Record<TaskKind, string> = {
  STOCK_ANALYSIS: "Analysing",
  INDEX_SCREENING: "Screening NIFTY 50",
  VOLATILITY: "Calculating volatility",
  MOMENTUM: "Evaluating momentum",
  MEAN_REVERSION: "Testing mean reversion",
  EXPOSURE_CHECK: "Exposure analysis",
  DATA_QUALITY: "Validating market data",
  NEWS_MONITORING: "Monitoring news flow",
};

/** The office's daily assignment plan. Roles are roster keys; symbols come
 *  from the owner's watchlist at runtime — nothing here is a hardcoded
 *  activity string for the UI, only the plan structure. */
const PLAN: Array<{ role: string; taskKind: TaskKind; symbol?: null }> | Array<{ role: string; taskKind: TaskKind }> = [
  // Research employees get watchlist symbols round-robin (STOCK_ANALYSIS)
  { role: "MARKET_ANALYST", taskKind: "STOCK_ANALYSIS" },
  { role: "TECHNICAL_ANALYST", taskKind: "STOCK_ANALYSIS" },
  { role: "FUNDAMENTAL_ANALYST", taskKind: "STOCK_ANALYSIS" },
  { role: "NEWS_ANALYST", taskKind: "NEWS_MONITORING" },
  // Quant desk
  { role: "QUANT_ANALYST", taskKind: "INDEX_SCREENING" },
  { role: "KRONOS_SPECIALIST", taskKind: "VOLATILITY" },
  // Strategy desk
  { role: "MOMENTUM_ANALYST", taskKind: "MOMENTUM" },
  { role: "MEAN_REVERSION_ANALYST", taskKind: "MEAN_REVERSION" },
  // Risk + data quality
  { role: "RISK_MANAGER", taskKind: "EXPOSURE_CHECK" },
  { role: "DATA_VALIDATION_AGENT", taskKind: "DATA_QUALITY" },
];

async function watchlistSymbols(): Promise<string[]> {
  const row = await db.setting.findUnique({ where: { key: "watchlist" } });
  try {
    const arr = JSON.parse(row?.value ?? "[]");
    if (Array.isArray(arr) && arr.length) return arr.map(String).slice(0, 12);
  } catch { /* fall through */ }
  const fallback = await db.instrument.findMany({
    where: { segment: "EQ", isActive: true }, orderBy: { mcapCr: "desc" }, take: 6,
  });
  return fallback.map((i) => i.symbol);
}

/** Create today's assignments. Idempotent: existing (dayKey, role, kind,
 *  symbol) rows are kept, so restarts and re-runs never duplicate. Returns
 *  the number of assignments created. */
export async function runMorningAssignments(day = istDayKey()): Promise<{ created: number; total: number }> {
  const symbols = await watchlistSymbols();
  if (!symbols.length) return { created: 0, total: 0 };

  let created = 0;
  let symbolCursor = 0;
  for (const item of PLAN) {
    const entry = ROSTER_BY_ROLE[item.role];
    if (!entry) continue;
    const perAgent = item.taskKind === "STOCK_ANALYSIS" ? 2 : 1;
    const targets: Array<string | null> = [];
    if (item.taskKind === "STOCK_ANALYSIS") {
      for (let i = 0; i < perAgent; i++) {
        targets.push(symbols[symbolCursor % symbols.length]);
        symbolCursor += 1;
      }
    } else {
      targets.push(null); // market-wide task
    }
    for (const symbol of targets) {
      const existing = await db.employeeAssignment.findUnique({
        where: { dayKey_agentRole_taskKind_symbol: { dayKey: day, agentRole: item.role, taskKind: item.taskKind, symbol: symbol ?? "ALL" } },
      }).catch(() => null);
      if (existing) continue;
      await db.employeeAssignment.create({
        data: {
          dayKey: day,
          agentRole: item.role,
          deptKey: entry.dept,
          taskKind: item.taskKind,
          symbol: symbol ?? (item.taskKind === "STOCK_ANALYSIS" ? null : "ALL"),
          objective: item.taskKind === "STOCK_ANALYSIS"
            ? `Full analysis of ${symbol} for the investment committee: data quality, indicators, fundamentals, risk view.`
            : objectiveFor(item.taskKind),
          status: "PENDING",
          priority: item.taskKind === "STOCK_ANALYSIS" ? "NORMAL" : "NORMAL",
          dueAt: new Date(Date.now() + 8 * 3600_000),
        },
      }).catch(() => { /* unique race — fine */ });
      created += 1;
    }
  }
  const total = await db.employeeAssignment.count({ where: { dayKey: day } });
  if (created > 0) {
    emit({ type: "assignments", action: "created", day, ts: new Date().toISOString() });
  }
  return { created, total };
}

function objectiveFor(kind: TaskKind): string {
  switch (kind) {
    case "INDEX_SCREENING": return "Screen the NIFTY 50 universe with the scanner and flag high-quality candidates for the committee.";
    case "VOLATILITY": return "Compute realised volatility and forecast bands for the watchlist; flag regime shifts.";
    case "MOMENTUM": return "Evaluate momentum and breakout setups across the watchlist with the strategy engine.";
    case "MEAN_REVERSION": return "Test mean-reversion signals on the watchlist; report exhaustion candidates.";
    case "EXPOSURE_CHECK": return "Review open paper positions, sector exposure and drawdown versus the owner's limits.";
    case "DATA_QUALITY": return "Validate today's ingested market data (freshness, conflicts, quarantine) and report quality.";
    case "NEWS_MONITORING": return "Monitor news flow and economic events for the watchlist; flag material headlines.";
    default: return "Research task.";
  }
}

/** Mark an assignment ACTIVE (work started — a real execution record exists). */
export async function activateAssignment(id: string, sessionRef?: string): Promise<void> {
  await db.employeeAssignment.update({
    where: { id }, data: { status: "ACTIVE", startedAt: new Date(), lastActivityAt: new Date(), sessionRef: sessionRef ?? undefined },
  }).catch(() => { /* assignment may have been superseded */ });
}

/** Record real findings against an assignment. `findings` are copied from the
 *  execution record's actual output; `sources` are the data sources used. */
export async function completeAssignment(
  id: string,
  findings: Array<{ text: string; label?: string }>,
  sources: string[],
  refs: { sessionRef?: string; outputRef?: string },
): Promise<void> {
  await db.employeeAssignment.update({
    where: { id },
    data: {
      status: "COMPLETED",
      completedAt: new Date(),
      lastActivityAt: new Date(),
      findingsJson: JSON.stringify(findings.slice(0, 12)),
      sourcesJson: JSON.stringify([...new Set(sources)].slice(0, 8)),
      sessionRef: refs.sessionRef ?? undefined,
      outputRef: refs.outputRef ?? undefined,
    },
  }).catch(() => { /* gone — fine */ });
}

/** Link today's real execution records to matching assignments. Called after
 *  committee sessions and scans: finds PENDING/ACTIVE assignments for the
 *  symbol and completes them with the session's actual output. */
export async function syncAssignmentExecution(input: {
  symbol?: string | null;
  sessionRef?: string;
  findings: Array<{ text: string; label?: string }>;
  sources: string[];
  outputRef?: string;
}): Promise<number> {
  const day = istDayKey();
  const q: any = { dayKey: day, status: { in: ["PENDING", "ACTIVE"] } };
  if (input.symbol) q.symbol = input.symbol;
  const matches = await db.employeeAssignment.findMany({ where: q, take: 8 });
  let n = 0;
  for (const a of matches) {
    await completeAssignment(a.id, input.findings, input.sources, {
      sessionRef: input.sessionRef, outputRef: input.outputRef,
    });
    n += 1;
  }
  return n;
}

export interface AssignmentView {
  id: string;
  agentRole: string;
  agentName: string;
  deptKey: string;
  deptLabel: string;
  taskKind: string;
  taskLabel: string;
  symbol: string | null;
  objective: string;
  status: string;
  priority: string;
  startedAt: string | null;
  lastActivityAt: string | null;
  completedAt: string | null;
  findings: Array<{ text: string; label?: string }>;
  sources: string[];
  sessionRef: string | null;
  quote: { ltp: number; source: string; freshness: string; ts: string | null } | null;
}

/** The live stock-intelligence board: every assignment for a day joined with
 *  the freshest validated quote for its symbol. */
export async function assignmentBoard(day = istDayKey()): Promise<AssignmentView[]> {
  const rows = await db.employeeAssignment.findMany({ where: { dayKey: day }, orderBy: [{ deptKey: "asc" }, { agentRole: "asc" }] });
  const symbols = [...new Set(rows.map((r) => r.symbol).filter((s): s is string => !!s && s !== "ALL"))];
  const quotes = new Map<string, any>();
  if (symbols.length) {
    const q = await db.marketQuote.findMany({
      where: { symbol: { in: symbols }, validationStatus: "VALID" },
      orderBy: { updatedAt: "desc" },
    });
    for (const row of q) if (!quotes.has(row.symbol)) quotes.set(row.symbol, row);
  }
  return rows.map((r) => {
    const entry = ROSTER_BY_ROLE[r.agentRole];
    const quote = r.symbol && r.symbol !== "ALL" ? quotes.get(r.symbol) : null;
    let findings: Array<{ text: string; label?: string }> = [];
    try { findings = JSON.parse(r.findingsJson); } catch { /* empty */ }
    let sources: string[] = [];
    try { sources = JSON.parse(r.sourcesJson); } catch { /* empty */ }
    return {
      id: r.id,
      agentRole: r.agentRole,
      agentName: entry?.name ?? r.agentRole,
      deptKey: r.deptKey,
      deptLabel: (DEPARTMENTS as any)[r.deptKey]?.label ?? r.deptKey,
      taskKind: r.taskKind,
      taskLabel: TASK_LABELS[r.taskKind as TaskKind] ?? r.taskKind,
      symbol: r.symbol && r.symbol !== "ALL" ? r.symbol : null,
      objective: r.objective,
      status: r.status,
      priority: r.priority,
      startedAt: r.startedAt?.toISOString() ?? null,
      lastActivityAt: r.lastActivityAt?.toISOString() ?? null,
      completedAt: r.completedAt?.toISOString() ?? null,
      findings,
      sources,
      sessionRef: r.sessionRef,
      quote: quote ? {
        ltp: quote.ltp, source: quote.sourceId, freshness: quote.freshness,
        ts: quote.exchangeTs?.toISOString() ?? quote.updatedAt.toISOString(),
      } : null,
    };
  });
}

export async function assignmentsForAgent(role: string, limit = 14) {
  const rows = await db.employeeAssignment.findMany({
    where: { agentRole: role }, orderBy: { dayKey: "desc" }, take: limit,
  });
  return rows.map((r) => ({
    dayKey: r.dayKey, taskKind: r.taskKind, symbol: r.symbol, status: r.status,
    objective: r.objective, completedAt: r.completedAt?.toISOString() ?? null,
    findings: safeArr(r.findingsJson), sources: safeArr(r.sourcesJson),
  }));
}

function safeArr(s: string): any[] {
  try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; }
}

/* ─────────────────── market-wide assignment execution sync ───────────────────
 * Market-wide tasks (symbol "ALL") complete only from real execution records
 * recorded the same IST day: scan runs, Kronos forecasts, news items,
 * data-quality reports, portfolio snapshots. STOCK_ANALYSIS assignments are
 * completed by committee sessions via syncAssignmentExecution instead.
 * Called before the day-end reporting chain (and after late cycles, e.g. the
 * market-data EOD sync) — never invents a completion. */

type Evidence = {
  findings: Array<{ text: string; label?: string }>;
  sources: string[];
  outputRef?: string;
};

async function evidenceFor(kind: TaskKind, from: Date, to: Date): Promise<Evidence | null> {
  switch (kind) {
    case "INDEX_SCREENING":
    case "MOMENTUM":
    case "MEAN_REVERSION": {
      const runs = await db.scanRun.findMany({
        where: { ts: { gte: from, lte: to }, status: "COMPLETE" },
        orderBy: { ts: "desc" }, take: 3,
      });
      if (!runs.length) return null;
      const top = runs.flatMap((r) => safeArr(r.resultsJson))
        .filter((c) => c && c.symbol).slice(0, 5);
      const findings: Array<{ text: string; label?: string }> = [{
        text: `${runs.length} scan run(s) executed over the universe; top candidates: ${top.map((t) => `${t.symbol} (score ${typeof t.score === "number" ? t.score.toFixed(2) : t.score})`).join(", ") || "no qualifying candidates"}.`,
        label: "SCAN",
      }];
      for (const t of top.slice(0, 3)) {
        if (t.note) findings.push({ text: `${t.symbol}: ${t.note}`, label: "NOTE" });
      }
      return { findings, sources: ["SCAN_ENGINE"], outputRef: runs[0].id };
    }
    case "VOLATILITY": {
      const rows = await db.kronosForecastRow.findMany({
        where: { createdAt: { gte: from, lte: to } },
        orderBy: { createdAt: "desc" }, take: 3,
      });
      if (!rows.length) return null;
      const findings = rows.map((r) => {
        let f: any = {};
        try { f = JSON.parse(r.forecastJson); } catch { /* keep {} */ }
        return {
          text: `${r.symbol} ${r.horizon}-session forecast (${r.backend}): expected move ${f.expected_move_pct ?? "?"}%, uncertainty band ${f.band_width_pct ?? "?"}%.`,
          label: "FORECAST",
        };
      });
      return { findings, sources: ["KRONOS_ENGINE"], outputRef: rows[0].id };
    }
    case "NEWS_MONITORING": {
      const items = await db.newsItem.findMany({
        where: { publishedAt: { gte: from, lte: to } },
        orderBy: { publishedAt: "desc" }, take: 6,
      });
      if (!items.length) return null;
      const avgSent = items.reduce((s, i) => s + i.sentiment, 0) / items.length;
      const findings: Array<{ text: string; label?: string }> = [{
        text: `${items.length} news item(s) monitored; average sentiment ${avgSent.toFixed(2)} (−1..1).`,
        label: "SUMMARY",
      }];
      for (const i of items.slice(0, 4)) {
        findings.push({ text: `${i.sourceType}/${i.source}: ${i.headline} (sentiment ${i.sentiment.toFixed(2)})`, label: "HEADLINE" });
      }
      return { findings, sources: [...new Set(items.map((i) => i.source))].slice(0, 6) };
    }
    case "DATA_QUALITY": {
      const reports = await db.marketDataQualityReport.findMany({
        where: { runTs: { gte: from, lte: to } },
        orderBy: { runTs: "desc" }, take: 2,
      });
      if (!reports.length) return null;
      return {
        findings: reports.map((r) => ({
          text: `Market-data quality report (${r.windowHours}h window): ${r.passed}/${r.checked} checks passed, ${r.quarantined} quarantined, ${r.conflicts} conflicts, ${r.staleRecords} stale — success rate ${Math.round(r.successRate * 100)}%.`,
          label: "QUALITY",
        })),
        sources: ["MARKET_DATA_VALIDATION"],
      };
    }
    case "EXPOSURE_CHECK": {
      const snaps = await db.portfolioSnapshot.findMany({
        where: { ts: { gte: from, lte: to } },
        orderBy: { ts: "desc" }, take: 2,
      });
      if (!snaps.length) return null;
      const s = snaps[0];
      let exp: any = {};
      try { exp = JSON.parse(s.exposureJson); } catch { /* keep {} */ }
      const sectors = Object.entries(exp.by_sector ?? {})
        .map(([k, v]) => `${k} ₹${Math.round(Number(v)).toLocaleString("en-IN")}`).join(", ");
      return {
        findings: [
          {
            text: `Paper portfolio ₹${Math.round(s.totalValue).toLocaleString("en-IN")} (day P&L ₹${Math.round(s.dayPnl).toLocaleString("en-IN")}, unrealised ₹${Math.round(s.unrealizedPnl).toLocaleString("en-IN")}, realised to date ₹${Math.round(s.realizedToDate).toLocaleString("en-IN")}). SIMULATED — separate from the owner's real capital.`,
            label: "PORTFOLIO",
          },
          { text: `Sector exposure: ${sectors || "none"}${exp.price_unavailable ? `; price unavailable for ${exp.price_unavailable} position(s)` : ""}.`, label: "EXPOSURE" },
        ],
        sources: ["PAPER_TRADING_SNAPSHOT"],
      };
    }
    default:
      return null; // STOCK_ANALYSIS completes via committee sessions only
  }
}

/** Complete today's market-wide PENDING/ACTIVE assignments from real
 *  execution records. Returns the number of assignments completed. */
export async function syncMarketWideExecutions(day = istDayKey()): Promise<number> {
  const from = new Date(`${day}T00:00:00+05:30`);
  const to = new Date(`${day}T23:59:59+05:30`);
  const pending = await db.employeeAssignment.findMany({
    where: { dayKey: day, status: { in: ["PENDING", "ACTIVE"] }, symbol: "ALL" },
  });
  let n = 0;
  for (const a of pending) {
    const ev = await evidenceFor(a.taskKind as TaskKind, from, to).catch(() => null);
    if (!ev) continue; // no real execution record — stays honestly pending
    await completeAssignment(a.id, ev.findings, ev.sources, { outputRef: ev.outputRef });
    n += 1;
  }
  return n;
}
