"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { api, fmt, Loading, NoticeBox, SectionTitle, pnlCls } from "./shared";
import { Play, FlaskConical } from "lucide-react";

const STRATEGY_LABELS: Record<string, string> = {
  SMA_CROSS: "SMA crossover",
  RSI_REVERSION: "RSI reversion",
  BREAKOUT_20: "20-day breakout",
  SUPERTREND: "Supertrend",
};

function verdictTone(v: string | null | undefined): string {
  if (v === "RESEARCH_CANDIDATE") return "border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300";
  if (v === "REJECTED") return "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300";
  return "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300";
}

/**
 * Backtesting Laboratory (Module C) — wired to the existing deterministic
 * /api/backtest engine. Results are SIMULATED history with date-aware statutory
 * charges and spread slippage. No auto-promotion to paper/live: the promotion
 * pipeline (RESEARCH → BACKTEST → VALIDATION → OOS → PAPER → RISK APPROVAL →
 * AUTHORIZATION) lives in Pipeline Center → Strategy Validation.
 */
export function BacktestingLab() {
  const { toast } = useToast();
  const [meta, setMeta] = React.useState<any>(null);
  const [symbol, setSymbol] = React.useState("RELIANCE");
  const [strategy, setStrategy] = React.useState("SMA_CROSS");
  const [days, setDays] = React.useState(500);
  const [capital, setCapital] = React.useState(100000);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<Error | null>(null);
  const [result, setResult] = React.useState<any>(null);

  const load = React.useCallback(async () => {
    try { setMeta(await api("/api/backtest")); setError(null); }
    catch (e) { setError(e as Error); }
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void load(); }); }, [load]);

  const run = async () => {
    setBusy(true); setError(null);
    try {
      const res = await api("/api/backtest", {
        method: "POST",
        body: JSON.stringify({
          symbol: symbol.trim().toUpperCase(), strategy,
          days: Number(days) || 500, capital: Number(capital) || 100000,
          trainSplitPct: 70, folds: 3,
        }),
      });
      setResult(res);
      toast({ title: "Backtest complete", description: `${res?.classification?.summary ?? "Run stored"}` });
      await load();
    } catch (e) { setError(e as Error); }
    setBusy(false);
  };

  const runs: any[] = meta?.runs ?? [];
  const r = result?.result;
  const test = r?.test ?? {};
  const train = r?.train ?? {};
  const classification = result?.classification;

  const bestByStrategy = React.useMemo(() => {
    const map = new Map<string, any>();
    for (const run of runs) {
      const cur = map.get(run.strategy);
      const oos = Number(run.test?.net_return_pct ?? -Infinity);
      if (!cur || oos > Number(cur.test?.net_return_pct ?? -Infinity)) map.set(run.strategy, run);
    }
    return [...map.values()];
  }, [runs]);

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Backtesting Laboratory"
        subtitle="Deterministic daily-bar backtests on labeled local history: chronological train/test split, date-aware statutory charges (brokerage, STT, exchange, GST, stamp), spread slippage, walk-forward folds and a multi-axis verdict (absolute return · benchmark · expectancy · stability). Research only — not a signal."
        right={<Badge variant="outline" className="text-[10px] font-bold tracking-widest border-violet-400/50 bg-violet-400/10 text-violet-600 dark:text-violet-300">SIMULATED HISTORY</Badge>}
      />

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-sm">Run a backtest</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap items-end gap-2">
          <div><div className="text-[10px] text-muted-foreground mb-1">Symbol</div>
            <Input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} className="w-36 font-mono h-9" /></div>
          <div><div className="text-[10px] text-muted-foreground mb-1">Strategy</div>
            <select value={strategy} onChange={(e) => setStrategy(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
              {(meta?.strategies ?? Object.keys(STRATEGY_LABELS)).map((s: string) => (
                <option key={s} value={s}>{STRATEGY_LABELS[s] ?? s}</option>
              ))}
            </select></div>
          <div><div className="text-[10px] text-muted-foreground mb-1">Days</div>
            <Input type="number" value={days} onChange={(e) => setDays(Number(e.target.value))} className="w-24 h-9" /></div>
          <div><div className="text-[10px] text-muted-foreground mb-1">Capital (₹)</div>
            <Input type="number" value={capital} onChange={(e) => setCapital(Number(e.target.value))} className="w-32 h-9" /></div>
          <Button onClick={run} disabled={busy}><Play className="h-4 w-4 mr-1" />{busy ? "Running…" : "Run backtest"}</Button>
        </CardContent>
      </Card>

      {error && <NoticeBox kind="warn">{error.message}</NoticeBox>}

      {result && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex flex-wrap items-center gap-2">
              <FlaskConical className="h-4 w-4" /> {result.run?.strategy} · {result.run?.symbol} · source {result.run?.dataSource}
              <Badge variant="outline" className={`text-[10px] tracking-widest ${verdictTone(classification?.primary)}`}>{String(classification?.primary ?? "n/a").replace(/_/g, " ")}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="text-xs text-muted-foreground">{classification?.summary}</div>
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {[
                ["OOS net return", fmt.pct(test.net_return_pct), pnlCls(Number(test.net_return_pct ?? 0))],
                ["Buy & hold", fmt.pct(r.buy_hold_test_pct), pnlCls(Number(r.buy_hold_test_pct ?? 0))],
                ["OOS trades", String(test.n_trades ?? "—"), ""],
                ["Win rate", test.win_rate_pct != null ? `${fmt.num(test.win_rate_pct, 1)}%` : "—", ""],
                ["Profit factor", fmt.num(test.profit_factor, 2), ""],
                ["Max drawdown", test.max_drawdown_pct != null ? `${fmt.num(test.max_drawdown_pct, 1)}%` : "—", ""],
                ["Sharpe", fmt.num(test.sharpe, 2), ""],
                ["Sortino", fmt.num(test.sortino, 2), ""],
                ["CAGR", test.cagr_pct != null ? fmt.pct(test.cagr_pct) : "—", pnlCls(Number(test.cagr_pct ?? 0))],
                ["Recovery factor", fmt.num(test.recovery_factor, 2), ""],
                ["Exposure", test.exposure_pct != null ? `${fmt.num(test.exposure_pct, 1)}%` : "—", ""],
                ["Net profit", fmt.inr(test.net_profit_rs), pnlCls(Number(test.net_profit_rs ?? 0))],
                ["Expectancy / trade", fmt.inr(test.expectancy_rs), ""],
                ["Avg win / loss", `${fmt.inr(test.avg_win)} / ${fmt.inr(test.avg_loss)}`, ""],
                ["Charges total", fmt.inr(r.charges_total), ""],
                ["Slippage total", fmt.inr(r.slippage_total), ""],
                ["Bars used", `${r.bars_used ?? "—"} (dropped ${r.bars_dropped_malformed ?? 0})`, ""],
                ["Train net", fmt.pct(train.net_return_pct), pnlCls(Number(train.net_return_pct ?? 0))],
              ].map(([label, value, cls]) => (
                <div key={String(label)} className="rounded-lg border p-2">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
                  <div className={`num text-sm font-semibold ${cls}`}>{value}</div>
                </div>
              ))}
            </div>
            {(classification?.reasons ?? []).length > 0 && (
              <div className="text-[11px] text-muted-foreground space-y-0.5">
                {classification.reasons.map((x: string, i: number) => <div key={i}>• {x}</div>)}
              </div>
            )}
            {(r.folds ?? []).length > 0 && (
              <div>
                <div className="text-xs font-semibold mb-1">Out-of-sample folds</div>
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>#</TableHead><TableHead>From</TableHead><TableHead>To</TableHead>
                    <TableHead className="text-right">Trades</TableHead><TableHead className="text-right">Net</TableHead>
                    <TableHead className="text-right">Win %</TableHead><TableHead className="text-right">Max DD</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {r.folds.map((f: any) => (
                      <TableRow key={f.fold}>
                        <TableCell>{f.fold}</TableCell><TableCell className="text-xs">{f.from_ts}</TableCell><TableCell className="text-xs">{f.to_ts}</TableCell>
                        <TableCell className="text-right tabular-nums">{f.n_trades}</TableCell>
                        <TableCell className={`text-right tabular-nums ${pnlCls(Number(f.net_return_pct ?? 0))}`}>{fmt.pct(f.net_return_pct)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.num(f.win_rate_pct, 1)}%</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.num(f.max_drawdown_pct, 1)}%</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
            <div className="text-[11px] text-muted-foreground">{r.note}</div>
          </CardContent>
        </Card>
      )}

      {bestByStrategy.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Strategy comparison — best stored OOS run per strategy</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow>
                <TableHead>Strategy</TableHead><TableHead>Symbol</TableHead><TableHead>Source</TableHead>
                <TableHead className="text-right">OOS net</TableHead><TableHead className="text-right">Buy &amp; hold</TableHead>
                <TableHead className="text-right">Win %</TableHead><TableHead className="text-right">Sharpe</TableHead>
                <TableHead className="text-right">Max DD</TableHead><TableHead>Verdict</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {bestByStrategy.map((run: any) => (
                  <TableRow key={run.id}>
                    <TableCell className="font-medium text-xs">{STRATEGY_LABELS[run.strategy] ?? run.strategy}</TableCell>
                    <TableCell className="text-xs">{run.symbol}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{run.dataSource}</TableCell>
                    <TableCell className={`text-right tabular-nums ${pnlCls(Number(run.test?.net_return_pct ?? 0))}`}>{fmt.pct(run.test?.net_return_pct)}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{fmt.pct(run.buyHoldPct)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.num(run.test?.win_rate_pct, 1)}%</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.num(run.test?.sharpe, 2)}</TableCell>
                    <TableCell className="text-right tabular-nums">{fmt.num(run.test?.max_drawdown_pct, 1)}%</TableCell>
                    <TableCell><Badge variant="outline" className={`text-[9px] tracking-wider ${verdictTone(run.verdict)}`}>{String(run.verdict ?? "—").replace(/_/g, " ")}</Badge></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Backtest history (latest {runs.length})</CardTitle></CardHeader>
        <CardContent>
          {!meta ? <Loading rows={2} /> : runs.length === 0 ? (
            <div className="text-sm text-muted-foreground py-4">No backtests stored yet — run one above. Needs ≥80 daily bars for the symbol (local MOCK or real EOD history).</div>
          ) : (
            <Table>
              <TableHeader><TableRow>
                <TableHead>When</TableHead><TableHead>Strategy</TableHead><TableHead>Symbol</TableHead>
                <TableHead>Source</TableHead><TableHead className="text-right">OOS net</TableHead>
                <TableHead className="text-right">Buy &amp; hold</TableHead><TableHead>Verdict</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {runs.map((run: any) => (
                  <TableRow key={run.id}>
                    <TableCell className="text-xs text-muted-foreground">{fmt.time(run.createdAt)}</TableCell>
                    <TableCell className="text-xs font-medium">{STRATEGY_LABELS[run.strategy] ?? run.strategy}</TableCell>
                    <TableCell className="text-xs">{run.symbol}</TableCell>
                    <TableCell className="text-xs">{run.dataSource}</TableCell>
                    <TableCell className={`text-right tabular-nums ${pnlCls(Number(run.test?.net_return_pct ?? 0))}`}>{fmt.pct(run.test?.net_return_pct)}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{fmt.pct(run.buyHoldPct)}</TableCell>
                    <TableCell><Badge variant="outline" className={`text-[9px] tracking-wider ${verdictTone(run.verdict)}`}>{String(run.verdict ?? "—").replace(/_/g, " ")}</Badge></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <NoticeBox>
        <b>Promotion pipeline:</b> a good backtest never makes a strategy executable. The explicit stages are RESEARCH → BACKTEST → VALIDATION → OUT-OF-SAMPLE TEST → PAPER TRADING → RISK APPROVAL → AUTHORIZATION, with recorded evidence at each stage (see Pipeline Center → Strategy Validation). Live trading stays locked. {meta?.disclaimer}
      </NoticeBox>
    </div>
  );
}
