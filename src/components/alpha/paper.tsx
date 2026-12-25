"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { api, fmt, NoticeBox, pnlCls, ResearchDisclaimer, SectionTitle, SimBadge } from "./shared";
import { LineChart } from "./price-chart";

/* ─────────────────────────── accounts ─────────────────────────── */

function AccountsTab({ onDone }: { onDone: () => void }) {
  const [accounts, setAccounts] = React.useState<any>(null);
  const [name, setName] = React.useState("");
  const [cap, setCap] = React.useState("100000");
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();

  const load = React.useCallback(async () => {
    try { setAccounts(await api("/api/paper/accounts")); } catch { /* backend unreachable */ }
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void load(); }) }, [load]);

  const create = async () => {
    setBusy(true);
    try {
      await api("/api/paper/accounts", { method: "POST", body: JSON.stringify({ name, initialCapital: Number(cap) }) });
      toast({ title: "Paper account created", description: `₹${cap} virtual capital (SIMULATED — no real money).` });
      setName(""); await load(); onDone();
    } catch (e: any) { toast({ title: "Error", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };
  const activate = async (id: string) => {
    setBusy(true);
    try {
      await api("/api/paper/accounts", { method: "PATCH", body: JSON.stringify({ id, action: "activate" }) });
      toast({ title: "Account activated", description: "Portfolio, orders and orders now operate on this account." });
      await load(); onDone();
    } catch (e: any) { toast({ title: "Error", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };
  const setCapital = async (id: string, current: number) => {
    const next = window.prompt("Set initial capital (₹). Historical performance records are preserved and the change is audited.", String(current));
    if (!next) return;
    setBusy(true);
    try {
      const res = await api("/api/paper/accounts", { method: "PATCH", body: JSON.stringify({ id, action: "set_capital", initialCapital: Number(next) }) });
      toast({ title: "Initial capital updated", description: `₹${res.before} → ₹${res.after} (audited; history preserved)` });
      await load(); onDone();
    } catch (e: any) { toast({ title: "Error", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      {accounts?.accounts?.length ? (
        <Card><CardContent className="pt-4">
          <Table>
            <TableHeader><TableRow><TableHead>Account</TableHead><TableHead className="text-right">Initial capital</TableHead><TableHead>Role</TableHead><TableHead>Active</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {accounts.accounts.map((a: any) => (
                <TableRow key={a.id}>
                  <TableCell className="font-medium">{a.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmt.inr(a.initialCapital)}</TableCell>
                  <TableCell className="text-xs">{a.isDefault ? <Badge variant="outline">default (legacy rows)</Badge> : null}</TableCell>
                  <TableCell>{a.id === accounts.activeId ? <Badge>ACTIVE</Badge> : ""}</TableCell>
                  <TableCell className="text-right space-x-2">
                    {a.id !== accounts.activeId && <Button size="sm" variant="outline" onClick={() => activate(a.id)} disabled={busy}>Activate</Button>}
                    <Button size="sm" variant="outline" onClick={() => setCapital(a.id, a.initialCapital)} disabled={busy}>Set capital</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent></Card>
      ) : null}
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Create a paper account</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Account name" className="w-56" />
          <Input value={cap} onChange={(e) => setCap(e.target.value)} type="number" min={1000} className="w-36" />
          <Button onClick={create} disabled={busy || !name || !(Number(cap) > 0)}>Create (virtual)</Button>
          <span className="text-xs text-muted-foreground">Example: ₹1,00,000 — enter the amount you want. No real money anywhere.</span>
        </CardContent>
      </Card>
      <NoticeBox>Initial capital is never silently overwritten: every change is audited and previous performance records stay attached to their account.</NoticeBox>
    </div>
  );
}

/* ─────────────────────────── advanced order ticket ─────────────────────────── */

function OrderTicket({ onDone }: { onDone: () => void }) {
  const [sym, setSym] = React.useState("");
  const [side, setSide] = React.useState("BUY");
  const [qty, setQty] = React.useState("10");
  const [type, setType] = React.useState("MARKET");
  const [limit, setLimit] = React.useState("");
  const [trigger, setTrigger] = React.useState("");
  const [sl, setSl] = React.useState("");
  const [target, setTarget] = React.useState("");
  const [validity, setValidity] = React.useState("DAY");
  const [trailKind, setTrailKind] = React.useState("");
  const [trailVal, setTrailVal] = React.useState("2.0");
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();

  const place = async () => {
    setBusy(true);
    try {
      const body: any = {
        symbol: sym, side, qty: Number(qty), orderType: type, validity,
        limitPrice: limit ? Number(limit) : undefined,
        triggerPrice: trigger ? Number(trigger) : undefined,
        stopLossPrice: sl ? Number(sl) : undefined,
        targetPrice: target ? Number(target) : undefined,
      };
      if (trailKind) body.trailConfig = { kind: trailKind, value: Number(trailVal) };
      const res = await api("/api/paper/orders", { method: "POST", body: JSON.stringify(body) });
      if (res.fill) {
        toast({ title: "SIMULATED fill", description: `${sym} ${side} ${res.fill.filled_qty ?? qty} @ ₹${res.fill.fill_price} (slip ₹${res.fill.slippage_rs})` });
      } else {
        toast({ title: `${type} order OPEN`, description: `${side} ${qty} × ${sym} — pending order created (validity ${validity}).` });
      }
      setSym(""); setLimit(""); setTrigger(""); setSl(""); setTarget(""); setTrailKind("");
      onDone();
    } catch (e: any) {
      const capitalBlocked = e.code === "CAPITAL_BLOCKED";
      toast({
        title: capitalBlocked ? "CAPITAL LIMIT — order rejected" : `Blocked: ${e.code ?? "ERROR"}`,
        description: capitalBlocked ? `The backend Capital Enforcement Engine rejected this order: ${e.message}` : e.message,
        variant: "destructive" as any,
      });
    }
    setBusy(false);
  };
  const needsLimit = type === "LIMIT" || type === "SL";
  const needsTrigger = type === "SL" || type === "SL_M" || type === "TARGET";

  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">Advanced order ticket (simulated — risk + budget gated)</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input value={sym} onChange={(e) => setSym(e.target.value.toUpperCase())} placeholder="SYMBOL" className="w-36 font-mono" />
          <select value={side} onChange={(e) => setSide(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm"><option>BUY</option><option>SELL</option></select>
          <Input value={qty} onChange={(e) => setQty(e.target.value)} type="number" min={1} className="w-24" />
          <select value={type} onChange={(e) => setType(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="MARKET">MARKET</option><option value="LIMIT">LIMIT</option><option value="SL">SL (stop-limit)</option><option value="SL_M">SL-M (stop-market)</option><option value="TARGET">TARGET</option>
          </select>
          <select value={validity} onChange={(e) => setValidity(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="DAY">DAY</option><option value="GTC">GTC</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {needsLimit && <Input value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="Limit ₹" type="number" className="w-32" />}
          {needsTrigger && <Input value={trigger} onChange={(e) => setTrigger(e.target.value)} placeholder="Trigger ₹" type="number" className="w-32" />}
          <Input value={sl} onChange={(e) => setSl(e.target.value)} placeholder="Stop-loss ₹ (opt)" type="number" className="w-40" />
          <Input value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Target ₹ (opt)" type="number" className="w-40" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={trailKind} onChange={(e) => setTrailKind(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="">No trailing stop</option>
            <option value="FIXED_PCT">Trailing: fixed %</option>
            <option value="ATR">Trailing: ATR ×</option>
            <option value="SWING">Trailing: swing (N bars)</option>
            <option value="BREAK_EVEN">Trailing: break-even arm</option>
          </select>
          {trailKind && <Input value={trailVal} onChange={(e) => setTrailVal(e.target.value)} type="number" className="w-24" title={trailKind === "SWING" ? "lookback bars" : trailKind === "BREAK_EVEN" ? "arm % progress" : "pct / multiplier"} />}
          <span className="text-xs text-muted-foreground">Trailing stops advance only from CLOSED bars (no look-ahead) and only in the position&apos;s favour.</span>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={place} disabled={busy || !sym || !(Number(qty) > 0)}>Place order (SIMULATED)</Button>
          <span className="text-xs text-muted-foreground">
            Entries pass the deterministic risk engine + owner budget gate. Exits (opposite side of an open position) skip entry gates.
          </span>
        </div>
        <NoticeBox kind="warn">
          Gap-through-stop honesty: if a bar OPENS beyond your stop, the simulated fill is the OPEN (worse), never the stop price. Pending orders freeze when labeled prices go stale, and DAY orders expire at the 15:30 IST close.
        </NoticeBox>
      </CardContent>
    </Card>
  );
}

/* ─────────────────────────── risk monitor ─────────────────────────── */

function RiskMonitorTab() {
  const [data, setData] = React.useState<any>(null);
  const load = React.useCallback(async () => {
    try { setData(await api("/api/paper/risk-monitor")); } catch { /* unreachable */ }
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void load(); }); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  const proc = async () => {
    try {
      const res = await api("/api/paper/orders/process", { method: "POST" });
      const bits = [`checked ${res.checked}`, `filled ${res.filled.length}`, `partial ${res.partial.length}`, `exited ${res.exits.length}`, `expired ${res.expired}`];
      if (res.skippedStale?.length) bits.push(`stale-skipped ${res.skippedStale.length}`);
      window.alert(`Paper tick done: ${bits.join(", ")}`);
      await load();
    } catch (e: any) { window.alert(`Error: ${e.message}`); }
  };

  if (!data) return <NoticeBox>Loading risk monitor…</NoticeBox>;
  const lim = data.limits;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Card className="p-4"><div className="text-xs text-muted-foreground">Equity / Capital</div><div className="text-lg font-semibold tabular-nums">{fmt.inr(data.account?.equity)}</div><div className="text-xs text-muted-foreground">{data.account?.name} · {fmt.inr(data.account?.capital)}</div></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">Daily loss budget used</div><div className={`text-lg font-semibold tabular-nums ${lim.dailyLossUsed < 0 ? "text-rose-600" : ""}`}>{fmt.inr(lim.dailyLossUsed)} <span className="text-xs font-normal text-muted-foreground">/ -{fmt.inr(Math.abs(data.account?.equity ?? 0) * lim.dailyLossLimitPct / 100, 0)} ({lim.dailyLossLimitPct}%)</span></div></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">Consecutive losing</div><div className="text-lg font-semibold tabular-nums">{lim.consecutiveLossDays} days · {lim.consecutiveLossTrades} trades</div><div className="text-xs text-muted-foreground">streak halts at limit</div></Card>
        <Card className="p-4"><div className="text-xs text-muted-foreground">System state</div><div className={`text-lg font-semibold ${lim.killSwitch ? "text-rose-600" : "text-emerald-600"}`}>{lim.killSwitch ? "KILL SWITCH" : lim.tradingEnabled ? "TRADING" : "PAUSED"}</div><div className="text-xs text-muted-foreground">{lim.openPositions}/{lim.maxOpenPositions} positions</div></Card>
      </div>

      {data.positions?.length ? (
        <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Stop-loss / target / trailing monitor</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow><TableHead>Symbol</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Avg</TableHead><TableHead className="text-right">Last</TableHead><TableHead className="text-right">Stop</TableHead><TableHead className="text-right">Stop dist</TableHead><TableHead>Trail</TableHead><TableHead className="text-right">Next target</TableHead><TableHead className="text-right">Risk ₹</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.positions.map((p: any) => (
                  <TableRow key={p.symbol}>
                    <TableCell className="font-medium">{p.symbol}<div className="text-[10px] text-muted-foreground">{p.sector}</div></TableCell>
                    <TableCell className="text-right tabular-nums">{p.netQty}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.inr(p.avgPrice, 2)}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.last != null ? fmt.inr(p.last, 2) : <Badge variant="outline" className="text-[9px]">NO DATA</Badge>}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.stop ? fmt.inr(p.stop, 2) : "—"}<div className="text-[9px] text-muted-foreground">{p.stopKind}</div></TableCell>
                    <TableCell className={`text-right tabular-nums ${p.stopDistPct != null && p.stopDistPct < 1 ? "text-rose-600 font-semibold" : ""}`}>{p.stopDistPct != null ? `${p.stopDistPct}%` : "—"}</TableCell>
                    <TableCell className="text-xs">{p.trail ? `${p.trail.config.kind}${p.trail.config.value != null ? ` (${p.trail.config.value})` : ""}` : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums text-xs">{p.nextTarget ? `${fmt.inr(p.nextTarget.price, 0)} (${p.nextTarget.distPct}%)` : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.riskAmount ? fmt.inr(p.riskAmount, 0) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="mt-3"><Button size="sm" variant="outline" onClick={proc}>Run paper tick now (process pending orders + exits)</Button></div>
          </CardContent>
        </Card>
      ) : <NoticeBox>No open positions to monitor.</NoticeBox>}
      <NoticeBox>{data.note}</NoticeBox>
    </div>
  );
}

/* ─────────────────────────── loss forensics ─────────────────────────── */

function ForensicsTab() {
  const [win, setWin] = React.useState("all");
  const [data, setData] = React.useState<any>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const load = React.useCallback(async (w: string) => {
    setErr(null); setData(null);
    try { setData(await api(`/api/paper/forensics?window=${w}`)); }
    catch (e: any) { setErr(e.message ?? "unavailable"); }
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void load(win); }); }, [load, win]);

  return (
    <div className="space-y-4">
      <div className="flex gap-2 items-center">
        <select value={win} onChange={(e) => setWin(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
          <option value="all">All time</option><option value="day">Today</option><option value="week">This week</option><option value="month">This month</option>
        </select>
        <span className="text-xs text-muted-foreground">Deterministic classification from exit reasons + forensic reports — no LLM invents causes.</span>
      </div>
      {err && <NoticeBox kind="warn">{err}</NoticeBox>}
      {data && (
        <>
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
            <Card className="p-4"><div className="text-xs text-muted-foreground">Trades / Win rate</div><div className="text-lg font-semibold tabular-nums">{data.totals.trades} · {data.totals.winRate}%</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Net P&L</div><div className={`text-lg font-semibold tabular-nums ${pnlCls(data.totals.netPnl)}`}>{fmt.inr(data.totals.netPnl)}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Charges (est.)</div><div className="text-lg font-semibold tabular-nums">{fmt.inr(data.totals.totalCharges, 0)}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Slippage (est.)</div><div className="text-lg font-semibold tabular-nums">{fmt.inr(data.totals.totalSlippage, 0)}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Worst trade</div><div className="text-lg font-semibold tabular-nums text-rose-600">{data.totals.worstTrade ? fmt.inr(data.totals.worstTrade.pnl, 0) : "—"}</div><div className="text-xs text-muted-foreground">{data.totals.worstTrade?.symbol} ({data.totals.worstTrade?.reason})</div></Card>
          </div>
          {Object.keys(data.lossClasses).length > 0 && (
            <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Loss classification ({Object.values(data.lossClasses as Record<string, number>).reduce((a, b) => a + b, 0)} losing trades)</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {data.recurring.map((r: any) => (
                  <div key={r.class} className="flex gap-3 items-start border-b pb-2 last:border-0">
                    <Badge variant="outline" className="mt-0.5 shrink-0">{r.class} × {r.count}</Badge>
                    <span className="text-sm text-muted-foreground">{r.guidance}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
          <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Losing trades (latest 100)</CardTitle></CardHeader>
            <CardContent>
              <Table>
                <TableHeader><TableRow><TableHead>Closed</TableHead><TableHead>Symbol</TableHead><TableHead className="text-right">P&L</TableHead><TableHead>Reason</TableHead><TableHead>Class</TableHead><TableHead>Thesis</TableHead></TableRow></TableHeader>
                <TableBody>
                  {data.losses.map((l: any) => (
                    <TableRow key={l.id}>
                      <TableCell className="text-xs">{fmt.time(l.exitAt)}</TableCell>
                      <TableCell className="font-medium">{l.symbol}</TableCell>
                      <TableCell className="text-right tabular-nums text-rose-600">{fmt.inr(l.pnl, 0)}</TableCell>
                      <TableCell><Badge variant="outline" className="text-[10px]">{l.exitReason}</Badge></TableCell>
                      <TableCell className="text-xs">{l.lossClass}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{l.thesisCheck ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                  {!data.losses.length && <TableRow><TableCell colSpan={6} className="text-center text-sm text-muted-foreground py-6">No losing trades in this window.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <NoticeBox>
            <b>Guardrails:</b> AI agents can never increase risk or change strategies after losses — strategy modifications require backtesting evidence and owner approval.
            {data.winnerStrengths?.n > 0 && <> Winners analysed too: {data.winnerStrengths.n} trades, ₹{data.winnerStrengths.totalPnl} net, best {data.winnerStrengths.bestSymbol ?? "—"}.</>}
          </NoticeBox>
        </>
      )}
    </div>
  );
}

/* ─────────────────────────── strategy lab ─────────────────────────── */

function StrategyLabTab() {
  const [symbol, setSymbol] = React.useState("RELIANCE");
  const [strategy, setStrategy] = React.useState("SMA_CROSS");
  const [capital, setCapital] = React.useState("100000");
  const [data, setData] = React.useState<any>(null);
  const [busy, setBusy] = React.useState(false);
  const [runs, setRuns] = React.useState<any>(null);
  const { toast } = useToast();
  const loadRuns = React.useCallback(async () => {
    try { setRuns(await api("/api/backtest")); } catch { /* unreachable */ }
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void loadRuns(); }) }, [loadRuns]);

  const run = async () => {
    setBusy(true);
    try {
      const res = await api("/api/backtest", { method: "POST", body: JSON.stringify({ symbol, strategy, capital: Number(capital) }) });
      setData(res.result);
      toast({ title: "Backtest complete", description: `OOS return ${res.result.test?.net_return_pct}% vs buy&hold ${res.result.buy_hold_test_pct}% → ${res.run.verdict}` });
      await loadRuns();
    } catch (e: any) { toast({ title: `Backtest failed: ${e.code ?? "ERROR"}`, description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Strategy backtest (no look-ahead · next-bar execution · date-aware charges · spread slippage)</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} placeholder="SYMBOL" className="w-36 font-mono" />
          <select value={strategy} onChange={(e) => setStrategy(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="SMA_CROSS">SMA cross</option><option value="RSI_REVERSION">RSI reversion</option><option value="BREAKOUT_20">Donchian breakout</option><option value="SUPERTREND">Supertrend</option>
          </select>
          <Input value={capital} onChange={(e) => setCapital(e.target.value)} type="number" className="w-32" />
          <Button onClick={run} disabled={busy}>Run backtest</Button>
        </CardContent>
      </Card>
      {data && (
        <>
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            <Card className="p-4"><div className="text-xs text-muted-foreground">Out-of-sample return</div><div className={`text-xl font-semibold tabular-nums ${pnlCls(data.test?.net_return_pct)}`}>{fmt.num(data.test?.net_return_pct, 2)}%</div><div className="text-xs text-muted-foreground">buy&amp;hold {fmt.num(data.buy_hold_test_pct, 2)}%</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">OOS trades / win rate</div><div className="text-xl font-semibold tabular-nums">{data.test?.n_trades} · {fmt.num(data.test?.win_rate_pct, 1)}%</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Max drawdown</div><div className="text-xl font-semibold tabular-nums text-rose-600">{fmt.num(data.test?.max_drawdown_pct, 2)}%</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Charges + slippage</div><div className="text-xl font-semibold tabular-nums">{fmt.inr(data.charges_total, 0)} + {fmt.inr(data.slippage_total, 0)}</div></Card>
          </div>
          <Card><CardContent className="pt-4 space-y-1 text-xs text-muted-foreground">
            <div>Train: {JSON.stringify(data.train)}</div>
            <div>Test: {JSON.stringify(data.test)}</div>
            <div>Folds (walk-forward): {data.folds?.map((f: any) => `#${f.fold} ${f.net_return_pct}%`).join(" · ")}</div>
            <div>Source: {data.dataSource} · malformed bars dropped: {data.bars_dropped_malformed}</div>
          </CardContent></Card>
          {data.equityCurve?.length > 2 && (
            <Card><CardHeader className="pb-2"><CardTitle className="text-sm">OOS equity curve (SIMULATED)</CardTitle></CardHeader>
              <CardContent><LineChart points={data.equityCurve.map((p: any) => ({ ts: p.ts, value: p.equity }))} title="Out-of-sample simulated equity" /></CardContent>
            </Card>
          )}
          <NoticeBox kind="warn">{data.note}</NoticeBox>
        </>
      )}
      {runs?.runs?.length ? (
        <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Recent backtest runs</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Strategy</TableHead><TableHead>Symbol</TableHead><TableHead>Source</TableHead><TableHead className="text-right">OOS ret</TableHead><TableHead>Verdict</TableHead></TableRow></TableHeader>
              <TableBody>
                {runs.runs.slice(0, 8).map((r: any) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-xs">{fmt.time(r.createdAt)}</TableCell>
                    <TableCell>{r.strategy}</TableCell>
                    <TableCell className="font-medium">{r.symbol}</TableCell>
                    <TableCell className="text-xs">{r.dataSource}</TableCell>
                    <TableCell className={`text-right tabular-nums ${pnlCls(r.test?.net_return_pct ?? 0)}`}>{fmt.num(r.test?.net_return_pct, 2)}%</TableCell>
                    <TableCell><Badge variant="outline" className="text-[10px]">{r.verdict}</Badge></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

/* ─────────────────────────── data status ─────────────────────────── */

function DataStatusTab() {
  const [mcp, setMcp] = React.useState<any>(null);
  const [result, setResult] = React.useState<any>(null);
  const [tool, setTool] = React.useState("get_provider_status");
  const [argSym, setArgSym] = React.useState("RELIANCE");
  React.useEffect(() => {
    api("/api/mcp/market-data").then(setMcp).catch(() => {});
  }, []);
  const invoke = async () => {
    try {
      const args: any = {};
      if (["get_quote", "get_ohlc", "get_indicators", "get_company_profile", "compare_data_sources", "get_option_chain", "get_historical_data"].includes(tool)) args.symbol = argSym;
      const res = await api("/api/mcp/market-data", { method: "POST", body: JSON.stringify({ tool, args }) });
      setResult(res);
    } catch (e: any) { setResult({ ok: false, error: { code: "ERROR", message: e.message } }); }
  };
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Universal Market Data MCP — tool console (read-only)</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <select value={tool} onChange={(e) => setTool(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
              {(mcp?.tools ?? []).map((t: any) => <option key={t.name} value={t.name}>{t.name}</option>)}
              {!mcp && <option>loading…</option>}
            </select>
            <Input value={argSym} onChange={(e) => setArgSym(e.target.value.toUpperCase())} placeholder="SYMBOL (where applicable)" className="w-40 font-mono" />
            <Button size="sm" variant="outline" onClick={invoke}>Invoke</Button>
          </div>
          <div className="text-xs text-muted-foreground">All departments consume market data ONLY through these tools — provenance, freshness and honest-unavailable semantics are enforced in one place.</div>
          {result && (
            <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-muted p-3 text-[11px] leading-snug">{JSON.stringify(result, null, 2)}</pre>
          )}
        </CardContent>
      </Card>
      <NoticeBox>
        Labels used everywhere: OFFICIAL / AUTHORIZED / UNOFFICIAL / EXPERIMENTAL / DELAYED / HISTORICAL / STALE / MOCK / UNVERIFIED / RESTRICTED. Yahoo-derived data is UNOFFICIAL — informational only, never an order input. Environment variable presence is NOT connectivity: providers need a real probe.
      </NoticeBox>
    </div>
  );
}

/* ─────────────────────────── main ─────────────────────────── */

export function PaperTrading({ refreshKey }: { refreshKey: number }) {
  const [portfolio, setPortfolio] = React.useState<any>(null);
  const [orders, setOrders] = React.useState<any>(null);
  const [journal, setJournal] = React.useState<any>(null);
  const [error, setError] = React.useState<Error | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [closeSym, setCloseSym] = React.useState("");
  const { toast } = useToast();

  const load = React.useCallback(async () => {
    const results = await Promise.allSettled([
      api("/api/paper/portfolio"), api("/api/paper/orders"), api("/api/paper/journal"),
    ]);
    const [p, o, j] = results;
    if (p.status === "fulfilled") setPortfolio(p.value);
    if (o.status === "fulfilled") setOrders(o.value);
    if (j.status === "fulfilled") setJournal(j.value);
    if (results.every((r) => r.status === "rejected")) setError(new Error("Paper-trading backend unreachable"));
    else setError(null);
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void load(); }); }, [load, refreshKey]);

  const evaluateTriggers = async () => {
    setBusy(true);
    try {
      const res = await api("/api/paper/orders/process", { method: "POST" });
      toast({ title: "Paper tick processed", description: `filled ${res.filled.length}, partial ${res.partial.length}, exits ${res.exits.length}, expired ${res.expired}, stale-skipped ${res.skippedStale.length}` });
      await load();
    } catch (e: any) { toast({ title: "Error", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };

  const close = async () => {
    setBusy(true);
    try {
      const res = await api("/api/paper/positions", { method: "POST", body: JSON.stringify({ symbol: closeSym, reason: "MANUAL" }) });
      toast({ title: "Position closed (SIMULATED)", description: `Net P&L ₹${res.trade.pnl} (charges ₹${res.trade.charges})` + (res.forensics ? " · forensic report generated" : "") });
      await load();
    } catch (e: any) { toast({ title: "Error", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };

  if (error) return <div className="space-y-4"><SectionTitle title="Paper Trading Office" /><NoticeBox kind="warn">{error.message}</NoticeBox></div>;
  const acct = portfolio?.account;

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Paper Trading Office"
        subtitle="Virtual accounts, advanced order lifecycle (LIMIT / SL / SL-M / TARGET / trailing / partials), statutory charge estimates, risk + loss forensics and strategy backtests. Every fill is SIMULATED against labeled data — never a broker execution (live trading is hard-disabled in code)."
        right={<div className="flex gap-2 items-center"><SimBadge /><Button variant="outline" size="sm" onClick={evaluateTriggers} disabled={busy}>Run paper tick</Button></div>}
      />

      <Tabs defaultValue="portfolio">
        <TabsList className="flex flex-wrap">
          <TabsTrigger value="portfolio">Portfolio</TabsTrigger>
          <TabsTrigger value="orders">Orders &amp; Ticket</TabsTrigger>
          <TabsTrigger value="risk">Risk Monitor</TabsTrigger>
          <TabsTrigger value="journal">Trade Journal</TabsTrigger>
          <TabsTrigger value="forensics">Loss Forensics</TabsTrigger>
          <TabsTrigger value="lab">Strategy Lab</TabsTrigger>
          <TabsTrigger value="accounts">Accounts</TabsTrigger>
          <TabsTrigger value="data">Data Status</TabsTrigger>
        </TabsList>

        <TabsContent value="portfolio" className="mt-3 space-y-4">
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            <Card className="p-4"><div className="text-xs text-muted-foreground">Equity (SIMULATED)</div><div className="text-xl font-semibold tabular-nums">{fmt.inr(acct?.equity)}</div><div className="text-xs text-muted-foreground">{acct?.accountName ?? "Account"} · capital {fmt.inr(acct?.capital)}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Unrealized P&amp;L</div><div className={`text-xl font-semibold tabular-nums ${pnlCls(acct?.unrealizedPnl ?? 0)}`}>{fmt.inr(acct?.unrealizedPnl)}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Realized to date</div><div className={`text-xl font-semibold tabular-nums ${pnlCls(acct?.realizedToDate ?? 0)}`}>{fmt.inr(acct?.realizedToDate)}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Today / Week</div><div className={`text-xl font-semibold tabular-nums ${pnlCls(acct?.todayPnl ?? 0)}`}>{fmt.inr(acct?.todayPnl)}</div><div className={`text-xs ${pnlCls(acct?.weekPnl ?? 0)}`}>Week {fmt.inr(acct?.weekPnl)}</div></Card>
          </div>

          {portfolio?.positions?.length ? (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Open positions</CardTitle></CardHeader>
              <CardContent>
                <Table>
                  <TableHeader><TableRow><TableHead>Symbol</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Avg</TableHead><TableHead className="text-right">Last</TableHead><TableHead className="text-right">MV</TableHead><TableHead className="text-right">Unrealized</TableHead><TableHead>Src</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {portfolio.positions.map((p: any) => (
                      <TableRow key={p.symbol}>
                        <TableCell className="font-medium">{p.symbol}</TableCell>
                        <TableCell className="text-right tabular-nums">{p.qty}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.inr(p.avgPrice, 2)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.inr(p.last, 2)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.inr(p.marketValue)}</TableCell>
                        <TableCell className={`text-right tabular-nums ${pnlCls(p.unrealizedPnl)}`}>{fmt.inr(p.unrealizedPnl)}</TableCell>
                        <TableCell><Badge variant="outline" className="text-[10px]">{p.priceSource}</Badge></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <div className="mt-3 flex items-center gap-2">
                  <Input value={closeSym} onChange={(e) => setCloseSym(e.target.value.toUpperCase())} placeholder="SYMBOL to close" className="w-44 font-mono" />
                  <Button size="sm" variant="outline" onClick={close} disabled={busy || !closeSym}>Close position (market, simulated)</Button>
                </div>
              </CardContent>
            </Card>
          ) : <NoticeBox>No open positions on the active account. Use the order ticket or approve a recommendation.</NoticeBox>}

          {portfolio?.equityCurve?.length > 1 && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Equity curve (snapshots)</CardTitle></CardHeader>
              <CardContent><LineChart points={portfolio.equityCurve.map((s: any) => ({ ts: s.ts, value: s.totalValue }))} title="SIMULATED account value over time" /></CardContent>
            </Card>
          )}
          {acct?.priceUnavailable?.length ? <NoticeBox kind="warn">DATA UNAVAILABLE for: {acct.priceUnavailable.join(", ")} — those positions are excluded from valuation (no invented prices).</NoticeBox> : null}
        </TabsContent>

        <TabsContent value="orders" className="mt-3 space-y-4">
          <OrderTicket onDone={load} />
          <Card><CardContent className="pt-4">
            <Table>
              <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Symbol</TableHead><TableHead>Side</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Fill</TableHead><TableHead className="text-right">Ref</TableHead><TableHead>Type</TableHead><TableHead>Validity</TableHead><TableHead>Status</TableHead><TableHead>Lifecycle</TableHead></TableRow></TableHeader>
              <TableBody>
                {orders?.orders?.map((o: any) => (
                  <TableRow key={o.id}>
                    <TableCell className="text-xs">{fmt.time(o.filledAt ?? o.placedAt)}</TableCell>
                    <TableCell className="font-medium">{o.symbol}</TableCell>
                    <TableCell><Badge variant="outline" className={`text-[10px] ${o.side === "BUY" ? "text-emerald-600" : "text-rose-600"}`}>{o.side}</Badge></TableCell>
                    <TableCell className="text-right tabular-nums">{o.filledQty ? `${o.filledQty}/${o.qty}` : o.qty}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.inr(o.fillPrice, 2)}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{fmt.inr(o.refPrice, 2)} <Badge variant="outline" className="text-[9px]">{o.refPriceSource}</Badge></TableCell>
                    <TableCell className="text-xs">{o.orderType}</TableCell>
                    <TableCell className="text-xs">{o.validity}</TableCell>
                    <TableCell><Badge variant="outline" className="text-[10px]">{o.status.replace(/_/g, " ")}</Badge></TableCell>
                    <TableCell className="text-[10px] text-muted-foreground max-w-56 truncate" title={(o.statusHistory ?? []).map((h: any) => `${h.status}: ${h.detail}`).join(" → ")}>{(o.statusHistory ?? []).map((h: any) => h.status).join(" → ")}</TableCell>
                  </TableRow>
                ))}
                {!orders?.orders?.length && <TableRow><TableCell colSpan={10} className="text-center text-sm text-muted-foreground py-6">No orders yet.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent></Card>
          <NoticeBox>Every order carries a complete lifecycle record (status history). Pending orders can be modified (PATCH) or cancelled (DELETE) via the API; the scheduler processes them every 60s during market hours and settles them post-close.</NoticeBox>
        </TabsContent>

        <TabsContent value="risk" className="mt-3"><RiskMonitorTab /></TabsContent>

        <TabsContent value="journal" className="mt-3 space-y-4">
          {journal?.stats && (
            <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
              <Card className="p-4"><div className="text-xs text-muted-foreground">Closed trades</div><div className="text-xl font-semibold tabular-nums">{journal.stats.total}</div><div className="text-xs text-muted-foreground">Win rate {fmt.num(journal.stats.winRate, 1)}%</div></Card>
              <Card className="p-4"><div className="text-xs text-muted-foreground">Net P&amp;L (after charges)</div><div className={`text-xl font-semibold tabular-nums ${pnlCls(journal.stats.netPnl)}`}>{fmt.inr(journal.stats.netPnl)}</div></Card>
              <Card className="p-4"><div className="text-xs text-muted-foreground">Profit factor</div><div className="text-xl font-semibold tabular-nums">{fmt.num(journal.stats.profitFactor)}</div></Card>
              <Card className="p-4"><div className="text-xs text-muted-foreground">Total charges (est.)</div><div className="text-xl font-semibold tabular-nums">{fmt.inr(journal.stats.totalCharges, 2)}</div></Card>
            </div>
          )}
          <Card><CardContent className="pt-4">
            <Table>
              <TableHeader><TableRow><TableHead>Closed</TableHead><TableHead>Symbol</TableHead><TableHead>Dir</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Entry</TableHead><TableHead className="text-right">Exit</TableHead><TableHead className="text-right">Net P&amp;L</TableHead><TableHead>Reason</TableHead><TableHead>Forensics</TableHead></TableRow></TableHeader>
              <TableBody>
                {journal?.journal?.map((t: any) => (
                  <TableRow key={t.id}>
                    <TableCell className="text-xs">{fmt.time(t.exitAt)}</TableCell>
                    <TableCell className="font-medium">{t.symbol}</TableCell>
                    <TableCell className="text-xs">{t.side}</TableCell>
                    <TableCell className="text-right tabular-nums">{t.qty}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.inr(t.entryPrice, 2)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.inr(t.exitPrice, 2)}</TableCell>
                    <TableCell className={`text-right tabular-nums ${pnlCls(t.pnl)}`}>{fmt.inr(t.pnl, 2)}</TableCell>
                    <TableCell><Badge variant="outline" className="text-[10px]">{t.exitReason}</Badge></TableCell>
                    <TableCell className="text-[10px] text-muted-foreground">{t.forensics ? `thesis ${t.forensics.thesis_check ?? "—"}` : "—"}</TableCell>
                  </TableRow>
                ))}
                {!journal?.journal?.length && <TableRow><TableCell colSpan={9} className="text-center text-sm text-muted-foreground py-6">No closed trades yet.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="forensics" className="mt-3"><ForensicsTab /></TabsContent>
        <TabsContent value="lab" className="mt-3"><StrategyLabTab /></TabsContent>
        <TabsContent value="accounts" className="mt-3"><AccountsTab onDone={load} /></TabsContent>
        <TabsContent value="data" className="mt-3"><DataStatusTab /></TabsContent>
      </Tabs>

      <ResearchDisclaimer />
    </div>
  );
}
