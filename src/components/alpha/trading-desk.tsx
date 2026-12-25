"use client";

/**
 * SENIOR TRADER TRADING DESK — the decision-engine workbench.
 *
 * Tabs: Decision | Checklist | Sizing | Trade Mgmt | Review | Exposure | Alerts | F&O
 *
 * Every number on this screen comes from the backend decision engine
 * (`/api/decision/*`, `/api/trades`, `/api/review`, `/api/risk/exposure`,
 * `/api/risk/alerts`, `/api/fno/analyze`) — no static demo values. Paper-mode
 * badges are shown wherever fills are simulated.
 */
import * as React from "react";
import { motion } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  api, fmt, EASE_OUT, Kpi, SectionTitle, NoticeBox, Loading, ErrorNote,
  VerdictBadge, SimBadge, Meter, pnlCls,
} from "./shared";
import {
  BrainCircuit, ClipboardCheck, Calculator, Gauge, BookOpenCheck, Layers,
  ShieldAlert, TrendingUp, StopCircle, Target, History, RefreshCw, Crosshair,
} from "lucide-react";

type Any = Record<string, any>;

/* ─────────────────────────── decision tab ─────────────────────────── */

function DecisionTab({ onDecision }: { onDecision?: (d: Any) => void }) {
  const [symbol, setSymbol] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<Error | null>(null);
  const [decision, setDecision] = React.useState<Any | null>(null);
  const { toast } = useToast();

  const run = async () => {
    if (!symbol.trim()) return;
    setBusy(true); setError(null);
    try {
      const d = await api<Any>("/api/decision/evaluate", {
        method: "POST", body: JSON.stringify({ symbol: symbol.trim().toUpperCase() }),
      });
      setDecision(d);
      onDecision?.(d);
      toast({ title: d.verdict === "TRADE_CANDIDATE" ? "Trade candidate produced" : `NO_TRADE: ${d.reason_code ?? ""}`,
              description: d.reason ?? d.trade_plan?.method ?? "", variant: d.verdict === "NO_TRADE" ? "destructive" : "default" });
    } catch (e: any) {
      setError(new Error(e?.message ?? "evaluation failed"));
    } finally { setBusy(false); }
  };

  const v = decision?.verdict;
  return (
    <div className="space-y-4">
      <div className="flex gap-2 items-end">
        <div className="flex-1 max-w-xs">
          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Symbol</Label>
          <Input value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="e.g. RELIANCE"
                 onKeyDown={(e) => e.key === "Enter" && run()} className="uppercase" />
        </div>
        <Button onClick={run} disabled={busy || !symbol.trim()}>
          {busy ? <RefreshCw className="h-4 w-4 mr-1 animate-spin" /> : <BrainCircuit className="h-4 w-4 mr-1" />}
          Evaluate
        </Button>
      </div>
      <ErrorNote error={error} />
      {busy && <Loading rows={4} />}
      {!busy && decision && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE_OUT }} className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <VerdictBadge verdict={v === "TRADE_CANDIDATE" ? "ALLOWED" : "BLOCKED"} />
            <Badge variant="outline" className="text-[10px]">{decision.trade_plan?.method ?? decision.reason_code}</Badge>
            {decision.trade_plan && <Badge variant="outline" className="text-[10px]">{decision.direction} · {decision.strategy}</Badge>}
            <SimBadge />
          </div>
          {v === "NO_TRADE" ? (
            <NoticeBox kind="warn">
              <b>NO_TRADE — {decision.reason_code}</b>
              <div className="mt-1 text-[12px] opacity-80">{decision.reason}</div>
              <div className="mt-1 text-[11px] opacity-60">A senior trader does not trade every opportunity — this refusal is documented, structured and auditable.</div>
            </NoticeBox>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Kpi index={0} title="Preferred Entry" value={fmt.inr(decision.trade_plan?.preferred_entry, 2)}
                     sub={decision.trade_plan?.order_type} icon={<Crosshair className="h-3.5 w-3.5" />} />
                <Kpi index={1} title="Initial Stop" value={fmt.inr(decision.stop_plan?.stop_price, 2)}
                     sub={`${decision.stop_plan?.method} · ${decision.stop_plan?.risk_pct_of_entry}%`} icon={<StopCircle className="h-3.5 w-3.5" />}
                     tone="neg" />
                <Kpi index={2} title="Target T1" value={fmt.inr(decision.target_plan?.targets?.[0]?.price, 2)}
                     sub={`T2 ${fmt.inr(decision.target_plan?.targets?.[1]?.price, 2)} · T3 ${fmt.inr(decision.target_plan?.targets?.[2]?.price, 2)}`}
                     icon={<Target className="h-3.5 w-3.5" />} tone="pos" />
                <Kpi index={3} title="Sized Qty" value={String(decision.sizing?.qty ?? 0)}
                     sub={`risk ${fmt.inr(decision.sizing?.risk_amount)} · RR ${decision.risk_reward?.reward_risk_ratios?.[0] ?? "—"}`}
                     icon={<Calculator className="h-3.5 w-3.5" />} />
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <div className="rounded-lg border bg-card/60 p-4 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Entry Plan</div>
                  <div className="text-[13px]"><b>Zone:</b> {fmt.inr(decision.trade_plan?.entry_zone?.[0], 2)} – {fmt.inr(decision.trade_plan?.entry_zone?.[1], 2)} <span className="text-muted-foreground">(max deviation {decision.trade_plan?.max_entry_deviation_pct}%)</span></div>
                  <div className="text-[13px]"><b>Trigger:</b> {decision.trade_plan?.entry_trigger}</div>
                  <div className="text-[13px]"><b>Confirmations:</b> {decision.trade_plan?.confirmations?.join("; ") || "—"}</div>
                  <div className="text-[13px]"><b>Invalidations:</b> {decision.trade_plan?.invalidations?.join("; ") || "—"}</div>
                  <div className="text-[13px]"><b>Holding period:</b> {decision.trade_plan?.holding_period}</div>
                  <div className="text-[13px]"><b>Regime:</b> {decision.stages?.regime?.regime_state ?? "UNKNOWN"} {decision.trade_plan?.regime_compatible ? "· compatible" : "· flagged"}</div>
                </div>
                <div className="rounded-lg border bg-card/60 p-4 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Management & Gates</div>
                  <div className="text-[13px]"><b>Checklist:</b> {decision.checklist?.authorized ? "AUTHORIZED" : "BLOCKED"} ({decision.checklist?.summary?.pass} pass / {decision.checklist?.summary?.fail} fail / {decision.checklist?.summary?.warning} warn)</div>
                  <Meter value={((decision.checklist?.summary?.pass ?? 0) / 20) * 100} className="h-1.5" />
                  <div className="text-[13px]"><b>Liquidity:</b> {decision.liquidity?.ok ? "OK" : `rejected: ${decision.liquidity?.rejections?.join(", ")}`}</div>
                  <div className="text-[13px]"><b>Exposure:</b> {decision.portfolio_exposure ? (decision.portfolio_exposure.allowed ? "within limits" : decision.portfolio_exposure.blocks?.map((b: Any) => b.code).join(", ")) : "not checked (empty book)"}</div>
                  <div className="text-[13px]"><b>Execution:</b> {decision.execution_plan?.broker_profile} {decision.execution_plan?.order_type}</div>
                  <div className="text-[13px]"><b>Final gates:</b> {decision.final_gates?.join(" → ")}</div>
                </div>
              </div>
              <NoticeBox kind="info">
                This is a <b>candidate</b>, not an order. Authorization happens at placement through the deterministic risk engine — no agent or panel can bypass it.
              </NoticeBox>
            </>
          )}
        </motion.div>
      )}
      {!busy && !decision && (
        <div className="rounded-lg border border-dashed p-8 text-center text-[12px] text-muted-foreground">
          Run an evaluation to produce a structured decision: market context → setup → entry plan → stop → targets → sizing → liquidity → exposure → checklist.
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── checklist tab ─────────────────────────── */

const STATE_CLS: Record<string, string> = {
  PASS: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
  FAIL: "border-red-500/50 bg-red-500/15 text-red-600 dark:text-red-400",
  WARNING: "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300",
  NOT_APPLICABLE: "border-zinc-400/30 bg-zinc-400/5 text-zinc-500 dark:text-zinc-400",
};

function ChecklistTab({ decision }: { decision: Any | null }) {
  const [symbol, setSymbol] = React.useState(decision?.symbol ?? "");
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<Any | null>(null);
  const run = async (sym?: string) => {
    const s = (sym ?? symbol).trim().toUpperCase();
    if (!s) return;
    setBusy(true);
    try {
      setResult(await api<Any>("/api/decision/checklist", { method: "POST", body: JSON.stringify({ symbol: s }) }));
    } catch { setResult(null); } finally { setBusy(false); }
  };
  React.useEffect(() => { if (decision?.symbol && decision.verdict === "TRADE_CANDIDATE") { const sym = decision.symbol; queueMicrotask(() => { setSymbol(sym); void run(sym); }); } }, [decision?.planId, symbol]);
  const items: Any[] = result?.items ?? [];
  return (
    <div className="space-y-4">
      <div className="flex gap-2 items-end">
        <div className="flex-1 max-w-xs">
          <Label className="text-[10px] uppercase tracking-wider text-muted-foreground">Symbol</Label>
          <Input value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="from decision" className="uppercase" />
        </div>
        <Button onClick={() => run()} disabled={busy || !symbol.trim()}>
          {busy ? <RefreshCw className="h-4 w-4 mr-1 animate-spin" /> : <ClipboardCheck className="h-4 w-4 mr-1" />}
          Run checklist
        </Button>
        {result && !result.not_evaluable && (
          <Badge variant="outline" className={cn("text-[10px] font-bold", result.authorized ? STATE_CLS.PASS : STATE_CLS.FAIL)}>
            {result.authorized ? "AUTHORIZED" : "BLOCKED"}
          </Badge>
        )}
      </div>
      {result?.not_evaluable && <NoticeBox kind="warn">{result.note} — {result.reason}: {result.detail}</NoticeBox>}
      {result && !result.not_evaluable && (
        <div className="rounded-lg border overflow-hidden">
          {items.map((it, i) => (
            <motion.div key={it.no} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}
                        transition={{ duration: 0.25, ease: EASE_OUT, delay: i * 0.02 }}
                        className={cn("flex items-center gap-3 px-3 py-2 text-[12px] border-b last:border-b-0", i % 2 ? "bg-background" : "bg-card/40")}>
              <span className="w-5 text-muted-foreground num">{it.no}</span>
              <Badge variant="outline" className={cn("text-[9px] w-28 justify-center font-bold", STATE_CLS[it.state])}>{it.state.replace("_", " ")}</Badge>
              <span className="flex-1">{it.question}{it.critical && <span className="ml-1.5 text-[9px] font-bold text-red-400/80">CRITICAL</span>}</span>
              <span className="text-[10px] text-muted-foreground max-w-[280px] truncate" title={it.detail}>{it.detail}</span>
            </motion.div>
          ))}
        </div>
      )}
      {!result && !busy && (
        <div className="rounded-lg border border-dashed p-8 text-center text-[12px] text-muted-foreground">
          20-question senior-trader checklist: regime, setup, entry confirmation, S/R, volatility, volume, liquidity, spread, event risk, entry validity, stop, max loss, sizing, R/R, portfolio exposure, margin, execution, data authorization, exit plan.
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── sizing tab ─────────────────────────── */

function SizingTab() {
  const [form, setForm] = React.useState({ entry: "", stop: "", side: "BUY", lot_size: "1", mode: "FIXED_FRACTIONAL" });
  const [result, setResult] = React.useState<Any | null>(null);
  const [busy, setBusy] = React.useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const run = async () => {
    const entry = Number(form.entry), stop = Number(form.stop);
    if (!(entry > 0) || !(stop > 0)) return;
    setBusy(true);
    try {
      setResult(await api<Any>("/api/decision/sizing", {
        method: "POST",
        body: JSON.stringify({ entry, stop, side: form.side, lot_size: Number(form.lot_size), mode: form.mode }),
      }));
    } catch { setResult(null); } finally { setBusy(false); }
  };
  return (
    <div className="grid md:grid-cols-2 gap-4">
      <div className="rounded-lg border bg-card/60 p-4 space-y-3">
        <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Position Sizing Calculator</div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label className="text-[10px]">Entry ₹</Label><Input value={form.entry} onChange={set("entry")} placeholder="100.00" /></div>
          <div><Label className="text-[10px]">Stop ₹</Label><Input value={form.stop} onChange={set("stop")} placeholder="98.00" /></div>
          <div><Label className="text-[10px]">Side</Label>
            <select value={form.side} onChange={(e) => setForm((f) => ({ ...f, side: e.target.value }))}
                    className="w-full h-9 rounded-md border bg-background px-2 text-[13px]">
              <option>BUY</option><option>SELL</option>
            </select>
          </div>
          <div><Label className="text-[10px]">Lot size</Label><Input value={form.lot_size} onChange={set("lot_size")} /></div>
        </div>
        <Button onClick={run} disabled={busy} className="w-full">
          {busy ? <RefreshCw className="h-4 w-4 mr-1 animate-spin" /> : <Calculator className="h-4 w-4 mr-1" />} Calculate
        </Button>
        <div className="text-[10px] text-muted-foreground leading-relaxed">
          Risk amount = live account equity × configured risk fraction. Quantity is adjusted DOWN ONLY by costs, margin,
          liquidity participation, concentration caps and freeze limits — rounded down to the lot. No martingale.
        </div>
      </div>
      <div className="rounded-lg border bg-card/60 p-4 space-y-2">
        <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Result</div>
        {result ? (
          <>
            <div className="flex items-baseline gap-3">
              <span className="text-3xl font-bold num">{result.qty}</span>
              <span className="text-[12px] text-muted-foreground">units · notional {fmt.inr(result.notional)}</span>
            </div>
            <div className="text-[13px]">Risk budget {fmt.inr(result.risk_amount_budget)} → applied risk {fmt.inr(result.risk_amount)}</div>
            <div className="text-[13px]">Per-unit risk {fmt.inr(result.per_unit_risk, 3)} · mode {result.mode}</div>
            {(result.adjustments ?? []).length > 0 && (
              <div className="mt-2 space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Adjustments applied (down only)</div>
                {result.adjustments.map((a: Any, i: number) => (
                  <div key={i} className="text-[11px] flex justify-between border-b border-dashed py-0.5">
                    <span className="font-mono">{a.step}</span>
                    <span className="text-muted-foreground">{a.qty != null ? `→ ${a.qty}` : ""}</span>
                  </div>
                ))}
              </div>
            )}
            {result.status === "BLOCKED" && <NoticeBox kind="warn">{result.detail ?? result.reason}</NoticeBox>}
          </>
        ) : <div className="text-[12px] text-muted-foreground p-4">Enter entry + stop to size against the live account.</div>}
      </div>
    </div>
  );
}

/* ─────────────────────────── trade management tab ─────────────────────────── */

function TradeMgmtTab({ onChanged }: { onChanged?: () => void }) {
  const [data, setData] = React.useState<Any | null>(null);
  const [error, setError] = React.useState<Error | null>(null);
  const [timeline, setTimeline] = React.useState<Any[]>([]);
  const [sel, setSel] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();
  const load = React.useCallback(async () => {
    try {
      const d = await api<Any>("/api/trades");
      setData(d);
      setTimeline(d.recentEvents ?? []);
      if (!sel && d.positions?.length) setSel(d.positions[0].positionId);
    } catch (e: any) { setError(new Error(e?.message ?? "load failed")); }
  }, [sel]);
  React.useEffect(() => { queueMicrotask(() => { void load(); }); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  const pos = data?.positions?.find((p: Any) => p.positionId === sel) ?? null;

  const modifyStop = async (newStop: number) => {
    if (!pos || !(newStop > 0)) return;
    setBusy(true);
    try {
      const res = await api<Any>("/api/trades", {
        method: "POST", body: JSON.stringify({ action: "STOP", positionId: pos.positionId, newStop, reason: "desk adjustment", actor: "USER" }),
      });
      toast({ title: `Stop moved to ₹${res.stop}`, description: `previous ₹${res.previous} — audited in the trade timeline` });
      await load(); onChanged?.();
    } catch (e: any) {
      toast({ title: "Stop change refused", description: String(e?.message ?? "").slice(0, 200), variant: "destructive" });
    } finally { setBusy(false); }
  };

  const manageTick = async () => {
    if (!pos) return;
    setBusy(true);
    try {
      const res = await api<Any>("/api/trades", { method: "POST", body: JSON.stringify({ action: "MANAGE", positionId: pos.positionId }) });
      toast({ title: `Manager says: ${res.final?.action}`, description: res.final?.detail ?? res.final?.reason ?? "" });
      await load();
    } catch (e: any) {
      toast({ title: "management tick failed", description: String(e?.message ?? ""), variant: "destructive" });
    } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <ErrorNote error={error} />
      {!data && <Loading rows={4} />}
      {data && (data.positions ?? []).length === 0 && (
        <div className="rounded-lg border border-dashed p-8 text-center text-[12px] text-muted-foreground">
          No open positions. Every position opened through the office carries a stop, targets and a full event timeline.
        </div>
      )}
      {data && (data.positions ?? []).length > 0 && (
        <div className="grid lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            {data.positions.map((p: Any) => (
              <button key={p.positionId} onClick={() => setSel(p.positionId)}
                      className={cn("w-full text-left rounded-lg border p-3 transition-colors", sel === p.positionId ? "border-primary/50 bg-primary/[0.06]" : "bg-card/50 hover:bg-accent/40")}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className={cn("text-[9px] font-bold", p.direction === "LONG" ? STATE_CLS.PASS : STATE_CLS.FAIL)}>{p.direction}</Badge>
                    <span className="font-semibold text-[13px]">{p.symbol}</span>
                    <span className="text-[11px] text-muted-foreground">{p.qty} @ ₹{p.entryPrice}</span>
                  </div>
                  <span className={cn("num text-[13px] font-bold", pnlCls(p.unrealizedPnl))}>{fmt.inr(p.unrealizedPnl, 2)}</span>
                </div>
                <div className="mt-1.5 grid grid-cols-4 gap-2 text-[10px] text-muted-foreground num">
                  <span>last {p.currentPrice != null ? fmt.inr(p.currentPrice, 2) : "—"}</span>
                  <span>stop ₹{p.currentStop ?? "—"}</span>
                  <span>R {p.rMultiple ?? "—"}</span>
                  <span>risk {fmt.inr(p.riskRemaining)}</span>
                </div>
                {p.priceStale && <div className="mt-1 text-[9px] text-amber-500/80">price {p.priceLabel} · stale</div>}
              </button>
            ))}
          </div>
          <div className="space-y-3">
            {pos && (
              <>
                <div className="rounded-lg border bg-card/60 p-4 space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">{pos.symbol} — plan & state</div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[12px]">
                    <span className="text-muted-foreground">Initial stop</span><span className="num">{fmt.inr(pos.initialStop, 2)}</span>
                    <span className="text-muted-foreground">Current stop</span><span className="num">{fmt.inr(pos.currentStop, 2)} ({pos.stopKind})</span>
                    <span className="text-muted-foreground">Initial risk</span><span className="num">{fmt.inr(pos.initialRisk, 2)}</span>
                    <span className="text-muted-foreground">Risk remaining</span><span className="num">{fmt.inr(pos.riskRemaining, 2)}</span>
                    <span className="text-muted-foreground">R multiple</span><span className="num">{pos.rMultiple ?? "—"}</span>
                    <span className="text-muted-foreground">Break-even armed</span><span>{pos.beArmed ? "yes" : "no"}</span>
                    <span className="text-muted-foreground">Time in trade</span><span className="num">{pos.timeInTradeHours}h</span>
                    <span className="text-muted-foreground">Realized (partials)</span><span className="num">{fmt.inr(pos.realizedPnl, 2)}</span>
                  </div>
                  <div className="text-[12px]"><span className="text-muted-foreground">Targets:</span>{" "}
                    {(pos.targets ?? []).map((t: Any) => (
                      <Badge key={t.no} variant="outline" className={cn("text-[9px] mr-1", t.hitAt ? STATE_CLS.PASS : "")}>T{t.no} ₹{t.price}{t.hitAt ? " ✓" : ""}</Badge>
                    ))}
                  </div>
                  <div className="text-[11px] text-muted-foreground">Entry rationale: {pos.entryRationale ?? "manual entry (no decision document)"}</div>
                  <div className="flex gap-2 pt-1">
                    <Input id="stopin" placeholder="new stop ₹" className="h-8 w-32" />
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => {
                      const el = document.getElementById("stopin") as HTMLInputElement | null;
                      modifyStop(Number(el?.value ?? 0));
                    }}>Tighten stop</Button>
                    <Button size="sm" variant="secondary" disabled={busy} onClick={manageTick}>
                      <Gauge className="h-3.5 w-3.5 mr-1" /> Manage tick
                    </Button>
                  </div>
                  <div className="text-[9px] text-muted-foreground">A stop can only move toward the price — widening is refused by the engine and logged as an attempted violation.</div>
                </div>
                <div className="rounded-lg border bg-card/60 p-4">
                  <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground mb-2">Event timeline (latest)</div>
                  <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                    {timeline.slice(0, 25).map((e: Any) => (
                      <div key={e.id} className="flex items-start gap-2 text-[11px] border-b border-dashed pb-1.5 last:border-0">
                        <Badge variant="outline" className="text-[8px] w-32 justify-center shrink-0">{e.event}</Badge>
                        <span className="flex-1 min-w-0"><b>{e.symbol}</b> {e.reason}</span>
                        <span className="text-[9px] text-muted-foreground shrink-0">{e.actor} · {fmt.ago(e.ts)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────── review tab ─────────────────────────── */

function ReviewTab() {
  const [rows, setRows] = React.useState<Any[] | null>(null);
  const [error, setError] = React.useState<Error | null>(null);
  React.useEffect(() => { api<Any[]>("/api/review").then(setRows).catch((e) => setError(new Error(e?.message ?? ""))); }, []);
  return (
    <div className="space-y-3">
      <ErrorNote error={error} />
      {!rows && <Loading rows={3} />}
      {rows && rows.length === 0 && (
        <div className="rounded-lg border border-dashed p-8 text-center text-[12px] text-muted-foreground">
          No closed-trade reviews yet. A review is generated automatically when a position fully closes: R-multiple, MAE/MFE, entry/exit quality, slippage and rule-violation flags.
        </div>
      )}
      {rows?.map((r) => (
        <div key={r.id} className="rounded-lg border bg-card/50 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[13px]">{r.symbol}</span>
            <Badge variant="outline" className="text-[9px]">{r.strategy ?? "—"}</Badge>
            <span className={cn("num text-[13px] font-bold", pnlCls(r.netPnl))}>{fmt.inr(r.netPnl, 2)}</span>
            <Badge variant="outline" className="text-[9px]">R {r.rMultiple ?? "—"}</Badge>
            <Badge variant="outline" className={cn("text-[9px]", r.entryQuality === "IN_PLAN_ZONE" ? STATE_CLS.PASS : r.entryQuality ? STATE_CLS.WARNING : "")}>{r.entryQuality ?? "entry n/a"}</Badge>
            <Badge variant="outline" className="text-[9px]">{r.exitQuality ?? r.exitReason}</Badge>
            <span className="ml-auto text-[10px] text-muted-foreground">{fmt.time(r.createdAt)}</span>
          </div>
          <div className="mt-1 grid grid-cols-3 md:grid-cols-6 gap-2 text-[10px] text-muted-foreground num">
            <span>MAE {fmt.inr(r.mae)}</span><span>MFE {fmt.inr(r.mfe)}</span>
            <span>slip {fmt.inr(r.slippageRs, 2)}</span><span>costs {fmt.inr(r.charges, 2)}</span>
            <span>hold {r.holdingHours != null ? `${r.holdingHours}h` : "—"}</span>
            <span>flags {(r.flags ?? []).length}</span>
          </div>
          {(r.flags ?? []).length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {r.flags.map((f: Any, i: number) => (
                <Badge key={i} variant="outline" className="text-[9px] border-amber-500/40 text-amber-600 dark:text-amber-300" title={f.detail}>{f.code}</Badge>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/* ─────────────────────────── exposure tab ─────────────────────────── */

function ExposureTab() {
  const [data, setData] = React.useState<Any | null>(null);
  const [error, setError] = React.useState<Error | null>(null);
  React.useEffect(() => { api<Any>("/api/risk/exposure").then(setData).catch((e) => setError(new Error(e?.message ?? ""))); }, []);
  return (
    <div className="space-y-4">
      <ErrorNote error={error} />
      {!data && <Loading rows={3} />}
      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Kpi index={0} title="Gross Exposure" value={fmt.pct(data.gross_exposure_pct)} sub={fmt.inr(data.gross_exposure)} icon={<Layers className="h-3.5 w-3.5" />} />
            <Kpi index={1} title="Net Exposure" value={fmt.pct(data.net_exposure_pct)} sub={fmt.inr(data.net_exposure)} icon={<TrendingUp className="h-3.5 w-3.5" />} />
            <Kpi index={2} title="Open Risk" value={fmt.pct(data.open_risk_pct_of_equity)} sub={fmt.inr(data.open_risk_total)} icon={<ShieldAlert className="h-3.5 w-3.5" />} tone={(data.open_risk_pct_of_equity ?? 0) > 15 ? "neg" : undefined} />
            <Kpi index={3} title="Positions" value={String(data.position_count)} sub={`${(data.missing_prices ?? []).length} unpriced`} icon={<Gauge className="h-3.5 w-3.5" />} />
          </div>
          {(data.breaches ?? []).length > 0 && (
            <NoticeBox kind="warn">
              <b>Limit breaches:</b>
              <ul className="mt-1 space-y-0.5 text-[12px]">
                {data.breaches.map((b: Any, i: number) => <li key={i}>• {b.code}: {JSON.stringify(b).slice(0, 160)}</li>)}
              </ul>
            </NoticeBox>
          )}
          <div className="grid md:grid-cols-2 gap-4">
            <div className="rounded-lg border bg-card/60 p-4">
              <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground mb-2">Sector exposure (% equity)</div>
              {Object.entries(data.sector_exposure_pct ?? {}).map(([k, v]) => (
                <div key={k} className="flex items-center gap-2 py-1">
                  <span className="text-[12px] w-28 truncate">{k}</span>
                  <Meter value={Math.min(100, Number(v) * 4)} className="h-1.5 flex-1" />
                  <span className="text-[11px] num w-16 text-right">{Number(v).toFixed(1)}%</span>
                </div>
              ))}
              {Object.keys(data.sector_exposure_pct ?? {}).length === 0 && <div className="text-[12px] text-muted-foreground">no open exposure</div>}
            </div>
            <div className="rounded-lg border bg-card/60 p-4">
              <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground mb-2">Positions</div>
              {(data.positions ?? []).map((p: Any, i: number) => (
                <div key={i} className="flex justify-between text-[12px] py-0.5 border-b border-dashed last:border-0">
                  <span><b>{p.symbol}</b> <span className="text-muted-foreground">{p.sector}</span></span>
                  <span className="num">{p.qty > 0 ? "+" : ""}{p.qty} · {fmt.inr(p.market_value)}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ─────────────────────────── alerts tab ─────────────────────────── */

function AlertsTab() {
  const [data, setData] = React.useState<Any | null>(null);
  const [error, setError] = React.useState<Error | null>(null);
  const load = React.useCallback(() => { api<Any>("/api/risk/alerts").then(setData).catch((e) => setError(new Error(e?.message ?? ""))); }, []);
  React.useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);
  return (
    <div className="space-y-4">
      <ErrorNote error={error} />
      {!data && <Loading rows={3} />}
      {data && (
        <>
          {(data.alerts ?? []).length === 0 ? (
            <NoticeBox kind="info">No active risk alerts — halt evaluator, exposure limits and kill switch are all clear.</NoticeBox>
          ) : (
            <div className="space-y-2">
              {data.alerts.map((a: Any, i: number) => (
                <div key={i} className={cn("rounded-lg border p-3 text-[12px]", a.severity === "CRITICAL" ? "border-red-500/40 bg-red-500/[0.06]" : "border-amber-500/40 bg-amber-500/[0.06]")}>
                  <div className="flex items-center gap-2">
                    <ShieldAlert className={cn("h-3.5 w-3.5", a.severity === "CRITICAL" ? "text-red-500" : "text-amber-500")} />
                    <b>{a.code}</b>
                    <Badge variant="outline" className="text-[9px] ml-auto">{a.severity}</Badge>
                  </div>
                  <div className="mt-1 text-muted-foreground">{a.message}</div>
                </div>
              ))}
            </div>
          )}
          <div className="rounded-lg border bg-card/60 p-4">
            <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground mb-2">Recent risk events</div>
            {(data.recentEvents ?? []).map((e: Any) => (
              <div key={e.id} className="flex gap-2 text-[11px] py-0.5 border-b border-dashed last:border-0">
                <Badge variant="outline" className="text-[8px] w-28 justify-center">{e.type}</Badge>
                <span className="flex-1">{e.message}</span>
                <span className="text-[9px] text-muted-foreground">{fmt.ago(e.ts)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ─────────────────────────── F&O tab ─────────────────────────── */

function FnoTab() {
  const [legs, setLegs] = React.useState("[\n  {\"option\":\"CE\",\"side\":\"SELL\",\"strike\":105,\"premium\":2.0,\"lots\":1,\"lot_size\":75},\n  {\"option\":\"CE\",\"side\":\"BUY\",\"strike\":110,\"premium\":1.0,\"lots\":1,\"lot_size\":75}\n]");
  const [spot, setSpot] = React.useState("100");
  const [dte, setDte] = React.useState("7");
  const [strategy, setStrategy] = React.useState("BEAR_CALL_SPREAD");
  const [out, setOut] = React.useState<Any | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<Error | null>(null);
  const run = async () => {
    setBusy(true); setError(null);
    try {
      const parsed = JSON.parse(legs);
      setOut(await api<Any>("/api/fno/analyze", {
        method: "POST",
        body: JSON.stringify({ mode: "strategy", strategy, legs: parsed, spot: Number(spot), dte_days: Number(dte),
                               spec: { lot_size: parsed[0]?.lot_size ?? 75, spot: Number(spot), strategy } }),
      }));
    } catch (e: any) { setError(new Error(e?.message ?? "analysis failed")); } finally { setBusy(false); }
  };
  return (
    <div className="grid lg:grid-cols-2 gap-4">
      <div className="rounded-lg border bg-card/60 p-4 space-y-3">
        <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Options structure evaluator</div>
        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-3">
            <Label className="text-[10px]">Strategy</Label>
            <select value={strategy} onChange={(e) => setStrategy(e.target.value)} className="w-full h-9 rounded-md border bg-background px-2 text-[13px]">
              {["LONG_CALL", "LONG_PUT", "COVERED_CALL", "PROTECTIVE_PUT", "BULL_CALL_SPREAD", "BEAR_PUT_SPREAD",
                "BULL_PUT_SPREAD", "BEAR_CALL_SPREAD", "IRON_CONDOR", "IRON_BUTTERFLY", "CALENDAR_SPREAD"].map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div><Label className="text-[10px]">Spot ₹</Label><Input value={spot} onChange={(e) => setSpot(e.target.value)} /></div>
          <div><Label className="text-[10px]">DTE days</Label><Input value={dte} onChange={(e) => setDte(e.target.value)} /></div>
        </div>
        <div>
          <Label className="text-[10px]">Legs (JSON — CE/PE/FUT, BUY/SELL, strike, premium, lots, lot_size)</Label>
          <textarea value={legs} onChange={(e) => setLegs(e.target.value)} rows={6}
                    className="w-full rounded-md border bg-background p-2 text-[11px] font-mono" />
        </div>
        <Button onClick={run} disabled={busy} className="w-full">
          {busy ? <RefreshCw className="h-4 w-4 mr-1 animate-spin" /> : <Layers className="h-4 w-4 mr-1" />} Evaluate structure
        </Button>
        <div className="text-[10px] text-muted-foreground">Payoff is evaluated over the whole spot curve (never leg-by-leg sums); margin is an APPROXIMATION labeled by the engine.</div>
      </div>
      <div className="space-y-3">
        <ErrorNote error={error} />
        {out && out.status === "REJECTED" && <NoticeBox kind="warn"><b>Legs rejected:</b> {(out.validation?.errors ?? []).join("; ")}</NoticeBox>}
        {out && out.status === "OK" && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Kpi index={0} title="Max Loss (in range)" value={fmt.inr(out.payoff?.max_loss_in_range, 0)}
                   sub={out.defined_risk ? "defined-risk structure" : "UNDEFINED RISK"} tone="neg" icon={<ShieldAlert className="h-3.5 w-3.5" />} />
              <Kpi index={1} title="Max Profit (in range)" value={fmt.inr(out.payoff?.max_profit_in_range, 0)}
                   sub={`breakevens ${(out.payoff?.breakevens ?? []).join(", ") || "—"}`} tone="pos" icon={<Target className="h-3.5 w-3.5" />} />
              <Kpi index={2} title="Margin (approx)" value={fmt.inr(out.margin?.margin_total_approx, 0)} sub="APPROXIMATION — real SPAN at broker" icon={<Calculator className="h-3.5 w-3.5" />} />
              <Kpi index={3} title="Net Greeks" value={`Δ ${out.greeks?.portfolio_greeks?.delta ?? "—"}`}
                   sub={`γ ${out.greeks?.portfolio_greeks?.gamma ?? "—"} · θ ${out.greeks?.portfolio_greeks?.theta ?? "—"} · v ${out.greeks?.portfolio_greeks?.vega ?? "—"}`}
                   icon={<Gauge className="h-3.5 w-3.5" />} />
            </div>
            <div className="rounded-lg border bg-card/60 p-3 text-[11px] space-y-1">
              <div><b>Expiry risk:</b> {out.expiry_risk?.gamma_risk}</div>
              {out.expiry_risk?.vol_crush && <div><b>Vol crush:</b> {out.expiry_risk.vol_crush}</div>}
              <div className="text-muted-foreground">{out.expiry_risk?.rollover} · {out.expiry_risk?.physical_settlement}</div>
              {out.iv_analytics?.limitation && <div className="text-amber-500/80">{out.iv_analytics.limitation}</div>}
              {(out.greeks?.legs_missing_iv ?? []).length > 0 && (
                <div className="text-amber-500/80">legs without IV are EXCLUDED from greeks (never assumed flat): {out.greeks.legs_missing_iv.join(", ")}</div>
              )}
            </div>
          </>
        )}
        {!out && !busy && <div className="rounded-lg border border-dashed p-8 text-center text-[12px] text-muted-foreground">Evaluate a structure to see payoff, Greeks, approximate margin and expiry risk.</div>}
      </div>
    </div>
  );
}

/* ─────────────────────────── shell ─────────────────────────── */

export function TradingDesk({ refreshKey = 0 }: { refreshKey?: number }) {
  const [decision, setDecision] = React.useState<Any | null>(null);
  const [, setTick] = React.useState(0);
  React.useEffect(() => { queueMicrotask(() => setTick((t) => t + 1)); }, [refreshKey]);
  return (
    <div className="space-y-5">
      <SectionTitle eyebrow="EXECUTION" title="Senior Trader Desk"
        subtitle="Structured decision flow: market analysis → setup → trade plan → risk → execution validation → order → management → exit → review. The deterministic risk engine remains the final authority; every refusal is documented."
        right={<SimBadge />} />
      <Tabs defaultValue="decision">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="decision" className="gap-1.5"><BrainCircuit className="h-3.5 w-3.5" /> Decision</TabsTrigger>
          <TabsTrigger value="checklist" className="gap-1.5"><ClipboardCheck className="h-3.5 w-3.5" /> Checklist</TabsTrigger>
          <TabsTrigger value="sizing" className="gap-1.5"><Calculator className="h-3.5 w-3.5" /> Sizing</TabsTrigger>
          <TabsTrigger value="mgmt" className="gap-1.5"><Gauge className="h-3.5 w-3.5" /> Trade Mgmt</TabsTrigger>
          <TabsTrigger value="review" className="gap-1.5"><BookOpenCheck className="h-3.5 w-3.5" /> Review</TabsTrigger>
          <TabsTrigger value="exposure" className="gap-1.5"><Layers className="h-3.5 w-3.5" /> Exposure</TabsTrigger>
          <TabsTrigger value="alerts" className="gap-1.5"><ShieldAlert className="h-3.5 w-3.5" /> Alerts</TabsTrigger>
          <TabsTrigger value="fno" className="gap-1.5"><TrendingUp className="h-3.5 w-3.5" /> F&O</TabsTrigger>
        </TabsList>
        <TabsContent value="decision"><DecisionTab onDecision={setDecision} /></TabsContent>
        <TabsContent value="checklist"><ChecklistTab decision={decision} /></TabsContent>
        <TabsContent value="sizing"><SizingTab /></TabsContent>
        <TabsContent value="mgmt"><TradeMgmtTab /></TabsContent>
        <TabsContent value="review"><ReviewTab /></TabsContent>
        <TabsContent value="exposure"><ExposureTab /></TabsContent>
        <TabsContent value="alerts"><AlertsTab /></TabsContent>
        <TabsContent value="fno"><FnoTab /></TabsContent>
      </Tabs>
    </div>
  );
}
