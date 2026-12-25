"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, fmt, Loading, NoticeBox, SectionTitle, SimBadge, pnlCls } from "./shared";
import { RefreshCw } from "lucide-react";

const STRATEGIES: Array<{ key: string; label: string }> = [
  { key: "LONG_CALL", label: "Long call" },
  { key: "LONG_PUT", label: "Long put" },
  { key: "COVERED_CALL", label: "Covered call" },
  { key: "PROTECTIVE_PUT", label: "Protective put" },
  { key: "BULL_CALL_SPREAD", label: "Bull call spread" },
  { key: "BEAR_PUT_SPREAD", label: "Bear put spread" },
  { key: "IRON_CONDOR", label: "Iron condor" },
  { key: "STRADDLE", label: "Straddle (long)" },
  { key: "STRANGLE", label: "Strangle (long)" },
  { key: "BUTTERFLY", label: "Butterfly (call)" },
];

type Leg = { option: "CE" | "PE" | "FUT"; side: "BUY" | "SELL"; strike: number; premium: number; lot_size: number; lots: number; iv?: number };

/** Build template legs from the loaded chain (ATM ± n strikes). */
function buildLegs(strategy: string, data: any): Leg[] | null {
  if (!data?.chain?.length) return null;
  const lot = Number(data.chain[0]?.lotSize ?? 75) || 75;
  const spot = Number(data.spot);
  const strikes = [...new Set<number>(data.chain.map((c: any) => Number(c.strike)))].filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!strikes.length || !Number.isFinite(spot)) return null;
  const atmIdx = strikes.reduce((best, s, i) => (Math.abs(s - spot) < Math.abs(strikes[best] - spot) ? i : best), 0);
  const at = (off: number) => strikes[Math.max(0, Math.min(strikes.length - 1, atmIdx + off))];
  const opt = (strike: number, option: "CE" | "PE") => data.chain.find((c: any) => String(c.option).toUpperCase() === option && Number(c.strike) === strike);
  const mk = (option: "CE" | "PE", side: "BUY" | "SELL", strike: number, lots = 1): Leg => {
    const row = opt(strike, option);
    return { option, side, strike, premium: Number(row?.ltp ?? 0), lot_size: lot, lots, iv: row?.iv != null ? Number(row.iv) : undefined };
  };
  const fut = (side: "BUY" | "SELL"): Leg => ({ option: "FUT", side, strike: spot, premium: 0, lot_size: lot, lots: 1 });

  switch (strategy) {
    case "LONG_CALL": return [mk("CE", "BUY", at(0))];
    case "LONG_PUT": return [mk("PE", "BUY", at(0))];
    case "COVERED_CALL": return [fut("BUY"), mk("CE", "SELL", at(1))];
    case "PROTECTIVE_PUT": return [fut("BUY"), mk("PE", "BUY", at(0))];
    case "BULL_CALL_SPREAD": return [mk("CE", "BUY", at(0)), mk("CE", "SELL", at(1))];
    case "BEAR_PUT_SPREAD": return [mk("PE", "BUY", at(0)), mk("PE", "SELL", at(-1))];
    case "IRON_CONDOR": return [mk("PE", "SELL", at(-1)), mk("PE", "BUY", at(-2)), mk("CE", "SELL", at(1)), mk("CE", "BUY", at(2))];
    case "STRADDLE": return [mk("CE", "BUY", at(0)), mk("PE", "BUY", at(0))];
    case "STRANGLE": return [mk("CE", "BUY", at(1)), mk("PE", "BUY", at(-1))];
    case "BUTTERFLY": return [mk("CE", "BUY", at(-1)), mk("CE", "SELL", at(0), 2), mk("CE", "BUY", at(1))];
    default: return null;
  }
}

