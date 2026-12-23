"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { api, fmt, Loading, MockBadge, NoticeBox, SectionTitle } from "./shared";
import { Play, FlaskConical, Swords } from "lucide-react";

export function RegimeMonitor() {
  const [data, setData] = React.useState<any>(null);
  React.useEffect(() => { api("/api/regime").then(setData).catch(() => {}); }, []);
  if (!data) return <div className="space-y-4"><SectionTitle title="Market Regime Monitor" /><Loading rows={3} /></div>;
  return (
    <div className="space-y-5">
      <SectionTitle title="Market Regime Monitor" subtitle="Feature 2-lite: statistical (transparent, non-ML) regime classification over NIFTY + India VIX with strategy-family fit. Regimes describe past structure; they never predict returns." right={<MockBadge />} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Current regime</CardTitle></CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data.regime.replace(/_/g, " ")}</div>
            <div className="text-xs text-muted-foreground mt-1">vol_state {data.vol_state} · VIX {fmt.num(data.vix)} (p{fmt.num(data.vix_percentile, 0)}) · NIFTY {fmt.inr(data.index_close)} · 60d {fmt.pct(data.ret_60d_pct, 1)}</div>
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader className="pb-2"><CardTitle className="text-sm">Why (auditable reasons)</CardTitle></CardHeader>
          <CardContent className="text-xs space-y-1 text-muted-foreground">{(data.reasons ?? []).map((r: string, i: number) => <div key={i}>• {r}</div>)}</CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Strategy-family fit for this regime</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {Object.entries(data.strategy_fit ?? {}).filter(([k]) => k !== "note").map(([k, v]: any) => (
            <Badge key={k} variant="outline" className={`text-[11px] ${v.includes("FAVORED") ? "text-emerald-600" : v === "CAUTION" ? "text-amber-600" : "text-rose-600"}`}>
              {k.replace(/_/g, " ")}: {v.replace(/_/g, " ").toLowerCase()}
            </Badge>
          ))}
          <p className="text-xs text-muted-foreground w-full mt-2">{data.strategy_fit?.note}</p>
        </CardContent>
      </Card>
      <NoticeBox>Strategies that perform poorly in the detected regime are flagged for the research team (roadmap: regime-gated strategy disabling in the Tournament module).</NoticeBox>
    </div>
  );
}

