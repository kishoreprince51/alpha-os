/**
 * DAY-END REPORTING (prompt Phase 8) — every working day each department
 * submits a consolidated report built from the ACTUAL work recorded for its
 * employees; the CEO consolidates everything into one owner-facing report.
 *
 * Honesty rules:
 *  - an employee report exists ONLY when the employee has real recorded
 *    activity that day (tasks, assignments, meeting statements, messages);
 *    employees without activity are listed as "No recorded activity";
 *  - a department report exists ONLY when at least one of its employees has
 *    a report; departments with none appear as "Not submitted" — never
 *    fabricated;
 *  - the CEO consolidated report aggregates what exists, lists missing
 *    departments explicitly, and is labelled LLM or DETERMINISTIC depending
 *    on how its narrative was produced;
 *  - reports are indexed into the CEO knowledge base for future retrieval.
 */
import "server-only";
import { db } from "@/lib/db";
import { llmJson } from "@/lib/llm";
import { ROSTER, ROSTER_BY_ROLE, DEPT_SEQ, DEPARTMENTS } from "@/lib/office/roster";
import { istDayKey } from "@/lib/office/state";
import { indexDocument } from "@/lib/office/knowledge";
import { syncMarketWideExecutions } from "@/lib/office/assignments";
import { audit } from "@/lib/audit";
import { emit } from "@/lib/office/bus";
import { sendTelegramJson } from "@/lib/telegram";

const istStart = (day: string) => new Date(`${day}T00:00:00+05:30`);
const istEnd = (day: string) => new Date(`${day}T23:59:59+05:30`);

interface EmployeeWork {
  role: string;
  name: string;
  dept: string;
  tasks: Array<{ kind: string; status: string; summary: string; at: string }>;
  assignments: Array<{ taskKind: string; symbol: string | null; status: string; findings: any[]; sources: string[] }>;
  statements: Array<{ session: string; phase: string; content: string }>;
  messagesSent: number;
  active: boolean;
}

async function collectEmployeeWork(day: string): Promise<Map<string, EmployeeWork>> {
  const from = istStart(day);
  const to = istEnd(day);
  const [tasks, assignments, statements, messages] = await Promise.all([
    db.officeTask.findMany({ where: { startedAt: { gte: from, lte: to } } }),
    db.employeeAssignment.findMany({ where: { dayKey: day } }),
    db.committeeMessage.findMany({
      where: { createdAt: { gte: from, lte: to } },
      include: { session: { select: { title: true, symbol: true } } },
    }),
    db.managerMessage.findMany({ where: { createdAt: { gte: from, lte: to } } }),
  ]);

  const work = new Map<string, EmployeeWork>();
  const ensure = (role: string): EmployeeWork => {
    const entry = ROSTER_BY_ROLE[role];
    let w = work.get(role);
    if (!w) {
      w = {
        role, name: entry?.name ?? role, dept: entry?.dept ?? "EXEC",
        tasks: [], assignments: [], statements: [], messagesSent: 0, active: false,
      };
      work.set(role, w);
    }
    return w;
  };

  for (const t of tasks) ensure(t.agentRole).tasks.push({
    kind: t.kind, status: t.status, summary: t.title ?? "", at: t.startedAt.toISOString(),
  });
  for (const a of assignments) ensure(a.agentRole).assignments.push({
    taskKind: a.taskKind, symbol: a.symbol, status: a.status,
    findings: safeArr(a.findingsJson), sources: safeArr(a.sourcesJson),
  });
  for (const m of statements) ensure(m.agentRole).statements.push({
    session: m.session?.title ?? m.session?.symbol ?? "meeting",
    phase: m.phase, content: m.content.slice(0, 400),
  });
  for (const m of messages) {
    if (m.fromRole) {
      const w = work.get(m.fromRole);
      if (w) w.messagesSent += 1;
    }
  }
  for (const w of work.values()) {
    w.active = w.tasks.length > 0 || w.assignments.length > 0 || w.statements.length > 0 || w.messagesSent > 0;
  }
  return work;
}

