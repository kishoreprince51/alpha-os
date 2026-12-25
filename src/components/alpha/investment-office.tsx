/**
 * INVESTMENT OFFICE v4 — owner-facing screens.
 * A. Owner Financials  — the owner's REAL capital profile (never assumed),
 *                        change history, daily confirm flow.
 * B. Assignment Board  — today's employee assignments with real statuses;
 *                        PENDING means no execution record exists yet.
 * C. Day-End Reports   — employee → department → CEO consolidated reporting
 *                        chain + CEO memory (knowledge base) stats.
 * Every widget is wired to the real /api/office/* endpoints. Honest states
 * only — nothing decorative, nothing fabricated.
 */
"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { api, SectionTitle, Loading, NoticeBox, fmt, Kpi } from "./shared";
import {
  IndianRupee, ClipboardList, FileText, RefreshCw, CheckCircle2, CircleDot,
  Clock3, TriangleAlert, Brain, History as HistoryIcon, ShieldCheck, Save,
} from "lucide-react";

function useApi<T>(path: string, deps: unknown[] = []) {
  const [data, setData] = React.useState<T | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const load = React.useCallback(async () => {
    try {
      setError(null);
      setData(await api<T>(path));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [path]);
  React.useEffect(() => { queueMicrotask(() => { void load(); }) }, deps);
  return { data, error, loading, reload: load };
}

const STATUS_TONE: Record<string, string> = {
  COMPLETED: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  ACTIVE: "bg-sky-500/15 text-sky-600 dark:text-sky-400",
  PENDING: "bg-amber-500/15 text-amber-600 dark:text-amber-500",
  FAILED: "bg-rose-500/15 text-rose-600 dark:text-rose-400",
  SUPERSEDED: "bg-zinc-500/15 text-zinc-500",
};

const HORIZONS = ["SHORT_TERM", "MEDIUM_TERM", "LONG_TERM"];
const TOLERANCES = ["CONSERVATIVE", "MODERATE", "AGGRESSIVE"];

// ─────────────────────────── A. Owner Financials ───────────────────────────

export function InvFinance() {
  const { data, loading, reload } = useApi<any>("/api/office/finance");
  const { toast } = useToast();
  const [form, setForm] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (data?.profile) {
      const p = data.profile;
      queueMicrotask(() => setForm({
        totalCapital: p.totalCapital == null ? "" : String(p.totalCapital),
        investmentHorizon: p.investmentHorizon ?? "",
        riskTolerance: p.riskTolerance ?? "",
        preferredStyle: p.preferredStyle ?? "",
        maxPortfolioExposurePct: p.maxPortfolioExposurePct == null ? "" : String(p.maxPortfolioExposurePct),
        targetReturnPct: p.targetReturnPct == null ? "" : String(p.targetReturnPct),
        maxDrawdownPct: p.maxDrawdownPct == null ? "" : String(p.maxDrawdownPct),
        notes: p.notes ?? "",
      }));
    }
  }, [data]);

  const act = async (body: Record<string, unknown>, okMsg: string) => {
    setBusy(true);
    try {
      await api("/api/office/finance", { method: "POST", body: JSON.stringify(body) });
      toast({ title: okMsg });
      await reload();
    } catch (e: any) {
      toast({ title: "Rejected", description: e.message?.slice(0, 180), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Owner Financials" /><Loading rows={6} /></div>;
  const p = data.profile;
  const stale = p.staleDays;

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Owner Financials — real capital, never assumed"
        subtitle="The single source of truth the office plans with. Missing values stay unset until you provide them; paper-trading balances are SIMULATED and always reported separately."
      />

      <div className="grid gap-3 sm:grid-cols-4">
        <Kpi title="Total capital" value={p.totalCapital == null ? "Not set" : fmt.inr(p.totalCapital)}
          sub={p.capitalConfirmed ? `confirmed ${p.confirmedVia === "TELEGRAM" ? "via Telegram" : "via web"} · ${fmt.ago(p.confirmedAt)}` : "never confirmed"}
          tone={p.totalCapital == null ? "warn" : "flat"} icon={<IndianRupee className="h-4 w-4" />} index={0} />
        <Kpi title="Allocated (paper, at cost)" value={fmt.inr(p.allocatedCapital)}
          sub="SIMULATED positions — not your money" icon={<ClipboardList className="h-4 w-4" />} index={1} />
        <Kpi title="Available (unallocated)" value={p.availableCapital == null ? "—" : fmt.inr(p.availableCapital)}
          sub={p.totalCapital == null ? "set total capital first" : "total − allocated"} icon={<CircleDot className="h-4 w-4" />} index={2} />
        <Kpi title="Confirmation age" value={stale == null ? "—" : `${stale} day${stale === 1 ? "" : "s"}`}
          sub={stale == null ? "never confirmed" : stale > 14 ? "stale — the CEO will re-ask" : "current (limit 14 days)"}
          tone={stale == null || stale > 14 ? "warn" : "pos"} icon={<Clock3 className="h-4 w-4" />} index={3} />
      </div>

      {!p.capitalConfirmed && (
        <NoticeBox kind="warn">
          The CEO has no confirmed capital figure on record. The office asks at most once per working day — you can set it below, or reply <code>capital &lt;amount&gt;</code> on Telegram.
        </NoticeBox>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Profile</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Total capital (₹)</span>
                <Input value={form.totalCapital ?? ""} onChange={(e) => setForm((f) => ({ ...f, totalCapital: e.target.value }))}
                  placeholder="e.g. 50000" inputMode="decimal" />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Investment horizon</span>
                <select className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                  value={form.investmentHorizon ?? ""} onChange={(e) => setForm((f) => ({ ...f, investmentHorizon: e.target.value }))}>
                  <option value="">not set</option>
                  {HORIZONS.map((h) => <option key={h} value={h}>{h.replace("_", " ").toLowerCase()}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Risk tolerance</span>
                <select className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm"
                  value={form.riskTolerance ?? ""} onChange={(e) => setForm((f) => ({ ...f, riskTolerance: e.target.value }))}>
                  <option value="">not set</option>
                  {TOLERANCES.map((t) => <option key={t} value={t}>{t.toLowerCase()}</option>)}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Preferred style</span>
                <Input value={form.preferredStyle ?? ""} onChange={(e) => setForm((f) => ({ ...f, preferredStyle: e.target.value }))}
                  placeholder="e.g. large-cap swing, avoid F&O" />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Max exposure (%)</span>
                <Input value={form.maxPortfolioExposurePct ?? ""} onChange={(e) => setForm((f) => ({ ...f, maxPortfolioExposurePct: e.target.value }))} placeholder="0–100" inputMode="decimal" />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Target return (% p.a.)</span>
                <Input value={form.targetReturnPct ?? ""} onChange={(e) => setForm((f) => ({ ...f, targetReturnPct: e.target.value }))} placeholder="e.g. 15" inputMode="decimal" />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Max drawdown (%)</span>
                <Input value={form.maxDrawdownPct ?? ""} onChange={(e) => setForm((f) => ({ ...f, maxDrawdownPct: e.target.value }))} placeholder="e.g. 10" inputMode="decimal" />
              </label>
            </div>
            <label className="space-y-1 block">
              <span className="text-[11px] uppercase tracking-wide text-muted-foreground">Notes for the CEO</span>
              <Input value={form.notes ?? ""} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="anything the office should know" />
            </label>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" disabled={busy} onClick={() => {
                const patch: Record<string, unknown> = {};
                for (const k of ["totalCapital", "investmentHorizon", "riskTolerance", "preferredStyle", "maxPortfolioExposurePct", "targetReturnPct", "maxDrawdownPct", "notes"]) {
                  if ((form[k] ?? "") !== "") patch[k] = form[k];
                }
                act({ action: "update", confirmCapital: true, ...patch }, "Profile saved and capital confirmed");
              }}>
                <Save className="mr-1 h-3.5 w-3.5" /> Save &amp; confirm capital
              </Button>
              <Button size="sm" variant="outline" disabled={busy || p.totalCapital == null}
                onClick={() => act({ action: "confirm" }, "Capital figure confirmed for today")}>
                <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Confirm current figure
              </Button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Every change is written to the capital change log, audited, indexed into the CEO memory (owner-private) and synced into the budget gate. Leave a field empty to keep it unchanged; send an empty total capital field to keep the recorded figure.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm"><HistoryIcon className="h-3.5 w-3.5" /> Capital change history</CardTitle>
          </CardHeader>
          <CardContent>
            {!data.history?.length ? (
              <p className="text-sm text-muted-foreground">No changes recorded yet.</p>
            ) : (
              <div className="max-h-[340px] overflow-auto rounded-md border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted/80 backdrop-blur">
                    <tr className="text-left text-muted-foreground">
                      <th className="px-2 py-1.5 font-medium">When</th>
                      <th className="px-2 py-1.5 font-medium">Field</th>
                      <th className="px-2 py-1.5 font-medium">From → To</th>
                      <th className="px-2 py-1.5 font-medium">Via</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.history.map((h: any, i: number) => (
                      <tr key={i} className="border-t">
                        <td className="px-2 py-1.5 whitespace-nowrap">{fmt.ago(h.at)}</td>
                        <td className="px-2 py-1.5">{h.field}</td>
                        <td className="px-2 py-1.5 num">{String(h.from ?? "—")} → {String(h.to ?? "—")}</td>
                        <td className="px-2 py-1.5">{h.via}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// ─────────────────────────── B. Assignment Board ───────────────────────────

export function InvAssignments() {
  const [day, setDay] = React.useState<string>(() => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
  const { data, loading, reload } = useApi<any>(`/api/office/assignments?day=${day}`, [day]);
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const [openId, setOpenId] = React.useState<string | null>(null);

  const runPlan = async () => {
    setBusy(true);
    try {
      const r = await api<any>("/api/office/assignments", { method: "POST", body: JSON.stringify({ action: "run", day }) });
      toast({ title: `Assignment plan: ${r.created} created, ${r.total} total` });
      await reload();
    } catch (e: any) {
      toast({ title: "Failed", description: e.message?.slice(0, 180), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Assignment Board" /><Loading rows={6} /></div>;

  const byDept = new Map<string, any[]>();
  for (const a of data.assignments ?? []) {
    const list = byDept.get(a.deptLabel) ?? [];
    list.push(a);
    byDept.set(a.deptLabel, list);
  }

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Assignment Board — real work, real statuses"
        subtitle="The CEO plans each employee's day from your watchlist. An assignment is COMPLETED only when a real execution record (committee session, scan, forecast, data-quality run) matches its symbol and day."
      />

      <div className="flex flex-wrap items-center gap-2">
        <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="w-40" />
        <Button size="sm" variant="outline" onClick={reload}><RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh</Button>
        <Button size="sm" disabled={busy} onClick={runPlan}><ClipboardList className="mr-1 h-3.5 w-3.5" /> Run morning plan</Button>
        <div className="ml-auto flex gap-2 text-xs">
          <Badge className={STATUS_TONE.COMPLETED}>completed {data.summary?.completed ?? 0}</Badge>
          <Badge className={STATUS_TONE.ACTIVE}>active {data.summary?.active ?? 0}</Badge>
          <Badge className={STATUS_TONE.PENDING}>pending {data.summary?.pending ?? 0}</Badge>
        </div>
      </div>

      {!data.assignments?.length ? (
        <NoticeBox kind="info">
          No assignments for {day}. The scheduler creates the plan pre-market after the briefing (or on boot); you can also run it manually — it is idempotent per day.
        </NoticeBox>
      ) : (
        [...byDept.entries()].map(([dept, list]) => (
          <Card key={dept}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between text-sm">
                <span>{dept}</span>
                <span className="text-[11px] font-normal text-muted-foreground">
                  {list.filter((a) => a.status === "COMPLETED").length}/{list.length} completed
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {list.map((a) => (
                <div key={a.id} className="rounded-md border px-3 py-2">
                  <button className="flex w-full items-center gap-2 text-left" onClick={() => setOpenId(openId === a.id ? null : a.id)}>
                    <span className="text-sm font-medium">{a.agentName}</span>
                    <span className="text-xs text-muted-foreground">{a.taskLabel}{a.symbol ? ` · ${a.symbol}` : ""}</span>
                    {a.quote && (
                      <span className="num text-xs text-muted-foreground">₹{a.quote.ltp} <span className="opacity-70">({a.quote.freshness.toLowerCase()})</span></span>
                    )}
                    <Badge className={`ml-auto ${STATUS_TONE[a.status] ?? ""}`}>{a.status.toLowerCase()}</Badge>
                  </button>
                  {openId === a.id && (
                    <div className="mt-2 space-y-2 border-t pt-2">
                      <p className="text-xs text-muted-foreground">{a.objective}</p>
                      {a.findings?.length ? (
                        <ul className="space-y-1">
                          {a.findings.map((f: any, i: number) => (
                            <li key={i} className="text-xs">
                              {f.label && <Badge variant="outline" className="mr-1.5 text-[9px]">{f.label}</Badge>}
                              {f.text}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          No findings yet — this assignment has no matching execution record {a.status === "PENDING" ? "so far" : "at this time"}.
                        </p>
                      )}
                      {!!a.sources?.length && (
                        <p className="text-[11px] text-muted-foreground">Sources: {a.sources.join(", ")}</p>
                      )}
                      {a.completedAt && <p className="text-[11px] text-muted-foreground">Completed {fmt.time(a.completedAt)}</p>}
                    </div>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}

// ─────────────────────────── C. Day-End Reports ───────────────────────────

const KIND_LABEL: Record<string, string> = {
  EMPLOYEE: "Employee", DEPARTMENT: "Department", CEO_DAY_END: "CEO consolidated",
};

export function InvReports() {
  const [day, setDay] = React.useState<string>(() => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }));
  const [kind, setKind] = React.useState<string>("");
  const { data, loading, reload } = useApi<any>(`/api/office/reports?day=${day}${kind ? `&kind=${kind}` : ""}`, [day, kind]);
  const knowledge = useApi<any>("/api/office/knowledge");
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const [open, setOpen] = React.useState<any | null>(null);

  const generate = async () => {
    setBusy(true);
    try {
      const r = await api<any>("/api/office/reports", { method: "POST", body: JSON.stringify({ action: "generate", day }) });
      toast({ title: `Day-end chain: ${r.result.employeeReports} employee · ${r.result.departmentReports} department · CEO report (${r.result.generatedVia.toLowerCase()})` });
      await reload();
    } catch (e: any) {
      toast({ title: "Failed", description: e.message?.slice(0, 180), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const openReport = async (id: string) => {
    try {
      const r = await api<any>(`/api/office/reports?id=${id}`);
      setOpen(r.report);
    } catch (e: any) {
      toast({ title: "Could not load report", description: e.message, variant: "destructive" });
    }
  };

  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Day-End Reports" /><Loading rows={6} /></div>;
  const st = data.status;
  const k = knowledge.data;

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Day-End Reports — employees → departments → CEO"
        subtitle="Every working day each department submits a consolidated report built from the actual work recorded for its employees; the CEO consolidates everything into one owner-facing report. Departments without recorded activity appear as Not submitted — never fabricated."
      />

      <div className="flex flex-wrap items-center gap-2">
        <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="w-40" />
        <div className="flex gap-1">
          {["", "CEO_DAY_END", "DEPARTMENT", "EMPLOYEE"].map((kk) => (
            <Button key={kk || "all"} size="sm" variant={kind === kk ? "default" : "outline"} onClick={() => setKind(kk)}>
              {kk ? KIND_LABEL[kk] : "All"}
            </Button>
          ))}
        </div>
        <Button size="sm" disabled={busy} onClick={generate}><FileText className="mr-1 h-3.5 w-3.5" /> Generate now</Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        <Kpi title="Departments submitted" value={`${st.departments.filter((d: any) => d.submitted).length}/${st.departments.length}`}
          tone={st.departments.every((d: any) => d.submitted) ? "pos" : "flat"} icon={<CheckCircle2 className="h-4 w-4" />} index={0} />
        <Kpi title="Employee reports" value={st.employeeReports} sub="only employees with real activity" icon={<ClipboardList className="h-4 w-4" />} index={1} />
        <Kpi title="CEO consolidated" value={st.ceoReport ? "Submitted" : "Not submitted"}
          sub={st.ceoReport ? `${st.ceoReport.via.toLowerCase()} · ${fmt.ago(st.ceoReport.at)}` : "generate or wait for 17:00 IST"}
          tone={st.ceoReport ? "pos" : "warn"} icon={<FileText className="h-4 w-4" />} index={2} />
        <Kpi title="CEO memory" value={k ? `${k.chunks} chunks` : "—"}
          sub={k ? `${k.inSync ? "FTS in sync" : "FTS drift"} · ${Object.entries(k.byType ?? {}).length} types` : ""}
          icon={<Brain className="h-4 w-4" />} index={3} />
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Department submission status — {day}</CardTitle></CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {st.departments.map((d: any) => (
            <button key={d.key} onClick={() => d.reportId && openReport(d.reportId)}
              className={`flex items-center justify-between rounded-md border px-3 py-2 text-left text-xs transition-colors ${d.reportId ? "hover:bg-muted/60" : "cursor-default opacity-70"}`}>
              <span>{d.label}</span>
              <Badge className={d.submitted ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-amber-500/15 text-amber-600 dark:text-amber-500"}>
                {d.submitted ? "submitted" : "not submitted"}
              </Badge>
            </button>
          ))}
        </CardContent>
      </Card>

      {!data.reports?.length ? (
        <NoticeBox kind="info">
          No reports for {day} yet. The chain runs automatically at 17:00 IST on weekdays; you can also generate it now — it is idempotent and only uses recorded activity.
        </NoticeBox>
      ) : (
        <div className="grid gap-2">
          {data.reports.map((r: any) => (
            <button key={r.id} onClick={() => openReport(r.id)}
              className="flex items-center gap-3 rounded-md border px-3 py-2 text-left transition-colors hover:bg-muted/60">
              <Badge variant="outline" className="shrink-0">{KIND_LABEL[r.kind] ?? r.kind}</Badge>
              <span className="text-sm">{r.title}</span>
              <span className="ml-auto flex items-center gap-2 text-[11px] text-muted-foreground">
                <Badge variant="outline">{r.generatedVia.toLowerCase()}</Badge>
                {fmt.ago(r.submittedAt)}
              </span>
            </button>
          ))}
        </div>
      )}

      {k && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm"><Brain className="h-3.5 w-3.5" /> CEO memory (retrieval layer)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-xs text-muted-foreground">{k.explanation}</p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(k.byType ?? {}).map(([t, n]) => (
                <Badge key={t} variant="outline" className="text-[10px]">{t.replace("_", " ").toLowerCase()}: {String(n)}</Badge>
              ))}
            </div>
            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <ShieldCheck className="h-3 w-3" /> Owner-private chunks (conversations, finance) are never returned to office-wide consumers.
            </p>
          </CardContent>
        </Card>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setOpen(null)}>
          <Card className="max-h-[85vh] w-full max-w-3xl overflow-auto" onClick={(e: any) => e.stopPropagation?.()}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-start justify-between gap-3 text-sm">
                <span>{open.title}</span>
                <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>Close</Button>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <pre className="whitespace-pre-wrap break-words font-sans text-xs leading-relaxed">{open.body}</pre>
              {!!open.dataSources?.length && (
                <p className="mt-3 text-[11px] text-muted-foreground">Data sources: {open.dataSources.join(", ")}</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
