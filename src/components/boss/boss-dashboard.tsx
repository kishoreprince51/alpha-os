"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { api, fmt } from "@/components/alpha/shared";

const KIND_TONE: Record<string, string> = {
  BOSS: "bg-amber-500/15 text-amber-500 border-amber-500/30",
  CHIEF: "bg-violet-500/15 text-violet-400 border-violet-500/30",
  SUBORDINATE: "bg-sky-500/15 text-sky-400 border-sky-500/30",
  RISK: "bg-rose-500/15 text-rose-400 border-rose-500/30",
  DATA: "bg-teal-500/15 text-teal-400 border-teal-500/30",
  EXECUTION: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  SYSTEM: "bg-slate-500/15 text-slate-300 border-slate-500/30",
};

function Tree({ nodes, depth = 0 }: { nodes: any[]; depth?: number }) {
  return (
    <ul className={depth === 0 ? "space-y-1" : "ml-4 space-y-1 border-l border-border/60 pl-3"}>
      {nodes.map((n) => (
        <li key={n.id}>
          <div className="flex flex-wrap items-center gap-2 py-1">
            <span className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${KIND_TONE[n.kind] ?? ""}`}>{n.kind}</span>
            <span className="text-xs font-semibold">{n.name}</span>
            <span className="text-[10px] text-muted-foreground">{n.title} · {n.department}</span>
            {n.reportsTo ? <span className="font-mono text-[10px] text-muted-foreground">→ reports to {n.reportsTo}</span> : null}
            {n.canOverrideRisk === false && n.kind !== "BOSS" ? <span className="text-[10px] text-muted-foreground">no risk override</span> : null}
          </div>
          {n.children?.length ? <Tree nodes={n.children} depth={depth + 1} /> : null}
        </li>
      ))}
    </ul>
  );
}

export function BossDashboard() {
  const [data, setData] = React.useState<any>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [targetId, setTargetId] = React.useState("CHIEF_TRADING_AGENT");
  const [objective, setObjective] = React.useState("");
  const [symbol, setSymbol] = React.useState("");
  const [priority, setPriority] = React.useState("NORMAL");
  const [lastTrace, setLastTrace] = React.useState<string[] | null>(null);
  const [tab, setTab] = React.useState<"hierarchy" | "tasks" | "reports">("hierarchy");
  const { toast } = useToast();

  const load = React.useCallback(async () => {
    try { setData(await api("/api/boss/overview")); setErr(null); }
    catch (e: any) { setErr(String(e?.message ?? e)); }
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void load(); }); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);

  const delegate = async () => {
    if (!objective.trim()) { toast({ title: "Objective is required", variant: "destructive" as any }); return; }
    setBusy(true);
    try {
      const res = await api("/api/boss/delegate", {
        method: "POST",
        body: JSON.stringify({ targetId, objective, symbol: symbol || undefined, priority }),
      });
      setLastTrace(res.trace ?? null);
      toast({ title: "Delegated by Boss", description: `${res.target?.name}: ${objective.slice(0, 120)}` });
      setObjective("");
      await load();
    } catch (e: any) {
      toast({ title: `Delegation rejected: ${e?.code ?? "ERROR"}`, description: String(e?.message ?? e), variant: "destructive" as any });
    }
    setBusy(false);
  };

  if (err && !data) return <Card><CardContent className="p-6 text-sm text-rose-500">Boss Dashboard unavailable: {err}</CardContent></Card>;
  if (!data) return <Card><CardContent className="p-6 text-sm text-muted-foreground">Loading Boss Dashboard…</CardContent></Card>;

  const overview = data.overview ?? {};
  const paper = overview.capital?.allocatedCapital != null ? { assignedCapital: overview.capital.allocatedCapital, availableCapital: overview.capital.availableCash, grossExposure: overview.capital.grossExposure } : null;
  const live = overview.environments?.live ?? null;
  const risk = data.risk ?? {};
  const health = data.systemHealth ?? {};
  const targets = (data.hierarchyStatus ?? []).filter((n: any) => n.id !== "BOSS");
  const controls = data.controls ?? {};
  const pausedTrading = controls.paused?.some((c: any) => c.scope === "TRADING");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Boss Dashboard <span className="text-muted-foreground">· CEO Control</span></h1>
          <p className="mt-1 max-w-3xl text-xs text-muted-foreground">{data.boss?.authority}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className={data.hierarchyValidation?.ok ? "border-emerald-500/40 text-emerald-500" : "border-rose-500/40 text-rose-500"}>
            Hierarchy: {data.hierarchyValidation?.ok ? "VALID" : "CHECK"}
          </Badge>
          <Badge variant="outline" className={risk.killSwitch ? "border-rose-500/40 text-rose-500" : "border-emerald-500/40 text-emerald-500"}>
            Kill switch: {risk.killSwitch ? "ENGAGED" : "OFF"}
          </Badge>
          <Badge variant="outline" className={risk.liveTradingEnabled ? "border-emerald-500/40 text-emerald-500" : "border-amber-500/40 text-amber-500"}>
            Live trading: {risk.liveTradingEnabled ? "ENABLED" : "DISABLED"}
          </Badge>
          <Button size="sm" variant="outline" onClick={load}>Refresh</Button>
        </div>
      </div>

      {/* Overview cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-1"><CardTitle className="text-xs uppercase tracking-wider text-muted-foreground">Trading overview (paper)</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-xs">
            <div className="flex justify-between"><span>Assigned budget</span><span className="font-mono font-semibold">{overview.capital?.allocatedCapital != null ? fmt.inr(overview.capital.allocatedCapital, 2) : "—"}</span></div>
            <div className="flex justify-between"><span>Available capital</span><span className="font-mono">{overview.capital?.availableCash != null ? fmt.inr(overview.capital.availableCash, 2) : "—"}</span></div>
            <div className="flex justify-between"><span>Gross exposure</span><span className="font-mono">{overview.capital?.grossExposure != null ? fmt.inr(overview.capital.grossExposure, 2) : "—"}</span></div>
            <div className="flex justify-between"><span>Unrealized P&amp;L</span><span className={`font-mono ${(overview.totals?.unrealizedPnl ?? 0) >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{overview.totals?.unrealizedPnl != null ? fmt.inr(overview.totals.unrealizedPnl, 2) : "—"}</span></div>
            <div className="flex justify-between"><span>Open positions</span><span className="font-mono">{overview.counts?.openPositions ?? 0}</span></div>
            <div className="flex justify-between"><span>Live account</span><span className="font-mono">{risk.liveTradingEnabled ? "ENABLED" : "DISABLED"}</span></div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardTitle className="text-xs uppercase tracking-wider text-muted-foreground">Risk overview</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-xs">
            <div className="flex justify-between"><span>Risk engine</span><span className="font-mono">{risk.killSwitch ? "HALTED" : "ACTIVE"}</span></div>
            <div className="flex justify-between"><span>Trading enabled</span><span className="font-mono">{risk.tradingEnabled ? "YES" : "NO"}</span></div>
            <div className="flex justify-between"><span>Max risk / trade</span><span className="font-mono">{risk.maxRiskPerTradePct ?? "—"}%</span></div>
            <div className="flex justify-between"><span>Max open positions</span><span className="font-mono">{risk.maxOpenPositions ?? "—"}</span></div>
            <div className="text-[10px] text-muted-foreground">Risk Management is independent. It can reject or reduce any proposal; it cannot be overridden.</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardTitle className="text-xs uppercase tracking-wider text-muted-foreground">Decisions awaiting review</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-xs">
            <div className="flex justify-between"><span>Recommendations (PROPOSED)</span><span className="font-mono">{data.pendingDecisions?.length ?? 0}</span></div>
            <div className="flex justify-between"><span>Owner approvals pending</span><span className="font-mono">{data.pendingApprovals?.length ?? 0}</span></div>
            <div className="flex justify-between"><span>Recent Chief decisions</span><span className="font-mono">{data.recentChiefDecisions?.length ?? 0}</span></div>
            <div className="flex justify-between"><span>Active tasks today</span><span className="font-mono">{(data.activeTasks ?? []).filter((t: any) => t.status !== "COMPLETED").length}</span></div>
            {(data.pendingDecisions ?? []).slice(0, 3).map((r: any) => (
              <div key={r.id} className="truncate text-[10px] text-muted-foreground">{r.symbol}: {r.recommendation} ({r.strategy ?? "—"})</div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardTitle className="text-xs uppercase tracking-wider text-muted-foreground">Financial command center (paper)</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-xs">
            <div className="flex justify-between"><span>Allocated capital</span><span className="font-mono font-semibold">{overview.capital?.allocatedCapital != null ? fmt.inr(overview.capital.allocatedCapital, 2) : "—"}</span></div>
            <div className="flex justify-between"><span>Available cash</span><span className="font-mono">{overview.capital?.availableCash != null ? fmt.inr(overview.capital.availableCash, 2) : "—"}</span></div>
            <div className="flex justify-between"><span>Reserved capital</span><span className="font-mono">{overview.capital?.reservedCapital != null ? fmt.inr(overview.capital.reservedCapital, 2) : "—"}</span></div>
            <div className="flex justify-between"><span>Invested capital</span><span className="font-mono">{overview.capital?.investedCapital != null ? fmt.inr(overview.capital.investedCapital, 2) : "—"}</span></div>
            <div className="flex justify-between"><span>Market value</span><span className="font-mono font-semibold">{overview.totals?.portfolioValue != null ? fmt.inr(overview.totals.portfolioValue, 2) : "—"}</span></div>
            <div className="flex justify-between"><span>Realized P&L</span><span className={`font-mono ${(overview.totals?.realizedGross ?? 0) >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{overview.totals?.realizedGross != null ? fmt.inr(overview.totals.realizedGross, 2) : "—"}</span></div>
            <div className="flex justify-between"><span>Total charges</span><span className="font-mono">{overview.totals?.totalCharges != null ? fmt.inr(overview.totals.totalCharges, 2) : "—"}</span></div>
            <div className="flex justify-between"><span>Unrealized P&L</span><span className={`font-mono ${(overview.totals?.unrealizedPnl ?? 0) >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{overview.totals?.unrealizedPnl != null ? fmt.inr(overview.totals.unrealizedPnl, 2) : "—"}</span></div>
            <div className="flex justify-between"><span>Today's P&L</span><span className={`font-mono ${(overview.totals?.todayPnl ?? 0) >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{overview.totals?.todayPnl != null ? fmt.inr(overview.totals.todayPnl, 2) : "—"}</span></div>
            <div className="flex justify-between"><span>Net P&L</span><span className={`font-mono ${(overview.totals?.netPnl ?? 0) >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{overview.totals?.netPnl != null ? fmt.inr(overview.totals.netPnl, 2) : "—"}</span></div>
            <div className="flex justify-between"><span>Open positions</span><span className="font-mono">{overview.counts?.openPositions ?? 0}</span></div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1"><CardTitle className="text-xs uppercase tracking-wider text-muted-foreground">System health</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-xs">
            <div className="flex justify-between"><span>Office phase</span><span className="font-mono">{health.officePhase ?? "—"}</span></div>
            <div className="flex justify-between"><span>Engine transport</span><span className="font-mono">{health.engine?.ok ? "OK" : "UNKNOWN"}</span></div>
            <div className="flex justify-between"><span>Last engine command</span><span className="font-mono text-[10px]">{health.engine?.command ?? "—"}</span></div>
            <div className="flex justify-between"><span>Meetings today</span><span className="font-mono">{health.todayMeetings ?? 0}</span></div>
            <div className="flex justify-between"><span>Model runs (complete)</span><span className="font-mono">{health.latestModelRuns?.length ?? 0}</span></div>
          </CardContent>
        </Card>
      </div>

      {/* Delegation */}
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Boss → department delegation <span className="ml-1 text-[10px] font-normal text-muted-foreground">traceable task assignment · audited</span></CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-64">
              <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Assign to</div>
              <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                {targets.map((n: any) => <option key={n.id} value={n.id}>{n.name} ({n.kind})</option>)}
              </select>
            </div>
            <div className="w-28"><div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Symbol (optional)</div><Input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} placeholder="RELIANCE" className="font-mono" /></div>
            <div className="w-28"><div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Priority</div>
              <select value={priority} onChange={(e) => setPriority(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm"><option>LOW</option><option>NORMAL</option><option>HIGH</option></select></div>
            <div className="min-w-[240px] flex-1"><div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Objective</div><Input value={objective} onChange={(e) => setObjective(e.target.value)} placeholder="e.g. Evaluate NIFTY options strategies within ₹1,000 budget" /></div>
            <Button size="sm" disabled={busy} onClick={delegate}>Delegate Task</Button>
          </div>
          {lastTrace && (
            <div className="rounded-md border bg-muted/40 p-2 font-mono text-[11px] text-muted-foreground">
              Delegation trace: {lastTrace.join(" → ")}
            </div>
          )}
          <p className="text-[11px] text-muted-foreground">Boss can delegate to every node below Boss. Delegation never grants risk override or trading-budget authority. The Chief Trading Agent coordinates its subordinate agents; Risk Management stays independent.</p>
        </CardContent>
      </Card>

      {/* Controls + reconciliation */}
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Boss controls <span className="ml-1 text-[10px] font-normal text-muted-foreground">owner-authenticated · audited · never bypasses risk gateway</span></CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant={pausedTrading ? "default" : "outline"} onClick={async () => {
              try { await api("/api/boss/controls", { method: "POST", body: JSON.stringify({ scope: "TRADING", paused: !pausedTrading, reason: pausedTrading ? "Resume trading" : "Pause new paper trades" }) }); await load(); }
              catch (e: any) { toast({ title: "Control update failed", description: String(e?.message ?? e), variant: "destructive" as any }); }
            }}>{pausedTrading ? "Resume trading" : "Pause new paper trades"}</Button>
            <Button size="sm" variant="outline" onClick={async () => {
              try { await api("/api/boss/cancel-pending", { method: "POST" }); await load(); toast({ title: "Pending orders cancelled" }); }
              catch (e: any) { toast({ title: "Cancel failed", description: String(e?.message ?? e), variant: "destructive" as any }); }
            }}>Cancel eligible pending orders</Button>
            <Button size="sm" variant="outline" onClick={async () => {
              try { const r = await api("/api/boss/reconcile", { method: "POST" }); toast({ title: "Reconciliation complete", description: `status: ${r.status ?? "OK"}` }); await load(); }
              catch (e: any) { toast({ title: "Reconciliation failed", description: String(e?.message ?? e), variant: "destructive" as any }); }
            }}>Trigger reconciliation</Button>
            <Button size="sm" variant="outline" onClick={async () => {
              try { await api("/api/boss/snapshot", { method: "POST" }); await load(); toast({ title: "Portfolio snapshot captured" }); }
              catch (e: any) { toast({ title: "Snapshot failed", description: String(e?.message ?? e), variant: "destructive" as any }); }
            }}>Capture portfolio snapshot</Button>
          </div>
          {(controls.paused ?? []).length > 0 && (
            <div className="text-[11px] text-muted-foreground">Paused: {(controls.paused ?? []).map((c: any) => `${c.scope}:${c.target}`).join(", ")}</div>
          )}
        </CardContent>
      </Card>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {(["hierarchy", "tasks", "reports"] as const).map((t) => (
          <Button key={t} size="sm" variant={tab === t ? "default" : "outline"} onClick={() => setTab(t)}>
            {t === "hierarchy" ? "Agent hierarchy" : t === "tasks" ? `Active tasks (${data.activeTasks?.length ?? 0})` : `Daily reports (${data.reports?.length ?? 0})`}
          </Button>
        ))}
      </div>

      {tab === "hierarchy" && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_360px]">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Boss-led organisation hierarchy <span className="ml-1 text-[10px] font-normal text-muted-foreground">mapped to existing Alpha OS modules</span></CardTitle></CardHeader>
            <CardContent><Tree nodes={data.hierarchy ?? []} /></CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Hierarchy status <span className="ml-1 text-[10px] font-normal text-muted-foreground">{data.hierarchyStatus?.length ?? 0} nodes</span></CardTitle></CardHeader>
            <CardContent className="max-h-[520px] space-y-1 overflow-y-auto">
              {(data.hierarchyStatus ?? []).map((n: any) => (
                <div key={n.id} className="rounded border p-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold">{n.id}</span>
                    <Badge variant="outline" className={n.status === "MAPPED_TO_EXISTING" ? "border-emerald-500/40 text-[9px] text-emerald-500" : "border-amber-500/40 text-[9px] text-amber-500"}>{n.status}</Badge>
                  </div>
                  <div className="mt-0.5 text-[10px] text-muted-foreground">roles: {n.mappedRoles?.join(", ") || "—"}</div>
                  <div className="text-[10px] text-muted-foreground">modules: {n.existingModules?.slice(0, 2).join(", ")}{n.existingModules?.length > 2 ? "…" : ""}</div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "tasks" && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Active tasks — {fmt.time(new Date().toISOString())}</CardTitle></CardHeader>
          <CardContent className="overflow-x-auto">
            {(data.activeTasks ?? []).length === 0 ? <p className="text-xs text-muted-foreground">No assignments today yet.</p> : (
              <Table>
                <TableHeader><TableRow><TableHead>Agent role</TableHead><TableHead>Department</TableHead><TableHead>Kind</TableHead><TableHead>Symbol</TableHead><TableHead>Objective</TableHead><TableHead>Priority</TableHead><TableHead>Status</TableHead><TableHead>Due</TableHead></TableRow></TableHeader>
                <TableBody>
                  {data.activeTasks.map((t: any) => (
                    <TableRow key={t.id}>
                      <TableCell className="font-mono text-[11px]">{t.agentRole}</TableCell>
                      <TableCell className="font-mono text-[11px]">{t.deptKey}</TableCell>
                      <TableCell className="font-mono text-[11px]">{t.taskKind}</TableCell>
                      <TableCell className="font-mono text-[11px]">{t.symbol}</TableCell>
                      <TableCell className="max-w-[320px] text-[11px]">{t.objective}</TableCell>
                      <TableCell className="font-mono text-[11px]">{t.priority}</TableCell>
                      <TableCell><Badge variant="outline" className="text-[10px]">{t.status}</Badge></TableCell>
                      <TableCell className="whitespace-nowrap text-[10px] text-muted-foreground">{t.dueAt ? fmt.time(t.dueAt) : "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      {tab === "reports" && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Daily reports from the office</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {(data.reports ?? []).length === 0 ? <p className="text-xs text-muted-foreground">No day-end reports submitted yet.</p> : data.reports.map((r: any) => (
              <div key={r.id} className="rounded border p-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="outline" className="text-[10px]">{r.kind}</Badge>
                  <span className="font-semibold">{r.title}</span>
                  <span className="text-[10px] text-muted-foreground">{r.dayKey} · {r.generatedVia} · {fmt.time(r.submittedAt)}</span>
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">{r.bodyPreview}{r.bodyPreview?.length >= 400 ? "…" : ""}</div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
