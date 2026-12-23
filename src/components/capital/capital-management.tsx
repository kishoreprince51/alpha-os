"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { api, fmt } from "@/components/alpha/shared";

const inr2 = (n: number | null | undefined) => fmt.inr(n ?? 0, 2);

function pnlCls(n: number | null | undefined) {
  if (n == null || n === 0) return "text-muted-foreground";
  return n > 0 ? "text-emerald-500" : "text-rose-500";
}

function Stat({ label, value, sub, tone, mono = true }: { label: string; value: string; sub?: string; tone?: string; mono?: boolean }) {
  return (
    <div className="rounded-lg border bg-card/60 p-3">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`mt-1 text-lg font-semibold ${mono ? "font-mono tabular-nums" : ""} ${tone ?? ""}`}>{value}</div>
      {sub ? <div className="mt-0.5 text-[10px] text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

function UtilBar({ pct }: { pct: number }) {
  const clamped = Math.max(0, Math.min(100, pct));
  const color = clamped >= 85 ? "bg-rose-500" : clamped >= 60 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>Capital utilisation</span>
        <span className="font-mono font-semibold text-foreground">{pct.toFixed(2)}%</span>
      </div>
      <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
        <div className={`h-full ${color} transition-all`} style={{ width: `${clamped}%` }} />
      </div>
      <div className="flex justify-between text-[10px] text-muted-foreground">
        <span>0%</span><span>Maximum allowed exposure = 100% of assigned budget</span><span>100%</span>
      </div>
    </div>
  );
}

const TYPE_TONE: Record<string, string> = {
  ALLOCATION: "bg-sky-500/15 text-sky-500 border-sky-500/30",
  INCREASE: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  DECREASE: "bg-amber-500/15 text-amber-500 border-amber-500/30",
  RESERVE: "bg-violet-500/15 text-violet-500 border-violet-500/30",
  RELEASE: "bg-teal-500/15 text-teal-500 border-teal-500/30",
  FILL: "bg-blue-500/15 text-blue-500 border-blue-500/30",
  CHARGE: "bg-orange-500/15 text-orange-500 border-orange-500/30",
  REALIZE: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  REJECTION: "bg-rose-500/15 text-rose-500 border-rose-500/30",
  APPROVAL: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  LOCK: "bg-rose-500/15 text-rose-500 border-rose-500/30",
  UNLOCK: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  RECONCILE: "bg-slate-500/15 text-slate-400 border-slate-500/30",
  BROKER_VERIFY: "bg-indigo-500/15 text-indigo-400 border-indigo-500/30",
  LIVE_ENABLE: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
  LIVE_DISABLE: "bg-amber-500/15 text-amber-500 border-amber-500/30",
};

function TypeBadge({ type }: { type: string }) {
  return (
    <span className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${TYPE_TONE[type] ?? "bg-muted text-muted-foreground border-border"}`}>
      {type}
    </span>
  );
}

function stateBadge(s: any) {
  if (!s) return null;
  if (s.emergencyLocked) return <Badge className="bg-rose-500/20 text-rose-500 border-rose-500/40">Emergency lock ENGAGED</Badge>;
  return <Badge className="bg-emerald-500/15 text-emerald-500 border-emerald-500/30">Enforcement ACTIVE</Badge>;
}

export function CapitalManagement({ standalone = false }: { standalone?: boolean }) {
  const [data, setData] = React.useState<any>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();

  const [amount, setAmount] = React.useState("1000");
  const [reason, setReason] = React.useState("");
  const [confirmDec, setConfirmDec] = React.useState(false);
  const [lockReason, setLockReason] = React.useState("Emergency trading lock engaged by Boss");
  const [liveBroker, setLiveBroker] = React.useState("1000");
  const [liveSource, setLiveSource] = React.useState("MANUAL_BROKER_VERIFY");
  const [confirmLive, setConfirmLive] = React.useState(false);

  const [chkCls, setChkCls] = React.useState("EQUITY");
  const [chkSymbol, setChkSymbol] = React.useState("RELIANCE");
  const [chkSide, setChkSide] = React.useState("BUY");
  const [chkQty, setChkQty] = React.useState("1");
  const [chkPrice, setChkPrice] = React.useState("100");
  const [chkLot, setChkLot] = React.useState("1");
  const [chkStop, setChkStop] = React.useState("");
  const [chkOption, setChkOption] = React.useState("CE");
  const [chkStrike, setChkStrike] = React.useState("100");
  const [chkLegs, setChkLegs] = React.useState(JSON.stringify([
    { option: "CE", side: "BUY", strike: 100, premium: 5, lots: 1, lotSize: 1 },
    { option: "CE", side: "SELL", strike: 110, premium: 2, lots: 1, lotSize: 1 },
  ], null, 1));
  const [chkResult, setChkResult] = React.useState<any>(null);

  const load = React.useCallback(async () => {
    try {
      const d = await api("/api/capital");
      setData(d);
      setErr(null);
    } catch (e: any) {
      setErr(String(e?.message ?? e));
    }
  }, []);
  React.useEffect(() => {
    queueMicrotask(() => { void load(); });
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [load]);

  const run = async (fn: () => Promise<any>, okTitle: string) => {
    setBusy(true);
    try {
      const res = await fn();
      toast({ title: okTitle, description: res?.detail ? String(res.detail).slice(0, 180) : undefined });
      await load();
    } catch (e: any) {
      toast({ title: `Blocked: ${e?.code ?? "ERROR"}`, description: String(e?.message ?? e), variant: "destructive" as any });
    }
    setBusy(false);
  };

  const allocate = (action: "SET" | "INCREASE" | "DECREASE") => run(async () => {
    if (action === "DECREASE" && !confirmDec) throw Object.assign(new Error("Decreasing the allocation requires the confirmation checkbox."), { code: "CONFIRMATION_REQUIRED" });
    const res = await api("/api/capital/allocate", {
      method: "POST",
      body: JSON.stringify({ scope: "PAPER", action, amount: Number(amount), confirm: action === "DECREASE" ? confirmDec : undefined, reason: reason || undefined }),
    });
    setConfirmDec(false);
    return { detail: `${action} completed — assigned capital is now ${inr2(res.overview?.paper?.assignedCapital)}` };
  }, action === "SET" ? "Allocation updated" : action === "INCREASE" ? "Allocation increased" : "Allocation decreased");

  const lock = (engage: boolean) => run(async () => {
    await api("/api/capital/lock", {
      method: "POST",
      body: JSON.stringify({ engage, reason: engage ? (lockReason || "Emergency trading lock engaged by Boss") : reason || "Emergency lock released by Boss" }),
    });
    return { detail: engage ? "All new entries blocked; open pending orders cancelled and reservations released." : "Trading entries allowed again within the assigned budget." };
  }, engage ? "Emergency lock engaged" : "Emergency lock released");

  const liveAction = (action: string) => run(async () => {
    const body: any = { action };
    if (action === "ENABLE") body.confirm = confirmLive;
    if (action === "VERIFY_BROKER") { body.availableCapital = Number(liveBroker); body.source = liveSource; }
    if (action === "BROKER_UNAVAILABLE") body.reason = reason || "Broker balance could not be verified";
    await api("/api/capital/live", { method: "POST", body: JSON.stringify(body) });
    setConfirmLive(false);
    return { detail: `Live action ${action} completed` };
  }, `Live: ${action}`);

  const runCheck = async () => {
    setBusy(true);
    try {
      const body: any = {
        instrumentClass: chkCls, symbol: chkSymbol, side: chkSide, qty: Number(chkQty), price: Number(chkPrice),
        lotSize: Number(chkLot) || 1,
      };
      if (chkStop) body.stopLossPrice = Number(chkStop);
      if (chkCls === "OPTION") { body.option = chkOption; body.strike = Number(chkStrike); }
      if (chkCls === "MULTI_LEG") body.legs = JSON.parse(chkLegs);
      const res = await api("/api/capital/check", { method: "POST", body: JSON.stringify(body) });
      setChkResult(res);
    } catch (e: any) {
      toast({ title: `Check failed: ${e?.code ?? "ERROR"}`, description: String(e?.message ?? e), variant: "destructive" as any });
    }
    setBusy(false);
  };

  if (err && !data) {
    return (
      <Card><CardContent className="p-6 text-sm text-rose-500">Capital Management unavailable: {err}</CardContent></Card>
    );
  }
  if (!data) {
    return <Card><CardContent className="p-6 text-sm text-muted-foreground">Loading Capital Constitution ledger…</CardContent></Card>;
  }

  const p = data.paper;
  const l = data.live;
  const lowAvailable = p.assignedCapital > 0 && (p.availableCapital <= 0 || p.utilizationPct >= 80);
  const rejections = data.rejections ?? [];
  const failedChecks = (rej: any) => (rej.checks ?? []).filter((c: any) => !c.ok);

  return (
    <div className={standalone ? "mx-auto max-w-7xl space-y-4" : "space-y-4"}>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            Capital Management <span className="text-muted-foreground">·</span> <span className="text-primary">Virtual Fund</span>
          </h1>
          <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
            Boss-assigned capital is the absolute maximum trading budget. Every order (paper, live, equity, F&amp;O, multi-leg, API, UI, agents, schedulers) passes the backend Capital Enforcement Engine with precise decimal arithmetic. No agent, MCP tool, Telegram command or admin override can exceed it.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-mono">PAPER · SIMULATED</Badge>
          {stateBadge(p)}
          <Badge variant="outline" className={l.liveEnabled ? "border-emerald-500/40 text-emerald-500" : "border-amber-500/40 text-amber-500"}>
            LIVE: {l.liveEnabled ? "ENABLED" : "DISABLED"}
          </Badge>
          <Badge variant="outline" className="border-sky-500/40 text-sky-500">Engine: {data.enforcement?.engine ?? "ACTIVE"}</Badge>
          <Button size="sm" variant="outline" onClick={load} disabled={busy}>Refresh</Button>
        </div>
      </div>

      {p.emergencyLocked && (
        <div className="rounded-lg border border-rose-500/50 bg-rose-500/10 p-3 text-sm text-rose-500">
          <b>EMERGENCY TRADING LOCK ENGAGED.</b> New entries are blocked for every path. Open pending orders were cancelled and their reservations released. Exits and position management remain allowed. Reason: {p.emergencyLockReason || "—"}
        </div>
      )}
      {lowAvailable && !p.emergencyLocked && (
        <div className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm text-amber-500">
          <b>LOW AVAILABLE CAPITAL.</b> Available {inr2(p.availableCapital)} of {inr2(p.assignedCapital)} ({p.utilizationPct.toFixed(2)}% utilised). New orders that do not fit will be rejected by the Capital Enforcement Engine.
        </div>
      )}
      {p.exposureUnverifiable && (
        <div className="rounded-lg border border-rose-500/50 bg-rose-500/10 p-3 text-sm text-rose-500">
          <b>EXPOSURE UNVERIFIABLE.</b> No labelled price for: {(p.unverifiedSymbols ?? []).join(", ")}. New entries fail closed until prices are verified.
        </div>
      )}

      {/* Budget hero */}
      <Card className="border-primary/30">
        <CardHeader className="pb-2">
          <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>Boss-Assigned Trading Budget — {data.paperAccount?.name ?? "Paper Account"}</span>
            <span className="font-mono text-lg">{inr2(p.assignedCapital)}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <UtilBar pct={p.utilizationPct} />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label="Assigned Capital" value={inr2(p.assignedCapital)} sub="Boss allocation (absolute maximum)" />
            <Stat label="Available Capital" value={inr2(p.availableCapital)} sub="Assigned + Realized − Reserved − Invested − Charges" tone={p.availableCapital <= 0 ? "text-rose-500" : "text-emerald-500"} />
            <Stat label="Reserved Capital" value={inr2(p.reservedCapital)} sub={`${p.reservationCount ?? 0} active reservation(s)`} />
            <Stat label="Invested Capital" value={inr2(p.investedCapital)} sub="Open positions at cost" />
            <Stat label="Trading Charges" value={inr2(p.charges)} sub="Brokerage + taxes + GST + stamp + statutory" />
            <Stat label="Realized P&L" value={inr2(p.realizedPnl)} tone={pnlCls(p.realizedPnl)} sub="Booked to ledger" />
            <Stat label="Unrealized P&L" value={inr2(p.unrealizedPnl)} tone={pnlCls(p.unrealizedPnl)} sub="Marked at labelled prices" />
            <Stat label="Remaining Budget" value={inr2(p.remainingBudget)} sub="= Available capital" />
            <Stat label="Current Gross Exposure" value={inr2(p.grossExposure)} sub="Positions marked + active reservation exposure" />
            <Stat label="Maximum Allowed Exposure" value={inr2(p.effectiveBudget ?? p.assignedCapital)} sub="Gross exposure may never exceed this" />
          </div>
          <div className="rounded-md border bg-muted/40 p-2 font-mono text-[11px] text-muted-foreground">
            {data.enforcement?.formula} · {data.enforcement?.liveFormula}
          </div>
          {(p.positions ?? []).length > 0 && (
            <div className="overflow-x-auto">
              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Open positions counted in invested capital</div>
              <Table>
                <TableHeader><TableRow><TableHead>Symbol</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Avg</TableHead><TableHead className="text-right">Last</TableHead><TableHead className="text-right">Value</TableHead><TableHead className="text-right">Unrealized</TableHead></TableRow></TableHeader>
                <TableBody>
                  {p.positions.map((pos: any) => (
                    <TableRow key={pos.instrumentId}>
                      <TableCell className="font-mono text-xs">{pos.symbol}</TableCell>
                      <TableCell className="text-right font-mono text-xs">{pos.qty}</TableCell>
                      <TableCell className="text-right font-mono text-xs">₹{Number(pos.avgPrice).toFixed(2)}</TableCell>
                      <TableCell className="text-right font-mono text-xs">₹{Number(pos.lastPrice).toFixed(2)}</TableCell>
                      <TableCell className="text-right font-mono text-xs">{inr2(Number(pos.value))}</TableCell>
                      <TableCell className={`text-right font-mono text-xs ${pnlCls(Number(pos.unrealized))}`}>{inr2(Number(pos.unrealized))}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Boss allocation controls */}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Boss fund controls <span className="ml-1 text-[10px] font-normal text-muted-foreground">owner-only · immutable audit trail</span></CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[140px] flex-1">
                <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Amount (₹)</div>
                <Input value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min={0} step="0.01" className="font-mono" />
              </div>
              <div className="min-w-[180px] flex-[2]">
                <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Reason / note (audited)</div>
                <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. December trading budget" />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => allocate("SET")}>Allocate Funds (Set)</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => allocate("INCREASE")}>Increase Allocation</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => allocate("DECREASE")}>Decrease Allocation</Button>
            </div>
            <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <input type="checkbox" checked={confirmDec} onChange={(e) => setConfirmDec(e.target.checked)} />
              I confirm the decrease. A decrease cannot go below committed capital (reserved + invested + charges − realized).
            </label>
            <p className="text-[11px] text-muted-foreground">
              No agent can call this. Risk Manager can only make limits stricter, never raise the budget. Boss can allocate funds, but cannot override the enforcement engine to place an over-budget order.
            </p>
          </CardContent>
        </Card>

        {/* Emergency lock */}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Emergency trading lock</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center gap-2">
              <Badge variant="outline" className={p.emergencyLocked ? "border-rose-500/40 text-rose-500" : "border-emerald-500/40 text-emerald-500"}>
                {p.emergencyLocked ? "LOCKED" : "UNLOCKED"}
              </Badge>
              <span className="text-[11px] text-muted-foreground">Engaging blocks all new entries and cancels open pending orders. Exits stay allowed.</span>
            </div>
            <Input value={lockReason} onChange={(e) => setLockReason(e.target.value)} placeholder="Lock reason" />
            <div className="flex flex-wrap gap-2">
              {!p.emergencyLocked ? (
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => lock(true)}>Engage Emergency Lock</Button>
              ) : (
                <Button size="sm" disabled={busy} onClick={() => lock(false)}>Release Emergency Lock</Button>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Live account */}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Live capital account <span className="ml-1 text-[10px] font-normal text-muted-foreground">separate ledger · disabled by default</span></CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="Live Assigned" value={inr2(l.assignedCapital)} />
              <Stat label="Live Available" value={inr2(l.availableCapital)} tone={l.availableCapital <= 0 ? "text-rose-500" : ""} />
              <Stat label="Broker Available" value={l.brokerAvailableCapital == null ? "UNVERIFIED" : inr2(l.brokerAvailableCapital)} sub={l.brokerFresh ? `verified ${fmt.ago(l.brokerVerifiedAt)}` : "not verified / stale"} />
              <Stat label="Effective Live Budget" value={l.effectiveBudget == null ? "BLOCKED" : inr2(l.effectiveBudget)} sub="MIN(Boss allocation, verified broker capital)" tone={l.effectiveBudget == null ? "text-rose-500" : ""} />
            </div>
            <div className="text-[11px] text-muted-foreground">
              Live orders fail closed when live trading is disabled or the broker balance is unavailable/stale. A larger broker balance never permits trading beyond the Boss allocation.
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-36">
                <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Broker available (₹)</div>
                <Input value={liveBroker} onChange={(e) => setLiveBroker(e.target.value)} type="number" min={0} step="0.01" className="font-mono" />
              </div>
              <div className="w-48">
                <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Source</div>
                <Input value={liveSource} onChange={(e) => setLiveSource(e.target.value)} />
              </div>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => liveAction("VERIFY_BROKER")}>Verify Broker Balance</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => liveAction("BROKER_UNAVAILABLE")}>Mark Unavailable</Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => allocateLive()}>Allocate Live Budget</Button>
              <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <input type="checkbox" checked={confirmLive} onChange={(e) => setConfirmLive(e.target.checked)} /> confirm live enable
              </label>
              {l.liveEnabled ? (
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => liveAction("DISABLE")}>Disable Live Trading</Button>
              ) : (
                <Button size="sm" variant="destructive" disabled={busy || !confirmLive} onClick={() => liveAction("ENABLE")}>Enable Live Trading</Button>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Enforcement summary */}
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Capital enforcement status</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-[11px]">
            <div className="flex items-center gap-2"><Badge variant="outline" className="border-emerald-500/40 text-emerald-500">BACKEND DETERMINISTIC</Badge><span className="text-muted-foreground">Decimal arithmetic · atomic reservations · fail closed</span></div>
            <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
              <li>Every order reserves exposure + charges + slippage atomically before it becomes live.</li>
              <li>Limits: Total Committed ≤ Assigned · Total Gross Exposure ≤ Assigned · Reserved + Invested + Charges − Realized ≤ Assigned · Available ≥ 0.</li>
              <li>Futures use full contract notional (margin is never exposure). Naked short options are rejected. Multi-leg uses the most conservative payoff loss.</li>
              <li>Pending orders are revalidated on fills and partial fills; cancel/expire releases the reservation.</li>
              <li>Direct API, MCP, Telegram and agent paths cannot bypass the engine. MCP is read-only.</li>
              <li>Paper uses virtual allocated capital; live uses MIN(Boss allocation, verified broker available capital).</li>
            </ul>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => api("/api/capital/reconcile", { method: "POST" }), "Reconciliation complete")}>Run Reconciliation</Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recent rejections - visible explanation */}
      {rejections.length > 0 && (
        <Card className="border-rose-500/30">
          <CardHeader className="pb-2"><CardTitle className="text-sm text-rose-500">Capital-limit rejections (latest {Math.min(5, rejections.length)})</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {rejections.slice(0, 5).map((r: any) => (
              <div key={r.id} className="rounded-md border border-rose-500/20 bg-rose-500/5 p-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="border-rose-500/40 font-mono text-[10px] text-rose-500">{r.code}</Badge>
                  <span className="font-mono">{r.scope}</span>
                  {r.symbol ? <span className="font-mono">{r.symbol} {r.side} {r.qty ?? ""} {r.instrumentClass ? `· ${r.instrumentClass}` : ""}</span> : null}
                  <span className="text-muted-foreground">{r.source ?? "—"} · {r.requestedBy ?? "—"} · {fmt.time(r.createdAt)}</span>
                </div>
                <div className="mt-1 text-muted-foreground">{r.detail}</div>
                {failedChecks(r).length > 0 && (
                  <ul className="mt-1 list-disc pl-4 text-[10px] text-rose-500/90">
                    {failedChecks(r).map((c: any) => <li key={c.name}><b>{c.name}</b>: {c.detail}</li>)}
                  </ul>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="overview">
        <TabsList className="flex flex-wrap">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="allocation">Allocation History</TabsTrigger>
          <TabsTrigger value="ledger">Transaction Ledger</TabsTrigger>
          <TabsTrigger value="reservations">Reservations &amp; Rejections</TabsTrigger>
          <TabsTrigger value="check">Pre-Trade Check (F&amp;O / Multi-leg)</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">How the budget is enforced</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs text-muted-foreground">
              <p><b className="text-foreground">Example.</b> Boss assigns ₹1,000. Existing positions ₹400, pending order reservations ₹200, accrued charges ₹20 → available ₹380. A new trade requiring ₹400 (exposure + charges + slippage) is rejected with <span className="font-mono">INSUFFICIENT_AVAILABLE_CAPITAL</span>. A ₹300 trade may proceed only if all other risk checks also pass.</p>
              <p><b className="text-foreground">Ledger chain.</b> ALLOCATION → RESERVE + APPROVAL → RELEASE (consumed by fill) + FILL + CHARGE → REALIZE on exit; RELEASE on cancel/expire. Every entry stores the resulting assigned/reserved/invested/charges/realized/available balances and is append-only.</p>
              <p><b className="text-foreground">Chief Trading Agent.</b> Receives assigned, available, reserved, invested, exposure, open positions, remaining risk allowance and estimated costs before generating candidates. If no trade fits: <span className="font-mono">WAIT — INSUFFICIENT ALLOCATED CAPITAL</span>.</p>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="allocation" className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Capital allocation history <span className="ml-1 text-[10px] font-normal text-muted-foreground">every allocation change, lock and broker verification</span></CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              {(data.allocationHistory ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">No allocation changes recorded yet.</p>
              ) : (
                <Table>
                  <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Type</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Assigned after</TableHead><TableHead className="text-right">Available after</TableHead><TableHead>Actor</TableHead><TableHead>Reason</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {data.allocationHistory.map((e: any) => (
                      <TableRow key={e.id}>
                        <TableCell className="whitespace-nowrap text-[11px]">{fmt.time(e.createdAt)}</TableCell>
                        <TableCell><TypeBadge type={e.type} /></TableCell>
                        <TableCell className={`text-right font-mono text-xs ${e.amount > 0 ? "text-emerald-500" : e.amount < 0 ? "text-amber-500" : ""}`}>{e.amount === 0 ? "—" : inr2(e.amount)}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{inr2(e.assignedAfter)}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{inr2(e.availableAfter)}</TableCell>
                        <TableCell className="font-mono text-[11px]">{e.actor}</TableCell>
                        <TableCell className="max-w-[280px] text-[11px] text-muted-foreground">{e.reason ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ledger" className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Transaction ledger <span className="ml-1 text-[10px] font-normal text-muted-foreground">append-only · trade reservations, fills, fees, releases, reconciliation</span></CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              {(data.ledger ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">Ledger is empty.</p>
              ) : (
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Seq</TableHead><TableHead>Time</TableHead><TableHead>Type</TableHead>
                    <TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Assigned</TableHead>
                    <TableHead className="text-right">Reserved</TableHead><TableHead className="text-right">Invested</TableHead>
                    <TableHead className="text-right">Charges</TableHead><TableHead className="text-right">Realized</TableHead>
                    <TableHead className="text-right">Available</TableHead><TableHead>Ref</TableHead><TableHead>Actor</TableHead><TableHead>Reason</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {data.ledger.map((e: any) => (
                      <TableRow key={e.id}>
                        <TableCell className="font-mono text-[11px]">{e.seq}</TableCell>
                        <TableCell className="whitespace-nowrap text-[11px]">{fmt.time(e.createdAt)}</TableCell>
                        <TableCell><TypeBadge type={e.type} /></TableCell>
                        <TableCell className="text-right font-mono text-xs">{e.amount === 0 ? "—" : inr2(e.amount)}</TableCell>
                        <TableCell className="text-right font-mono text-[11px]">{inr2(e.assignedAfter)}</TableCell>
                        <TableCell className="text-right font-mono text-[11px]">{inr2(e.reservedAfter)}</TableCell>
                        <TableCell className="text-right font-mono text-[11px]">{inr2(e.investedAfter)}</TableCell>
                        <TableCell className="text-right font-mono text-[11px]">{inr2(e.chargesAfter)}</TableCell>
                        <TableCell className={`text-right font-mono text-[11px] ${pnlCls(e.realizedAfter)}`}>{inr2(e.realizedAfter)}</TableCell>
                        <TableCell className="text-right font-mono text-[11px]">{inr2(e.availableAfter)}</TableCell>
                        <TableCell className="font-mono text-[10px] text-muted-foreground">{e.refType ? `${e.refType}:${String(e.refId ?? "").slice(-8)}` : "—"}</TableCell>
                        <TableCell className="font-mono text-[11px]">{e.actor}</TableCell>
                        <TableCell className="max-w-[260px] truncate text-[11px] text-muted-foreground" title={e.reason ?? ""}>{e.reason ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="reservations" className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Order capital reservations</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              {(data.reservations ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground">No reservations yet.</p>
              ) : (
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>Created</TableHead><TableHead>Symbol</TableHead><TableHead>Side</TableHead><TableHead>Class</TableHead>
                    <TableHead className="text-right">Qty / Filled</TableHead><TableHead className="text-right">Reserved</TableHead>
                    <TableHead className="text-right">Initial</TableHead><TableHead className="text-right">Exposure</TableHead>
                    <TableHead className="text-right">Max loss</TableHead><TableHead className="text-right">Charges</TableHead>
                    <TableHead className="text-right">Slippage</TableHead><TableHead>Status</TableHead><TableHead>Order</TableHead><TableHead>Reason</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {data.reservations.map((r: any) => (
                      <TableRow key={r.id}>
                        <TableCell className="whitespace-nowrap text-[11px]">{fmt.time(r.createdAt)}</TableCell>
                        <TableCell className="font-mono text-xs">{r.symbol}</TableCell>
                        <TableCell className="font-mono text-xs">{r.side}</TableCell>
                        <TableCell className="font-mono text-[10px]">{r.instrumentClass}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{r.filledQty}/{r.orderQty}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{inr2(r.reservedAmount)}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{inr2(r.initialReservedAmount)}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{inr2(r.exposureAmount)}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{inr2(r.maxLossAmount)}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{inr2(r.chargesEstimate)}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{inr2(r.slippageEstimate)}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className={r.status === "ACTIVE" ? "border-violet-500/40 text-violet-500" : r.status === "CONSUMED" ? "border-emerald-500/40 text-emerald-500" : "border-slate-500/40 text-slate-400"}>{r.status}</Badge>
                        </TableCell>
                        <TableCell className="font-mono text-[10px] text-muted-foreground">{String(r.orderId).slice(-8)}</TableCell>
                        <TableCell className="max-w-[220px] truncate text-[11px] text-muted-foreground" title={r.reason ?? ""}>{r.reason ?? "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Rejection audit trail</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              {rejections.length === 0 ? (
                <p className="text-xs text-muted-foreground">No rejections recorded.</p>
              ) : (
                <Table>
                  <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Code</TableHead><TableHead>Order</TableHead><TableHead>Requested by / source</TableHead><TableHead>Detail</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {rejections.map((r: any) => (
                      <TableRow key={r.id}>
                        <TableCell className="whitespace-nowrap text-[11px]">{fmt.time(r.createdAt)}</TableCell>
                        <TableCell><Badge variant="outline" className="border-rose-500/40 font-mono text-[10px] text-rose-500">{r.code}</Badge></TableCell>
                        <TableCell className="font-mono text-[11px]">{r.scope}{r.symbol ? ` · ${r.symbol} ${r.side} ${r.qty ?? ""}` : ""}{r.instrumentClass ? ` · ${r.instrumentClass}` : ""}</TableCell>
                        <TableCell className="font-mono text-[11px]">{r.requestedBy ?? "—"} / {r.source ?? "—"}</TableCell>
                        <TableCell className="max-w-[420px] text-[11px] text-muted-foreground">{r.detail}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="check" className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Dry-run pre-trade capital validation <span className="ml-1 text-[10px] font-normal text-muted-foreground">never places an order</span></CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-end gap-2">
                <div className="w-32"><div className="mb-1 text-[10px] uppercase text-muted-foreground">Class</div>
                  <select value={chkCls} onChange={(e) => setChkCls(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                    <option value="EQUITY">EQUITY</option><option value="FUTURE">FUTURE</option><option value="OPTION">OPTION</option><option value="MULTI_LEG">MULTI_LEG</option>
                  </select></div>
                <div className="w-32"><div className="mb-1 text-[10px] uppercase text-muted-foreground">Symbol</div><Input value={chkSymbol} onChange={(e) => setChkSymbol(e.target.value.toUpperCase())} className="font-mono" /></div>
                {chkCls !== "MULTI_LEG" && (
                  <>
                    <div className="w-24"><div className="mb-1 text-[10px] uppercase text-muted-foreground">Side</div>
                      <select value={chkSide} onChange={(e) => setChkSide(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm"><option>BUY</option><option>SELL</option></select></div>
                    <div className="w-24"><div className="mb-1 text-[10px] uppercase text-muted-foreground">{chkCls === "EQUITY" ? "Qty" : "Lots"}</div><Input value={chkQty} onChange={(e) => setChkQty(e.target.value)} type="number" min={1} className="font-mono" /></div>
                    <div className="w-28"><div className="mb-1 text-[10px] uppercase text-muted-foreground">{chkCls === "OPTION" ? "Premium" : "Price"}</div><Input value={chkPrice} onChange={(e) => setChkPrice(e.target.value)} type="number" min={0} step="0.01" className="font-mono" /></div>
                    {chkCls !== "EQUITY" && <div className="w-24"><div className="mb-1 text-[10px] uppercase text-muted-foreground">Lot size</div><Input value={chkLot} onChange={(e) => setChkLot(e.target.value)} type="number" min={1} className="font-mono" /></div>}
                    {chkCls === "OPTION" && <>
                      <div className="w-24"><div className="mb-1 text-[10px] uppercase text-muted-foreground">Option</div>
                        <select value={chkOption} onChange={(e) => setChkOption(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm"><option>CE</option><option>PE</option></select></div>
                      <div className="w-28"><div className="mb-1 text-[10px] uppercase text-muted-foreground">Strike</div><Input value={chkStrike} onChange={(e) => setChkStrike(e.target.value)} type="number" min={0} className="font-mono" /></div>
                    </>}
                    {chkCls === "EQUITY" && <div className="w-32"><div className="mb-1 text-[10px] uppercase text-muted-foreground">Stop (optional)</div><Input value={chkStop} onChange={(e) => setChkStop(e.target.value)} type="number" min={0} step="0.01" className="font-mono" /></div>}
                  </>
                )}
                <Button size="sm" disabled={busy} onClick={runCheck}>Run Capital Check</Button>
              </div>
              {chkCls === "MULTI_LEG" && (
                <div>
                  <div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Legs (JSON array: option CE|PE, side BUY|SELL, strike, premium, lots, lotSize?)</div>
                  <textarea value={chkLegs} onChange={(e) => setChkLegs(e.target.value)} rows={7} className="w-full rounded-md border bg-background p-2 font-mono text-xs" />
                </div>
              )}
              {chkResult && (
                <div className={`rounded-lg border p-3 text-xs ${chkResult.ok ? "border-emerald-500/40 bg-emerald-500/5" : "border-rose-500/40 bg-rose-500/5"}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" className={chkResult.ok ? "border-emerald-500/40 text-emerald-500" : "border-rose-500/40 text-rose-500"}>{chkResult.ok ? "CAPITAL APPROVED (dry run)" : `REJECTED: ${chkResult.code}`}</Badge>
                    {!chkResult.ok && <span className="text-rose-500">{chkResult.detail}</span>}
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <Stat label="Exposure" value={`₹${chkResult.computation?.exposure ?? "—"}`} />
                    <Stat label="Required capital" value={`₹${chkResult.computation?.required ?? "—"}`} />
                    <Stat label="Max loss incl. costs" value={`₹${chkResult.computation?.maxLossWithCosts ?? "—"}`} />
                    <Stat label="Charges + slippage" value={`₹${chkResult.computation?.chargesEstimate ?? "—"} + ₹${chkResult.computation?.slippageEstimate ?? "—"}`} />
                  </div>
                  {(chkResult.checks ?? []).length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {(chkResult.checks ?? []).map((c: any) => (
                        <li key={c.name} className={c.ok ? "text-emerald-500" : "text-rose-500"}>
                          <span className="font-mono">{c.ok ? "PASS" : "FAIL"}</span> <b>{c.name}</b>: {c.detail}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );

  async function allocateLive() {
    // Live allocation uses the same Boss-only allocation endpoint with scope LIVE.
    await run(async () => {
      const res = await api("/api/capital/allocate", {
        method: "POST",
        body: JSON.stringify({ scope: "LIVE", action: "SET", amount: Number(amount), reason: reason || "Boss live budget allocation" }),
      });
      return { detail: `LIVE assigned capital is now ${inr2(res.overview?.live?.assignedCapital)} (live trading stays ${res.overview?.live?.liveEnabled ? "enabled" : "disabled"} until explicitly enabled)` };
    }, "Live allocation updated");
  }
}