function safeArr(s: string): any[] {
  try { const v = JSON.parse(s ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
}

/** Build the markdown body for one employee's report from real records. */
function employeeReportBody(w: EmployeeWork, day: string): string {
  const lines: string[] = [];
  lines.push(`**Employee:** ${w.name} (${w.role})`);
  lines.push(`**Department:** ${(DEPARTMENTS as any)[w.dept]?.label ?? w.dept}`);
  lines.push(`**Reporting date:** ${day}`);
  lines.push("");
  const assigned = w.assignments.map((a) => `${a.taskKind}${a.symbol && a.symbol !== "ALL" ? ` on ${a.symbol}` : ""}`);
  lines.push(`**Assigned tasks:** ${assigned.length ? assigned.join("; ") : "none recorded"}`);
  const completed = w.assignments.filter((a) => a.status === "COMPLETED");
  const pending = w.assignments.filter((a) => a.status === "PENDING" || a.status === "ACTIVE");
  const failed = w.assignments.filter((a) => a.status === "FAILED");
  lines.push(`**Completed tasks:** ${completed.length ? completed.map((a) => `${a.taskKind}${a.symbol && a.symbol !== "ALL" ? ` (${a.symbol})` : ""}`).join("; ") : "none"}`);
  lines.push(`**Incomplete tasks:** ${pending.length ? pending.map((a) => `${a.taskKind}${a.symbol && a.symbol !== "ALL" ? ` (${a.symbol})` : ""}`).join("; ") : "none"}`);
  lines.push(`**Failed tasks:** ${failed.length ? failed.map((a) => a.taskKind).join("; ") : "none"}`);

  const symbols = [...new Set(w.assignments.filter((a) => a.symbol && a.symbol !== "ALL").map((a) => a.symbol as string))];
  lines.push(`**Stocks analysed:** ${symbols.length ? symbols.join(", ") : (w.statements.length ? "market-level (committee)" : "none")}`);

  const findings: string[] = [];
  for (const a of w.assignments) for (const f of a.findings) {
    if (f?.text) findings.push(f.text);
  }
  for (const s of w.statements.slice(0, 4)) findings.push(`${s.phase}: ${s.content}`);
  lines.push("");
  lines.push("**Research findings:**");
  if (findings.length) findings.slice(0, 8).forEach((f, i) => lines.push(`${i + 1}. ${f}`));
  else lines.push("- No specific findings recorded.");

  const sources = [...new Set(w.assignments.flatMap((a) => a.sources.map(String)))];
  lines.push("");
  lines.push(`**Market-data sources used:** ${sources.length ? sources.join(", ") : "none recorded"}`);

  const discoveries = findings.filter((f) => /signal|breakout|violation|divergence|anomal|risk|conflict|stale/i.test(f)).slice(0, 3);
  lines.push("");
  lines.push(`**Important discoveries:** ${discoveries.length ? discoveries.map((d) => d.slice(0, 160)).join(" | ") : "none"}`);

  const recommendations = w.statements.filter((s) => /DECISION/.test(s.phase)).map((s) => s.content).slice(0, 2);
  lines.push(`**Recommendations:** ${recommendations.length ? recommendations.join(" | ") : "none recorded"}`);

  const problems = w.tasks.filter((t) => t.status === "FAILED").map((t) => `${t.kind}: ${t.summary}`.slice(0, 160));
  lines.push(`**Problems encountered:** ${problems.length ? problems.join(" | ") : "none"}`);

  lines.push("");
  lines.push(`**Next-day priorities:** ${pending.length ? `complete ${pending.map((a) => a.taskKind).join(", ")}; follow up on open findings` : "await the morning assignment plan from the CEO"}`);
  lines.push("");
  lines.push(`**Task log:** ${w.tasks.length ? w.tasks.map((t) => `${t.kind} (${t.status}, ${fmtTime(t.at)})`).join("; ") : "no task rows"}`);
  lines.push(`**Meeting statements:** ${w.statements.length} recorded. **Messages sent:** ${w.messagesSent}.`);
  return lines.join("\n");
}

function deptReportBody(deptKey: string, label: string, managerRole: string, employees: EmployeeWork[], day: string): string {
  const manager = ROSTER_BY_ROLE[managerRole];
  const lines: string[] = [];
  const deptRoster = ROSTER.filter((r) => r.dept === deptKey && r.role !== managerRole);
  const total = deptRoster.length + employees.filter((e) => e.role !== managerRole && !deptRoster.some((r) => r.role === e.role)).length;
  const active = employees.filter((e) => e.active && e.role !== managerRole).length;
  const completed = employees.reduce((s, e) => s + e.assignments.filter((a) => a.status === "COMPLETED").length, 0);
  const pending = employees.reduce((s, e) => s + e.assignments.filter((a) => a.status === "PENDING" || a.status === "ACTIVE").length, 0);
  const failed = employees.reduce((s, e) => s + e.assignments.filter((a) => a.status === "FAILED").length, 0);
  const findings = employees.flatMap((e) => e.assignments.flatMap((a) => a.findings.map((f: any) => f?.text).filter(Boolean)));
  const risks = findings.filter((f) => /risk|drawdown|exposure|violation|stale|conflict/i.test(f)).slice(0, 5);

  lines.push(`**Department:** ${label}`);
  lines.push(`**Reporting date:** ${day}`);
  lines.push(`**Manager:** ${manager?.name ?? managerRole} (${managerRole})`);
  lines.push(`**Total employees:** ${total}`);
  lines.push(`**Active employees:** ${active}`);
  lines.push(`**Completed assignments:** ${completed}`);
  lines.push(`**Pending assignments:** ${pending}`);
  lines.push(`**Failed assignments:** ${failed}`);
  lines.push("");
  lines.push("**Employee reports:**");
  for (const e of employees.filter((x) => x.role !== managerRole)) {
    lines.push(`- ${e.name}: ${e.assignments.filter((a) => a.status === "COMPLETED").length}/${e.assignments.length} assignments completed, ${e.statements.length} meeting statements, ${e.tasks.length} task rows.`);
  }
  const noActivity = deptRoster.filter((r) => !employees.some((e) => e.role === r.role));
  if (noActivity.length) lines.push(`- No recorded activity today: ${noActivity.map((r) => r.name).join(", ")}.`);
  lines.push("");
  lines.push(`**Key findings:** ${findings.length ? findings.slice(0, 6).map((f) => f.slice(0, 180)).join(" | ") : "none recorded"}`);
  lines.push(`**Risks identified:** ${risks.length ? risks.join(" | ") : "none identified"}`);
  lines.push(`**Dependencies:** ${pending ? "pending items carried to tomorrow's plan" : "none"}`);
  lines.push(`**Next-day plan:** resume the morning assignment plan; ${pending ? `prioritise ${pending} pending item(s)` : "fresh assignments from the CEO"}.`);
  return lines.join("\n");
}

export interface DayEndResult {
  day: string;
  employeeReports: number;
  departmentReports: number;
  ceoReport: boolean;
  missingDepartments: string[];
  generatedVia: "LLM" | "DETERMINISTIC";
}

/** Generate the full day-end reporting chain for one IST day. Idempotent —
 *  re-running replaces the reports for that day (upsert on the unique key). */
export async function generateDayEndReports(day = istDayKey()): Promise<DayEndResult> {
  // First, complete any market-wide assignments whose real execution record
  // exists (scans, forecasts, news, quality reports, snapshots) so the reports
  // reflect everything that actually ran today. Never fabricates a completion.
  await syncMarketWideExecutions(day).catch(() => 0);
  const work = await collectEmployeeWork(day);

  // 1 ── Employee reports (only for employees with real activity)
  let employeeReports = 0;
  for (const w of work.values()) {
    if (!w.active) continue;
    const body = employeeReportBody(w, day);
    const summary = {
      assignmentsTotal: w.assignments.length,
      assignmentsCompleted: w.assignments.filter((a) => a.status === "COMPLETED").length,
      statements: w.statements.length,
      tasks: w.tasks.length,
      symbols: w.assignments.filter((a) => a.symbol && a.symbol !== "ALL").map((a) => a.symbol),
    };
    const sources = [...new Set(w.assignments.flatMap((a) => a.sources.map(String)))];
    await upsertReport({
      kind: "EMPLOYEE", dayKey: day, deptKey: w.dept, agentRole: w.role,
      title: `${w.name} — daily report (${day})`, body,
      summaryJson: JSON.stringify(summary), dataSourcesJson: JSON.stringify(sources),
      generatedVia: "DETERMINISTIC",
    });
    employeeReports += 1;
  }

  // 2 ── Department reports (only when at least one employee reported)
  let departmentReports = 0;
  const reportingDepts = new Set([...work.values()].filter((w) => w.active).map((w) => w.dept));
  for (const dept of DEPT_SEQ) {
    const employees = [...work.values()].filter((w) => w.dept === dept.key && w.active);
    if (!employees.length) continue;
    const label = (DEPARTMENTS as any)[dept.key]?.label ?? dept.key;
    const body = deptReportBody(dept.key, label, dept.manager, employees, day);
    const completed = employees.reduce((s, e) => s + e.assignments.filter((a) => a.status === "COMPLETED").length, 0);
    const pending = employees.reduce((s, e) => s + e.assignments.filter((a) => a.status === "PENDING" || a.status === "ACTIVE").length, 0);
    await upsertReport({
      kind: "DEPARTMENT", dayKey: day, deptKey: dept.key, agentRole: null,
      title: `${label} — department report (${day})`, body,
      summaryJson: JSON.stringify({ employees: employees.length, completed, pending }),
      dataSourcesJson: JSON.stringify([...new Set(employees.flatMap((e) => e.assignments.flatMap((a) => a.sources.map(String))))]),
      generatedVia: "DETERMINISTIC",
    });
    departmentReports += 1;
  }
  const missingDepartments = DEPT_SEQ
    .map((d) => (DEPARTMENTS as any)[d.key]?.label ?? d.key)
    .filter((label) => !reportingDepts.has(DEPT_SEQ.find((d) => (DEPARTMENTS as any)[d.key]?.label === label)!.key));

  // 3 ── CEO consolidated report (aggregation + one LLM narrative call)
  const [sessions, recs, quotes, mdHealth] = await Promise.all([
    db.committeeSession.findMany({ where: { startedAt: { gte: istStart(day), lte: istEnd(day) } }, orderBy: { startedAt: "desc" } }),
    db.recommendation.findMany({ where: { createdAt: { gte: istStart(day), lte: istEnd(day) } }, include: { instrument: true } }),
    db.marketQuote.count({ where: { validationStatus: "VALID", updatedAt: { gte: istStart(day) } } }),
    import("@/lib/market-data/engine").then((m) => m.departmentHealth()).catch(() => null),
  ]);

  const aggregate = {
    day,
    office_summary: {
      meetings_today: sessions.length,
      meeting_titles: sessions.map((s) => `${s.title ?? s.symbol ?? "session"} → ${s.decision ?? s.status}`),
      recommendations_today: recs.map((r) => `${r.recommendation} ${r.instrument.symbol} (${r.status})`),
      validated_quotes_today: quotes,
      departments_reporting: [...reportingDepts],
      departments_not_submitted: missingDepartments,
      market_data: mdHealth ? { mode: mdHealth.mode, operational: mdHealth.providersOperational } : null,
    },
    department_summaries: DEPT_SEQ
      .filter((d) => reportingDepts.has(d.key))
      .map((d) => {
        const emps = [...work.values()].filter((w) => w.dept === d.key && w.active);
        return {
          department: (DEPARTMENTS as any)[d.key]?.label ?? d.key,
          employees: emps.map((e) => ({
            name: e.name,
            completed: e.assignments.filter((a) => a.status === "COMPLETED").length,
            pending: e.assignments.filter((a) => a.status === "PENDING" || a.status === "ACTIVE").length,
            findings: e.assignments.flatMap((a) => a.findings.map((f: any) => f?.text).filter(Boolean)).slice(0, 3),
          })),
        };
      }),
  };

  const llm = await llmJson<{ narrative: string }>(
    { budgetLeft: 1, callsUsed: 0 },
    [
      "You are the CEO of Project Alpha, an AI investment research office. Write the owner-facing consolidated day-end narrative.",
      "Use ONLY the aggregated records provided. Do not invent work, prices or decisions. Explicitly mention departments that did not submit reports.",
      "Tone: professional, concise (under 220 words). Cover: overall office performance, department performance highlights, important stock research, significant market developments, risks, decisions awaiting the owner, tomorrow's priorities.",
    ].join(" "),
    `DAY-END RECORDS:\n${JSON.stringify(aggregate).slice(0, 11000)}\n\nRespond as JSON: {"narrative": str}`,
  );

  const narrative = llm?.narrative ?? deterministicCeoNarrative(aggregate);
  const body = [
    `# CEO Consolidated Day-End Report — ${day}`,
    "",
    narrative,
    "",
    "## Department submission status",
    ...DEPT_SEQ.map((d) => {
      const label = (DEPARTMENTS as any)[d.key]?.label ?? d.key;
      const ok = reportingDepts.has(d.key);
      return `- ${label}: ${ok ? "submitted" : "Not submitted"}`;
    }),
    "",
    "## Meetings today",
    aggregate.office_summary.meeting_titles.length
      ? aggregate.office_summary.meeting_titles.map((t) => `- ${t}`).join("\n")
      : "- No meetings recorded.",
    "",
    "## Recommendations today",
    aggregate.office_summary.recommendations_today.length
      ? aggregate.office_summary.recommendations_today.map((t) => `- ${t}`).join("\n")
      : "- No new recommendations.",
    "",
    `## Market data\nValidated quotes ingested today: ${quotes}. Department mode: ${mdHealth?.mode ?? "unknown"}. Operational providers: ${mdHealth?.providersOperational ?? 0}.`,
  ].join("\n");

  await upsertReport({
    kind: "CEO_DAY_END", dayKey: day, deptKey: null, agentRole: null,
    title: `CEO consolidated day-end report (${day})`, body,
    summaryJson: JSON.stringify({
      meetings: sessions.length, recommendations: recs.length, quotes,
      departmentsReporting: [...reportingDepts], missingDepartments,
    }),
    dataSourcesJson: JSON.stringify(["OfficeTask", "EmployeeAssignment", "CommitteeSession", "Recommendation", "MarketQuote"]),
    generatedVia: llm ? "LLM" : "DETERMINISTIC",
  });

  // Index all reports into the CEO knowledge base for future retrieval.
  const all = await db.reportRecord.findMany({ where: { dayKey: day } });
  for (const r of all) {
    await indexDocument({
      refType: "REPORT", refId: r.id,
      text: `${r.title}\n${r.body}`.slice(0, 8000),
      dayKey: day, deptKey: r.deptKey, visibility: "OFFICE",
    });
  }

  await audit("CEO", "DAY_END_REPORTS", "ReportRecord", day,
    `Day-end reports generated: ${employeeReports} employee, ${departmentReports} department, CEO consolidated (${llm ? "LLM" : "DETERMINISTIC"}). Missing: ${missingDepartments.join(", ") || "none"}.`,
    { employeeReports, departmentReports, missingDepartments });

  emit({ type: "reports", action: "day_end_generated", day, ts: new Date().toISOString() });

  await sendTelegramJson("DAY_END",
    `📋 Day-end report (${day}): ${departmentReports} departments reported, ${employeeReports} employee reports. ${missingDepartments.length ? `Not submitted: ${missingDepartments.join(", ")}.` : "All departments reported."} Open the Reports page for the consolidated CEO report.`)
    .catch(() => { /* delivery logged either way */ });

  return {
    day, employeeReports, departmentReports, ceoReport: true,
    missingDepartments, generatedVia: llm ? "LLM" : "DETERMINISTIC",
  };
}

function deterministicCeoNarrative(a: any): string {
  const parts: string[] = [];
  parts.push(`Today the office recorded ${a.office_summary.meetings_today} meeting(s), ${a.office_summary.recommendations_today.length} new recommendation(s) and ${a.office_summary.validated_quotes_today} validated market-data quotes.`);
  const reporting = a.department_summaries.map((d: any) => d.department).join(", ");
  parts.push(reporting ? `Departments reporting: ${reporting}.` : "No departments submitted reports today.");
  if (a.office_summary.departments_not_submitted?.length) {
    parts.push(`Not submitted: ${a.office_summary.departments_not_submitted.join(", ")}.`);
  }
  parts.push("Tomorrow's priorities: morning assignments, watchlist research and risk checks per the standing workflow.");
  return parts.join(" ");
}

async function upsertReport(r: {
  kind: string; dayKey: string; deptKey: string | null; agentRole: string | null;
  title: string; body: string; summaryJson: string; dataSourcesJson: string; generatedVia: string;
}) {
  // SQLite treats NULLs as distinct in unique indexes — store empty strings for
  // the nullable key parts so the (kind, dayKey, deptKey, agentRole) unique
  // constraint actually deduplicates CEO_DAY_END (null/null) and DEPARTMENT
  // (dept/null) rows across re-runs.
  const deptKey = r.deptKey ?? "";
  const agentRole = r.agentRole ?? "";
  const where = {
    kind_dayKey_deptKey_agentRole: { kind: r.kind, dayKey: r.dayKey, deptKey, agentRole },
  };
  const data = { title: r.title, body: r.body, summaryJson: r.summaryJson, dataSourcesJson: r.dataSourcesJson, generatedVia: r.generatedVia, submittedAt: new Date() };
  const exists = await db.reportRecord.findUnique({ where }).catch(() => null);
  if (exists) {
    return db.reportRecord.update({ where: { id: exists.id }, data });
  }
  return db.reportRecord.create({
    data: {
      kind: r.kind, dayKey: r.dayKey, deptKey, agentRole,
      title: r.title, body: r.body, summaryJson: r.summaryJson,
      dataSourcesJson: r.dataSourcesJson, generatedVia: r.generatedVia,
    },
  }).catch(async (e) => {
    // Unique-key race (concurrent workflow resume): fetch and update instead.
    if (String(e?.code) === "P2002") {
      const again = await db.reportRecord.findUnique({ where }).catch(() => null);
      if (again) return db.reportRecord.update({ where: { id: again.id }, data });
    }
    throw e;
  });
}

/** Dashboard status: which entities submitted for a day. */
export async function dayEndStatus(day = istDayKey()) {
  const rows = await db.reportRecord.findMany({ where: { dayKey: day } });
  const ceo = rows.find((r) => r.kind === "CEO_DAY_END");
  const deptRows = rows.filter((r) => r.kind === "DEPARTMENT");
  const submittedDepts = new Set(deptRows.map((r) => r.deptKey));
  const missing = DEPT_SEQ.filter((d) => !submittedDepts.has(d.key))
    .map((d) => ({ key: d.key, label: (DEPARTMENTS as any)[d.key]?.label ?? d.key }));
  return {
    day,
    ceoReport: ceo ? { id: ceo.id, title: ceo.title, via: ceo.generatedVia, at: ceo.submittedAt.toISOString() } : null,
    departments: DEPT_SEQ.map((d) => ({
      key: d.key,
      label: (DEPARTMENTS as any)[d.key]?.label ?? d.key,
      submitted: submittedDepts.has(d.key),
      reportId: deptRows.find((r) => r.deptKey === d.key)?.id ?? null,
    })),
    missingDepartments: missing,
    employeeReports: rows.filter((r) => r.kind === "EMPLOYEE").length,
  };
}

export async function listReports(opts: { day?: string; kind?: string; deptKey?: string; limit?: number } = {}) {
  const where: any = {};
  if (opts.day) where.dayKey = opts.day;
  if (opts.kind) where.kind = opts.kind;
  if (opts.deptKey) where.deptKey = opts.deptKey;
  const rows = await db.reportRecord.findMany({
    where, orderBy: { submittedAt: "desc" }, take: Math.min(200, opts.limit ?? 100),
  });
  return rows.map(reportView);
}

export async function getReport(id: string) {
  const r = await db.reportRecord.findUnique({ where: { id } });
  return r ? reportView(r) : null;
}

function reportView(r: any) {
  return {
    id: r.id, kind: r.kind, dayKey: r.dayKey, deptKey: r.deptKey || null, agentRole: r.agentRole || null,
    title: r.title, body: r.body,
    summary: safeParse(r.summaryJson), dataSources: safeArr(r.dataSourcesJson),
    generatedVia: r.generatedVia, submittedAt: r.submittedAt.toISOString(),
  };
}

function safeParse(s: string): any {
  try { return JSON.parse(s); } catch { return {}; }
}
