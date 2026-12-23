"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { api, fmt, Loading, NoticeBox, SectionTitle } from "./shared";
import { ShieldAlert, ShieldCheck, SlidersHorizontal, Save } from "lucide-react";

export function RiskManagement({ onKilled }: { onKilled?: () => void }) {
  const [data, setData] = React.useState<any>(null);
  const [busy, setBusy] = React.useState(false);
  const [form, setForm] = React.useState<any>(null);
  const [whatIf, setWhatIf] = React.useState<any>({ symbol: "RELIANCE", side: "BUY", entry: "", stop: "", target1: "" });
  const [whatIfRes, setWhatIfRes] = React.useState<any>(null);
  const { toast } = useToast();

  const load = React.useCallback(async () => {
    try {
      const d = await api("/api/risk");
      setData(d);
      setForm({
        capital: d.config.capital, maxRiskPerTradePct: d.config.maxRiskPerTradePct,
        dailyLossLimitPct: d.config.dailyLossLimitPct, weeklyDdLimitPct: d.config.weeklyDdLimitPct,
        maxSingleStockPct: d.config.maxSingleStockPct, maxSectorPct: d.config.maxSectorPct,
        maxOpenPositions: d.config.maxOpenPositions, maxDailyOrders: d.config.maxDailyOrders,
        consecutiveLossDaysHalt: d.config.consecutiveLossDaysHalt, minRiskReward: d.config.minRiskReward,
        eventBlockHoursBefore: d.config.eventBlockHoursBefore,
      });
    } catch {}
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void load(); }); }, [load]);

  const saveConfig = async () => {
    setBusy(true);
    try {
      await api("/api/risk/config", { method: "PUT", body: JSON.stringify(form) });
      toast({ title: "Risk config saved", description: "Deterministic engine enforces the new limits immediately." });
      await load();
    } catch (e: any) { toast({ title: "Update rejected", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };

  const setKill = async (engage: boolean) => {
    setBusy(true);
    try {
      await api("/api/risk/kill", { method: "POST", body: JSON.stringify(engage ? { engage: true, reason: "Manual operator kill switch (UI)" } : { confirm: true }) });
      toast({ title: engage ? "KILL SWITCH ENGAGED" : "Kill switch lifted", description: engage ? "All trading actions are now blocked." : "Trading actions re-enabled (audited)." });
      await load(); onKilled?.();
    } catch (e: any) { toast({ title: "Error", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };

  const runWhatIf = async () => {
    setBusy(true);
    try {
      const res = await api("/api/risk/evaluate", { method: "POST", body: JSON.stringify({
        symbol: whatIf.symbol, side: whatIf.side,
        entry: Number(whatIf.entry), stop: Number(whatIf.stop), target1: Number(whatIf.target1 || 0),
      }) });
      setWhatIfRes(res);
    } catch (e: any) { toast({ title: "Dry-run failed", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };

  if (!data || !form) return <div className="space-y-4"><SectionTitle title="Risk Management" /><Loading rows={5} /></div>;
  const c = data.capitalSurvival;

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Risk Management & Capital Survival"
        subtitle="The deterministic Python risk engine is the final authority — no AI agent can modify sizing, limits or bypass these checks. Every value below is user-configurable and enforced on every order."
      />

      {data.config.killSwitch && (
        <Card className="border-rose-600/60 bg-rose-600/5">
          <CardContent className="pt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
              <ShieldAlert className="h-5 w-5" />
              <div>
                <div className="font-bold">KILL SWITCH ENGAGED</div>
                <div className="text-xs">{data.config.killSwitchReason} · since {fmt.time(data.config.killSwitchAt)}</div>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => setKill(false)} disabled={busy}><ShieldCheck className="h-4 w-4 mr-1" /> Lift kill switch (confirm)</Button>
          </CardContent>
        </Card>
      )}
      {!data.config.killSwitch && (
        <Card className="border-rose-600/30">
          <CardContent className="pt-4 flex items-center justify-between gap-3">
            <div className="text-sm"><b>Emergency kill switch.</b> Instantly blocks all orders, approvals and research actions; cancels pending approvals; engages automatically on daily-loss / weekly-DD / consecutive-loss breaches.</div>
            <Button variant="destructive" size="sm" onClick={() => setKill(true)} disabled={busy}><ShieldAlert className="h-4 w-4 mr-1" /> ENGAGE KILL SWITCH</Button>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><SlidersHorizontal className="h-4 w-4" /> Risk Config (editable)</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 text-sm">
            {[
              ["capital", "Trading capital (₹)"], ["maxRiskPerTradePct", "Max risk per trade (%)"],
              ["dailyLossLimitPct", "Daily loss limit (%)"], ["weeklyDdLimitPct", "Weekly drawdown halt (%)"],
              ["maxSingleStockPct", "Max single-stock exposure (%)"], ["maxSectorPct", "Sector concentration cap (%)"],
              ["maxOpenPositions", "Max open positions"], ["maxDailyOrders", "Max orders/day"],
              ["consecutiveLossDaysHalt", "Consecutive-loss halt (days)"], ["minRiskReward", "Min risk:reward"],
              ["eventBlockHoursBefore", "Event block window (h)"],
            ].map(([k, label]) => (
              <div key={k as string}>
                <label className="text-xs text-muted-foreground">{label}</label>
                <Input type="number" step="any" value={form[k]} onChange={(e) => setForm({ ...form, [k]: Number(e.target.value) })} className="mt-1 h-8" />
              </div>
            ))}
            <div className="col-span-2 flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Leverage: <b>prohibited in v1</b> (no code path allows it)</span>
              <Button size="sm" onClick={saveConfig} disabled={busy}><Save className="h-4 w-4 mr-1" /> Save</Button>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Capital Survival Report (Feature 5-lite)</CardTitle></CardHeader>
            <CardContent className="text-sm space-y-1.5">
              {c ? (
                <>
                  <Row label="Capital utilization" value={`${fmt.num(c.capital_utilization_pct, 1)}%`} />
                  <Row label="Daily loss budget remaining" value={fmt.inr(c.daily_loss_budget_remaining)} />
                  <Row label="Weekly DD budget remaining" value={fmt.inr(c.weekly_dd_budget_remaining)} />
                  <Row label="All-stops-hit stress loss" value={fmt.inr(c.all_stops_hit_loss)} warn />
                  <Row label="Volatility-doubling stress" value={fmt.inr(c.volatility_doubling_loss)} warn />
                  <Row label="Emergency reserve target (10%)" value={fmt.inr(c.emergency_reserve_target)} />
                  <Row label="Consecutive losing days" value={String(c.consecutive_loss_days)} warn={c.consecutive_loss_days >= 2} />
                  <p className="text-[11px] text-muted-foreground mt-2">{c.note}</p>
                </>
              ) : <span className="text-muted-foreground text-xs">Report unavailable.</span>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">What-if dry run (never places orders)</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <Input value={whatIf.symbol} onChange={(e) => setWhatIf({ ...whatIf, symbol: e.target.value.toUpperCase() })} className="w-32 font-mono h-8" />
                <select value={whatIf.side} onChange={(e) => setWhatIf({ ...whatIf, side: e.target.value })} className="h-8 rounded-md border bg-background px-2 text-xs">
                  <option>BUY</option><option>SELL</option>
                </select>
                <Input placeholder="entry" type="number" value={whatIf.entry} onChange={(e) => setWhatIf({ ...whatIf, entry: e.target.value })} className="w-24 h-8" />
                <Input placeholder="stop" type="number" value={whatIf.stop} onChange={(e) => setWhatIf({ ...whatIf, stop: e.target.value })} className="w-24 h-8" />
                <Input placeholder="target" type="number" value={whatIf.target1} onChange={(e) => setWhatIf({ ...whatIf, target1: e.target.value })} className="w-24 h-8" />
                <Button size="sm" variant="outline" onClick={runWhatIf} disabled={busy}>Run check</Button>
              </div>
              {whatIfRes && (
                <div className="rounded-lg border p-3 text-xs space-y-1">
                  <div className="font-semibold">{whatIfRes.verdict} · size {whatIfRes.position_size} · max loss {fmt.inr(whatIfRes.max_loss_estimate)} · R:R {fmt.num(whatIfRes.risk_reward_ratio)}</div>
                  {whatIfRes.checks.map((ch: any) => (
                    <div key={ch.name} className={ch.passed ? "text-muted-foreground" : "text-rose-600 dark:text-rose-400"}>
                      {ch.passed ? "✓" : "✗"} <b>{ch.name}</b> — {ch.detail}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Risk Events (append-only)</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Type</TableHead><TableHead>Severity</TableHead><TableHead>Message</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.riskEvents.map((e: any) => (
                <TableRow key={e.id}>
                  <TableCell className="text-xs">{fmt.time(e.ts)}</TableCell>
                  <TableCell><Badge variant="outline" className="text-[10px]">{e.type}</Badge></TableCell>
                  <TableCell className={`text-xs font-medium ${e.severity === "CRITICAL" ? "text-rose-600" : e.severity === "WARNING" ? "text-amber-600" : "text-muted-foreground"}`}>{e.severity}</TableCell>
                  <TableCell className="text-xs">{e.message}</TableCell>
                </TableRow>
              ))}
              {!data.riskEvents.length && <TableRow><TableCell colSpan={4} className="text-center text-sm text-muted-foreground py-4">No risk events yet — clean slate.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <NoticeBox>
        <b>Prohibited-by-design (tested):</b> martingale/doubling-after-loss sizing, revenge trading, unlimited leverage, bypassing exposure caps. Sizing can only ever be <i>reduced</i> by caps — asserted by unit tests <code>test_no_martingale_after_losses</code>, <code>test_wide_stop_gets_sized_down_never_up</code>.
      </NoticeBox>
    </div>
  );
}

function Row({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return <div className="flex justify-between gap-2"><span className="text-muted-foreground">{label}</span><span className={`tabular-nums font-medium ${warn ? "text-amber-600 dark:text-amber-400" : ""}`}>{value}</span></div>;
}