export function ModelPerformance() {
  const [runs, setRuns] = React.useState<any[]>([]);
  const [symbol, setSymbol] = React.useState("NIFTY50");
  const [busy, setBusy] = React.useState(false);
  const { toast } = useToast();
  const load = React.useCallback(async () => { try { const d = await api("/api/models"); setRuns(d.runs); } catch {} }, []);
  React.useEffect(() => { queueMicrotask(() => { void load; }) }, [load]);
  const train = async () => {
    setBusy(true);
    try {
      await api("/api/models", { method: "POST", body: JSON.stringify({ symbol, horizon: 5 }) });
      toast({ title: "Walk-forward validation complete", description: `${symbol}: out-of-sample metrics recorded (honest NO_EDGE reporting included).` });
      await load();
    } catch (e: any) { toast({ title: "Training failed", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };
  return (
    <div className="space-y-5">
      <SectionTitle title="Model Performance" subtitle="Independent forecasting models (Logistic Regression, Random Forest, Gradient Boosting + majority baseline) evaluated with chronological walk-forward. NO_EDGE verdicts are reported, never hidden."
        right={<div className="flex gap-2 items-center"><Input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} className="w-36 font-mono h-9" /><Button size="sm" onClick={train} disabled={busy}><Play className="h-4 w-4 mr-1" />{busy ? "Training…" : "Run walk-forward"}</Button></div>} />
      {runs.length === 0 ? (
        <NoticeBox>No model runs yet — run a walk-forward validation. Each run stores full metrics (accuracy, precision/recall, Brier, calibration buckets, per-fold accuracy, edge vs baseline) as an immutable artifact.</NoticeBox>
      ) : (
        runs.map((r) => (
          <Card key={r.id}>
            <CardHeader className="pb-2"><CardTitle className="text-sm">{r.instrumentSymbol ?? "ALL"} · horizon {r.horizonDays}d · {r.samples} rows · {fmt.time(r.trainedAt)}</CardTitle></CardHeader>
            <CardContent>
              <Table>
                <TableHeader><TableRow><TableHead>Model</TableHead><TableHead className="text-right">OOS acc</TableHead><TableHead className="text-right">Precision</TableHead><TableHead className="text-right">Recall</TableHead><TableHead className="text-right">Brier</TableHead><TableHead className="text-right">Edge vs baseline</TableHead><TableHead>Verdict</TableHead></TableRow></TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell className="text-xs text-muted-foreground">baseline (majority)</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.num(r.metrics?.baseline_majority?.accuracy, 3)}</TableCell>
                    <TableCell colSpan={5} className="text-xs text-muted-foreground">n={r.metrics?.baseline_majority?.n}</TableCell>
                  </TableRow>
                  {Object.entries(r.metrics?.models ?? {}).map(([name, m]: any) => (
                    <TableRow key={name}>
                      <TableCell className="text-xs font-medium">{name}</TableCell>
                      <TableCell className="text-right tabular-nums">{m.status === "OK" ? fmt.num(m.accuracy, 3) : "FAILED"}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmt.num(m.precision, 3)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmt.num(m.recall, 3)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmt.num(m.brier, 3)}</TableCell>
                      <TableCell className={`text-right tabular-nums ${(m.edge_vs_baseline ?? 0) > 0 ? "text-emerald-600" : "text-rose-600"}`}>{fmt.num(m.edge_vs_baseline, 3)}</TableCell>
                      <TableCell><Badge variant="outline" className={`text-[10px] ${m.verdict === "EDGE" ? "text-emerald-600" : "text-amber-600"}`}>{m.verdict ?? "—"}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <p className="text-xs text-muted-foreground mt-2">{r.metrics?.note}</p>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}

export function FnoResearch() {
  const [symbol, setSymbol] = React.useState("NIFTY50");
  const [chain, setChain] = React.useState<any>(null);
  const [legs, setLegs] = React.useState<any>([
    { option: "CE", side: "BUY", strike: 0, premium: 0, lot_size: 75, lots: 1 },
  ]);
  const [payoff, setPayoff] = React.useState<any>(null);
  const [busy, setBusy] = React.useState(false);
  const loadChain = async () => {
    setBusy(true);
    try { setChain(await api(`/api/fno?symbol=${symbol}`)); } catch {}
    setBusy(false);
  };
  React.useEffect(() => { queueMicrotask(() => { void loadChain; }) }, [symbol]);
  React.useEffect(() => {
    if (chain?.metrics?.atm_strike) {
      const ch = chain;
      queueMicrotask(() => setLegs((l: any[]) => l.map((x) => ({ ...x, strike: x.strike || ch.metrics.atm_strike, premium: x.premium || ch.chain.find((c: any) => c.strike === ch.metrics.atm_strike && c.option === "CE")?.ltp || 0, lot_size: ch.chain[0]?.lotSize ?? 75 }))));
    }
  }, [chain]);
  const computePayoff = async () => {
    try { setPayoff(await api("/api/fno", { method: "POST", body: JSON.stringify({ legs }) })); } catch {}
  };
  return (
    <div className="space-y-5">
      <SectionTitle title="F&O Research (lite)"
        subtitle="Feature-lite derivatives module: labeled synthetic chains with PCR/OI-change/IV metrics, Black-Scholes greeks, liquidity checks and an exact payoff/breakeven/max-loss calculator. Undefined-risk structures are prominently warned."
        right={<div className="flex gap-2"><MockBadge /><Input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} className="w-36 font-mono h-9" /></div>} />
      {chain ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Chain metrics — {chain.symbol} (spot {fmt.inr(chain.spot, 2)})</CardTitle></CardHeader>
            <CardContent className="text-sm space-y-1">
              <div>PCR <b>{fmt.num(chain.metrics.pcr)}</b> — {chain.metrics.oi_interpretation}</div>
              <div>Max Call OI {chain.metrics.max_call_oi_strike} · Max Put OI {chain.metrics.max_put_oi_strike} · ATM IV {fmt.num(chain.metrics.atm_iv, 3)}</div>
              <div>Liquidity: {chain.liquidity.ok ? "OK" : `${chain.liquidity.rejected.length} contracts rejected`} <span className="text-xs text-muted-foreground">({chain.liquidity.note})</span></div>
              <div className="text-xs text-muted-foreground pt-1">{chain.metrics.note}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Multi-leg payoff calculator (at expiry)</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {legs.map((l, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <select value={l.option} onChange={(e) => setLegs(legs.map((x, j) => j === i ? { ...x, option: e.target.value } : x))} className="h-8 rounded-md border bg-background px-1 text-xs"><option>CE</option><option>PE</option><option>FUT</option></select>
                  <select value={l.side} onChange={(e) => setLegs(legs.map((x, j) => j === i ? { ...x, side: e.target.value } : x))} className="h-8 rounded-md border bg-background px-1 text-xs"><option>BUY</option><option>SELL</option></select>
                  <Input type="number" value={l.strike} onChange={(e) => setLegs(legs.map((x, j) => j === i ? { ...x, strike: Number(e.target.value) } : x))} className="w-24 h-8" placeholder="strike" />
                  <Input type="number" step="any" value={l.premium} onChange={(e) => setLegs(legs.map((x, j) => j === i ? { ...x, premium: Number(e.target.value) } : x))} className="w-24 h-8" placeholder="premium" />
                </div>
              ))}
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => setLegs([...legs, { option: "PE", side: "BUY", strike: chain.metrics.atm_strike, premium: 0, lot_size: chain.chain[0]?.lotSize ?? 75, lots: 1 }])}>+ leg</Button>
                <Button size="sm" onClick={computePayoff}>Compute payoff</Button>
              </div>
              {payoff && (
                <div className="rounded-lg border p-3 text-xs space-y-1">
                  <div>Max profit (in range): <b className="text-emerald-600">{fmt.inr(payoff.max_profit_in_range)}</b> · Max loss: <b className={payoff.max_loss_in_range < 0 ? "text-rose-600" : ""}>{fmt.inr(payoff.max_loss_in_range)}</b></div>
                  <div>Breakevens: {payoff.breakevens.join(", ") || "—"}</div>
                  {payoff.warnings.map((w: string, i: number) => <div key={i} className="text-rose-600 dark:text-rose-400 font-semibold">⚠ {w}</div>)}
                  <div className="text-muted-foreground">{payoff.note}</div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : busy ? <Loading rows={2} /> : <NoticeBox kind="warn">No labeled chain for {symbol} (needs hasFno instrument).</NoticeBox>}
      <NoticeBox><b>Scope note:</b> v1 supports research on defined-risk structures; margin estimation from broker APIs, multi-leg portfolio margin and live chain data are on the roadmap (see FEATURES.md). SEBI guardrails: index contracts ≥ ₹15 lakh, extra expiry-day margins on short options.</NoticeBox>
    </div>
  );
}

export function BacktestingLab() {
  return (
    <div className="space-y-5">
      <SectionTitle title="Backtesting Laboratory (scaffold)" subtitle="Phase 9 module — vectorized simulation harness with walk-forward validation, transaction-cost adjustment and regression diffs. Scaffolded in this core-depth delivery; interface contract defined below." />
      <Card><CardContent className="pt-4 text-sm space-y-2">
        <p><b>Designed interface</b> (adapted from Lean/vectorbt patterns — see GITHUB_RESEARCH.md §3):</p>
        <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-1">
          <li><code>engine/alpha/backtest.py</code> — vectorized <code>from_signals</code>/<code>from_orders</code> simulation over labeled daily bars with explicit charge model reuse from <code>paper.py</code>.</li>
          <li>Walk-forward parameter grids with penalized turnover and overfit guards (CPCV-style folds on the roadmap).</li>
          <li>Every backtest artifact stored as an immutable record; regression tests diff outputs against golden files.</li>
          <li>Champion/Challenger promotion requires independent validation + explicit operator approval (no auto-promotion to live — ever).</li>
        </ul>
        <NoticeBox><b>Honest status:</b> NOT STARTED beyond this contract. The risk engine, paper fills and quant walk-forward that this lab will reuse are implemented and tested today.</NoticeBox>
      </CardContent></Card>
    </div>
  );
}

export function StrategyTournament() {
  const [rows, setRows] = React.useState<any[]>([]);
  React.useEffect(() => {
    fetch("/api/strategies").then((r) => r.json()).then((j) => { if (j.ok) setRows(j.data.strategies); }).catch(() => {});
  }, []);
  return (
    <div className="space-y-5">
      <SectionTitle title="Strategy Tournament (scaffold)" subtitle="Feature 7: champion–challenger competition with cost-adjusted walk-forward metrics. Candidate strategies are registered below; promotion is gated on independent validation + operator approval." />
      <Card><CardContent className="pt-4">
        <Table>
          <TableHeader><TableRow><TableHead>Strategy</TableHead><TableHead>Kind</TableHead><TableHead>Status</TableHead><TableHead>Notes</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.map((s: any) => (
              <TableRow key={s.id}>
                <TableCell className="font-medium">{s.name}</TableCell>
                <TableCell className="text-xs">{s.kind}</TableCell>
                <TableCell><Badge variant="outline" className="text-[10px]"><Swords className="h-3 w-3 mr-1" />{s.status}</Badge></TableCell>
                <TableCell className="text-xs text-muted-foreground">{s.notes}</TableCell>
              </TableRow>
            ))}
            {!rows.length && <TableRow><TableCell colSpan={4} className="text-center text-sm text-muted-foreground py-6">No strategies registered yet.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </CardContent></Card>
      <NoticeBox><FlaskConical className="h-4 w-4 inline mr-1" /> No strategy is ever promoted to live execution automatically. The previous Champion remains available for rollback.</NoticeBox>
    </div>
  );
}
