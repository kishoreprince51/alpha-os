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
  React.useEffect(() => { queueMicrotask(() => { void load(); }) }, [load]);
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

export { FnoResearch } from "./fno-research";
export { BacktestingLab } from "./backtest-lab";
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