function PayoffChart({ curve, spot }: { curve: any[]; spot: number }) {
  if (!curve || curve.length < 2) return null;
  const W = 640, H = 190, PAD = 12;
  const xs = curve.map((p) => Number(p.spot));
  const ys = curve.map((p) => Number(p.pnl));
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys, 0), maxY = Math.max(...ys, 0);
  const spanY = maxY - minY || 1;
  const px = (x: number) => PAD + ((x - minX) / (maxX - minX || 1)) * (W - 2 * PAD);
  const py = (y: number) => H - PAD - ((y - minY) / spanY) * (H - 2 * PAD);
  const pts = curve.map((p) => `${px(Number(p.spot)).toFixed(1)},${py(Number(p.pnl)).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-48 rounded-lg border bg-muted/20 text-muted-foreground" role="img" aria-label="At-expiry payoff chart">
      <line x1={PAD} x2={W - PAD} y1={py(0)} y2={py(0)} stroke="currentColor" strokeOpacity="0.35" strokeDasharray="4 4" />
      <line x1={px(spot)} x2={px(spot)} y1={PAD} y2={H - PAD} stroke="currentColor" strokeOpacity="0.3" strokeDasharray="2 4" />
      <polyline points={pts} fill="none" stroke="#10b981" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
      <text x={PAD} y={H - 2} fontSize="9" fill="currentColor">spot {fmt.num(minX, 0)}</text>
      <text x={W - PAD} y={H - 2} fontSize="9" fill="currentColor" textAnchor="end">{fmt.num(maxX, 0)}</text>
      <text x={PAD} y={py(0) - 3} fontSize="9" fill="currentColor">P&amp;L 0 · spot {fmt.num(spot, 0)}</text>
    </svg>
  );
}

/**
 * F&O Intelligence Centre (Module B): expiry selection, strike-wise CE/PE
 * chain table (OI, OI change, volume, IV, bid/ask), PCR, max pain (derived
 * from OI), OI buildup classification, Black-Scholes greeks, strategy
 * laboratory with payoff graph, margin approximation and spot-shock scenarios.
 * Chains are labelled SIMULATED (deterministic mock) — never presented as live.
 */
export function FnoResearch() {
  const [symbol, setSymbol] = React.useState("NIFTY50");
  const [expiry, setExpiry] = React.useState("");
  const [chain, setChain] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<Error | null>(null);
  const [strategy, setStrategy] = React.useState("LONG_CALL");
  const [analysis, setAnalysis] = React.useState<any>(null);
  const [analysisErr, setAnalysisErr] = React.useState<string | null>(null);
  const [analyzing, setAnalyzing] = React.useState(false);

  const loadChain = React.useCallback(async (sym: string, exp: string) => {
    setLoading(true); setError(null);
    try {
      const q = `/api/fno?symbol=${encodeURIComponent(sym.trim().toUpperCase())}${exp ? `&expiry=${encodeURIComponent(exp)}` : ""}`;
      const data = await api(q);
      setChain(data);
      if (!exp && data?.selectedExpiry) setExpiry(String(data.selectedExpiry));
    } catch (e) { setError(e as Error); setChain(null); }
    setLoading(false);
  }, []);

  React.useEffect(() => { queueMicrotask(() => { void loadChain(symbol, expiry); }); }, []); // initial load only

  const onSymbolCommit = () => { setExpiry(""); void loadChain(symbol, ""); };

  const runAnalysis = React.useCallback(async (data: any, strat: string) => {
    if (!data?.chain?.length) return;
    setAnalyzing(true); setAnalysisErr(null);
    try {
      const legs = buildLegs(strat, data);
      if (!legs) { setAnalysisErr("Not enough strikes in this chain for that structure."); setAnalysis(null); return; }
      const expMs = new Date(data.selectedExpiry ?? data.expiry ?? "").getTime();
      const dteDays = Number.isFinite(expMs) ? Math.max(1, Math.round((expMs - Date.now()) / 86400000)) : 7;
      const ivs: Record<string, number> = {};
      for (const c of data.chain) {
        if (c.iv != null) ivs[`${String(c.option).toUpperCase()}:${Number(c.strike)}`] = Number(c.iv);
      }
      const out = await api("/api/fno/analyze", {
        method: "POST",
        body: JSON.stringify({
          mode: "strategy", strategy: strat, legs, spot: Number(data.spot),
          t_years: dteDays / 365, dte_days: dteDays, ivs,
          spec: { lot_size: legs[0]?.lot_size ?? 75, strategy: strat, atm_iv: data.metrics?.atm_iv ?? null, chain: data.chain },
        }),
      });
      setAnalysis(out);
    } catch (e) { setAnalysisErr((e as Error).message); setAnalysis(null); }
    setAnalyzing(false);
  }, []);

  React.useEffect(() => {
    if (chain) queueMicrotask(() => { void runAnalysis(chain, strategy); });
  }, [chain, strategy, runAnalysis]);

  const strikes = React.useMemo(() => {
    if (!chain?.chain) return [];
    const map = new Map<number, { ce?: any; pe?: any }>();
    for (const c of chain.chain) {
      const k = Number(c.strike);
      const row = map.get(k) ?? {};
      if (String(c.option).toUpperCase() === "CE") row.ce = c;
      else row.pe = c;
      map.set(k, row);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [chain]);

  const atmStrike = chain?.metrics?.atm_strike ?? null;
  const mp = chain?.maxPain;
  const oi = chain?.oiBuildup;
  const payoff = analysis?.payoff;
  const greeks = analysis?.greeks?.portfolio_greeks;
  const margin = analysis?.margin;
  const ivA = analysis?.iv_analytics;
  const maxPainTable = React.useMemo(() => {
    const t = mp?.pain_table ?? [];
    return t.length ? [...t].sort((a: any, b: any) => a.total_pain - b.total_pain).slice(0, 3) : [];
  }, [mp]);

  return (
    <div className="space-y-5">
      <SectionTitle
        title="F&O Intelligence Centre"
        eyebrow="MODULE B · OPTIONS RESEARCH"
        subtitle="Expiry-wise option chain, PCR, max pain and OI-buildup classification, Black-Scholes greeks, and a 10-strategy payoff laboratory (max profit/loss, breakevens, payoff graph, approximate margin, greeks exposure, spot-shock scenarios)."
        right={
          <div className="flex flex-wrap items-center gap-2">
            <SimBadge />
            <Input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} onKeyDown={(e) => { if (e.key === "Enter") onSymbolCommit(); }} className="w-32 font-mono h-9" aria-label="F&O symbol" />
            {chain?.expiries?.length > 0 && (
              <select value={expiry} onChange={(e) => { const v = e.target.value; setExpiry(v); void loadChain(symbol, v); }} className="h-9 rounded-md border bg-background px-2 text-xs" aria-label="Expiry">
                {chain.expiries.map((x: string) => <option key={x} value={x}>{String(x).slice(0, 10)}</option>)}
              </select>
            )}
            <Button size="sm" variant="outline" onClick={onSymbolCommit} disabled={loading}><RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? "animate-spin" : ""}`} />Load</Button>
          </div>
        }
      />

      {error && <NoticeBox kind="warn"><b>Chain load failed:</b> {error.message}</NoticeBox>}
      {loading && !chain && <Loading rows={4} />}

      {chain && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card><CardContent className="pt-4">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Underlying · {chain.symbol}</div>
              <div className="num text-xl font-semibold mt-1">{fmt.inr(chain.spot, 2)}</div>
              <div className="text-[11px] text-muted-foreground mt-1">Expiry {String(chain.selectedExpiry ?? "").slice(0, 10)} · source <b>{chain.source}</b> · label <b>{chain.label}</b></div>
            </CardContent></Card>
            <Card><CardContent className="pt-4">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">PCR (OI) · {fmt.num(chain.metrics?.pcr)}</div>
              <div className="text-sm font-medium mt-1">{chain.metrics?.oi_interpretation}</div>
              <div className="text-[11px] text-muted-foreground mt-1">Max Call OI {chain.metrics?.max_call_oi_strike ?? "—"} · Max Put OI {chain.metrics?.max_put_oi_strike ?? "—"}</div>
            </CardContent></Card>
            <Card><CardContent className="pt-4">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Max pain (derived from chain OI)</div>
              <div className="num text-xl font-semibold mt-1">{mp?.max_pain_strike != null ? fmt.inr(mp.max_pain_strike) : "—"}</div>
              <div className="text-[11px] text-muted-foreground mt-1">{mp?.source} · not an exchange value, not a price target</div>
            </CardContent></Card>
            <Card><CardContent className="pt-4">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">ATM IV · skew</div>
              <div className="num text-xl font-semibold mt-1">{chain.metrics?.atm_iv != null ? `${(Number(chain.metrics.atm_iv) * 100).toFixed(1)}%` : "—"}</div>
              <div className="text-[11px] text-muted-foreground mt-1">IV rank/percentile: {ivA?.iv_percentile != null ? `${fmt.num(ivA.iv_percentile, 1)} / ${fmt.num(ivA.iv_rank, 1)}` : "UNAVAILABLE — needs ≥60 days of ATM IV history"}</div>
            </CardContent></Card>
          </div>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Option chain — strike-wise CE / PE (OI, ΔOI, volume, IV, bid/ask)</CardTitle></CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-right">CE OI</TableHead><TableHead className="text-right">CE OI chg</TableHead>
                    <TableHead className="text-right">CE Vol</TableHead><TableHead className="text-right">CE IV</TableHead>
                    <TableHead className="text-right">CE Bid/Ask</TableHead><TableHead className="text-right">CE LTP</TableHead>
                    <TableHead className="text-center">Strike</TableHead>
                    <TableHead className="text-right">PE LTP</TableHead><TableHead className="text-right">PE Bid/Ask</TableHead>
                    <TableHead className="text-right">PE IV</TableHead><TableHead className="text-right">PE Vol</TableHead>
                    <TableHead className="text-right">PE OI chg</TableHead><TableHead className="text-right">PE OI</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {strikes.map(([k, pair]) => {
                    const ce = pair.ce, pe = pair.pe;
                    const isAtm = atmStrike != null && Number(atmStrike) === Number(k);
                    return (
                      <TableRow key={k} className={isAtm ? "bg-primary/10" : undefined}>
                        <TableCell className="text-right tabular-nums">{fmt.num(ce?.oi, 0)}</TableCell>
                        <TableCell className={`text-right tabular-nums ${pnlCls(Number(ce?.oi - (ce?.oi_prev ?? ce?.oi ?? 0)))}`}>{fmt.num(ce?.oi != null && ce?.oi_prev != null ? ce.oi - ce.oi_prev : null, 0)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.num(ce?.volume, 0)}</TableCell>
                        <TableCell className="text-right tabular-nums">{ce?.iv != null ? `${(Number(ce.iv) * 100).toFixed(1)}%` : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums text-xs">{ce?.bid != null && ce?.ask != null ? `${fmt.num(ce.bid, 2)} / ${fmt.num(ce.ask, 2)}` : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.num(ce?.ltp, 2)}</TableCell>
                        <TableCell className={`text-center num font-semibold ${isAtm ? "text-primary" : ""}`}>{fmt.num(k, 0)}{isAtm ? " · ATM" : ""}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.num(pe?.ltp, 2)}</TableCell>
                        <TableCell className="text-right tabular-nums text-xs">{pe?.bid != null && pe?.ask != null ? `${fmt.num(pe.bid, 2)} / ${fmt.num(pe.ask, 2)}` : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{pe?.iv != null ? `${(Number(pe.iv) * 100).toFixed(1)}%` : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.num(pe?.volume, 0)}</TableCell>
                        <TableCell className={`text-right tabular-nums ${pnlCls(Number(pe?.oi - (pe?.oi_prev ?? pe?.oi ?? 0)))}`}>{fmt.num(pe?.oi != null && pe?.oi_prev != null ? pe.oi - pe.oi_prev : null, 0)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.num(pe?.oi, 0)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <div className="text-[11px] text-muted-foreground mt-2">{chain.notice} · {chain.metrics?.note}</div>
            </CardContent>
          </Card>

          {oi && (
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">OI buildup classification (price × OI direction)</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex flex-wrap gap-2">
                  {Object.entries(oi.summary ?? {}).map(([state, count]) => (
                    <Badge key={state} variant="outline" className="text-[10px] tracking-wider">{state.replace(/_/g, " ")}: {Number(count)}</Badge>
                  ))}
                </div>
                <div className="flex flex-wrap gap-4 text-muted-foreground">
                  <span>CE dominant: <b className="text-foreground">{oi.by_option?.CE?.dominant ?? "—"}</b></span>
                  <span>PE dominant: <b className="text-foreground">{oi.by_option?.PE?.dominant ?? "—"}</b></span>
                </div>
                <div className="text-muted-foreground">{oi.note}</div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Strategy laboratory</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <select value={strategy} onChange={(e) => setStrategy(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm" aria-label="Option strategy">
                  {STRATEGIES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
                <Button size="sm" variant="outline" onClick={() => runAnalysis(chain, strategy)} disabled={analyzing}>{analyzing ? "Analyzing…" : "Re-run analysis"}</Button>
                <span className="text-[11px] text-muted-foreground">Template legs are built from the loaded chain (ATM ± n strikes); payoff uses the whole-portfolio engine.</span>
              </div>
              {analysisErr && <NoticeBox kind="warn">{analysisErr}</NoticeBox>}
              {analysis?.status === "REJECTED" && (
                <NoticeBox kind="warn"><b>Leg validation failed:</b> {(analysis.validation?.errors ?? []).join("; ")}</NoticeBox>
              )}
              {analysis?.status === "OK" && (
                <>
                  <div className="grid gap-3 lg:grid-cols-2">
                    <div className="space-y-2">
                      <div className="grid grid-cols-3 gap-2">
                        <div className="rounded-lg border p-2"><div className="text-[10px] uppercase text-muted-foreground">Max profit (range)</div><div className="num text-sm font-semibold text-emerald-600 dark:text-emerald-400">{fmt.inr(payoff?.max_profit_in_range)}</div></div>
                        <div className="rounded-lg border p-2"><div className="text-[10px] uppercase text-muted-foreground">Max loss (range)</div><div className="num text-sm font-semibold text-rose-600 dark:text-rose-400">{fmt.inr(payoff?.max_loss_in_range)}</div></div>
                        <div className="rounded-lg border p-2"><div className="text-[10px] uppercase text-muted-foreground">Breakevens</div><div className="num text-sm font-semibold">{(payoff?.breakevens ?? []).map((b: number) => fmt.num(b, 2)).join(", ") || "—"}</div></div>
                      </div>
                      <PayoffChart curve={payoff?.curve ?? []} spot={Number(chain.spot)} />
                      <div className="text-[11px] text-muted-foreground">{payoff?.note}</div>
                      {(payoff?.warnings ?? []).map((w: string, i: number) => (
                        <div key={i} className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">⚠ {w}</div>
                      ))}
                      <div className="text-[11px] text-muted-foreground">Risk profile: <b className="text-foreground">{analysis.margin_profile}</b> · defined risk: <b className="text-foreground">{String(analysis.defined_risk)}</b></div>
                    </div>
                    <div className="space-y-3">
                      <div>
                        <div className="text-xs font-semibold mb-1">Portfolio greeks (lot-scaled)</div>
                        <div className="grid grid-cols-4 gap-2">
                          {([["Delta", greeks?.delta], ["Gamma", greeks?.gamma], ["Theta / day", greeks?.theta], ["Vega / 1% IV", greeks?.vega]] as Array<[string, any]>).map(([l, v]) => (
                            <div key={l} className="rounded-lg border p-2"><div className="text-[10px] text-muted-foreground">{l}</div><div className="num text-sm font-semibold">{v != null ? fmt.num(Number(v), 3) : "—"}</div></div>
                          ))}
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-1">{analysis.greeks?.note}</div>
                      </div>
                      <div>
                        <div className="text-xs font-semibold mb-1">Margin estimate (approximation)</div>
                        <div className="text-sm">Total ≈ <b>{fmt.inr(margin?.margin_total_approx)}</b> <span className="text-xs text-muted-foreground">· net premium {fmt.inr(margin?.net_premium)} (paid {fmt.inr(margin?.premium_paid)} / received {fmt.inr(margin?.premium_received)})</span></div>
                        <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">{margin?.warning}</div>
                      </div>
                      <div>
                        <div className="text-xs font-semibold mb-1">IV analytics &amp; expiry risk</div>
                        <div className="text-[11px] text-muted-foreground space-y-0.5">
                          <div>ATM IV {ivA?.atm_iv != null ? `${(Number(ivA.atm_iv) * 100).toFixed(1)}%` : "—"} · skew {ivA?.iv_skew != null ? fmt.num(ivA.iv_skew, 4) : "—"} · rank/percentile {ivA?.iv_rank != null ? `${fmt.num(ivA.iv_rank, 1)} / ${fmt.num(ivA.iv_percentile, 1)}` : "UNAVAILABLE (insufficient IV history)"}</div>
                          <div>{ivA?.note}</div>
                          <div>DTE {analysis.expiry_risk?.dte_days ?? "—"} · gamma risk {analysis.expiry_risk?.gamma_risk}</div>
                          <div>{analysis.expiry_risk?.theta_note}</div>
                          {analysis.expiry_risk?.vol_crush && <div className="text-amber-700 dark:text-amber-300">{analysis.expiry_risk.vol_crush}</div>}
                          <div>{analysis.expiry_risk?.physical_settlement} · {analysis.expiry_risk?.rollover}</div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold mb-1">Scenario analysis — expiry P&amp;L at spot shocks</div>
                    <Table>
                      <TableHeader><TableRow>
                        <TableHead>Spot shock</TableHead><TableHead className="text-right">Spot</TableHead><TableHead className="text-right">Expiry P&amp;L</TableHead>
                      </TableRow></TableHeader>
                      <TableBody>
                        {(analysis.scenarios ?? []).map((s: any) => (
                          <TableRow key={s.spot_pct}>
                            <TableCell className="text-xs">{s.spot_pct > 0 ? "+" : ""}{s.spot_pct}%</TableCell>
                            <TableCell className="text-right tabular-nums">{fmt.num(s.spot, 2)}</TableCell>
                            <TableCell className={`text-right tabular-nums ${pnlCls(Number(s.expiry_pnl ?? 0))}`}>{fmt.inr(s.expiry_pnl)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    <div className="text-[11px] text-muted-foreground mt-1">{analysis.scenario_note}</div>
                  </div>
                </>
              )}
              {!analysis && !analysisErr && analyzing && <Loading rows={2} />}
            </CardContent>
          </Card>

          {maxPainTable.length > 0 && (
            <div className="text-[11px] text-muted-foreground">
              Lowest writer-payout strikes (max-pain candidates): {maxPainTable.map((r: any) => `${fmt.num(r.strike, 0)} (${fmt.inr(r.total_pain)})`).join(" · ")} — {mp?.method}.
            </div>
          )}

          <NoticeBox kind="warn">
            <b>Data integrity:</b> this chain is generated from the deterministic <b>SIMULATED</b> mock generator around the latest labeled spot (source {chain.source}). It is NOT live exchange option-chain data; no free, legally accessible live NSE chain source is integrated. Greeks use European Black-Scholes with r = 6.5% and no dividend yield (documented approximation — Indian index options are European, stock options are physically settled). Margin is an approximation, not SPAN.
          </NoticeBox>
        </>
      )}

      {!chain && !loading && !error && <NoticeBox kind="warn">No labeled chain for {symbol}. It needs a F&O-eligible instrument (e.g. NIFTY50, BANKNIFTY, RELIANCE).</NoticeBox>}
    </div>
  );
}
