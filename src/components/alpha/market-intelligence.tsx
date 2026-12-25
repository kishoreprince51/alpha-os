"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, fmt, Loading, MockBadge, NoticeBox, SectionTitle, pnlCls } from "./shared";
import { RefreshCw, FileText } from "lucide-react";

const REPORT_LABELS: Record<string, string> = {
  PRE_MARKET: "Pre-market briefing",
  INTRADAY: "Intraday intelligence report",
  POST_MARKET: "Post-market report",
  WEEKLY_REVIEW: "Weekly market review",
  SECTOR_ROTATION: "Sector rotation report",
  FNO_POSITIONING: "F&O positioning report",
};

function heatStyle(v: number | null | undefined): React.CSSProperties {
  if (v == null || !Number.isFinite(Number(v))) return {};
  const n = Number(v);
  const a = Math.min(0.32, Math.max(0.04, Math.abs(n) / 18));
  return { backgroundColor: n >= 0 ? `rgba(16,185,129,${a})` : `rgba(239,68,68,${a})` };
}

function trendTone(t: string | undefined): string {
  const s = String(t ?? "").toUpperCase();
  if (s.includes("BULL") || s.includes("UP")) return "text-emerald-600 dark:text-emerald-400";
  if (s.includes("BEAR") || s.includes("DOWN")) return "text-rose-600 dark:text-rose-400";
  return "text-muted-foreground";
}

/**
 * Market Intelligence Centre (Module D): index overview, breadth, new
 * highs/lows, volume participation, sector heatmap/rotation, a transparent
 * regime block (inputs, methodology, heuristic confidence, descriptive
 * historical validation, timestamp), honest institutional-activity status and
 * automated reports fed to the office noticeboard.
 */
export function MarketIntelligence() {
  const [intel, setIntel] = React.useState<any>(null);
  const [reports, setReports] = React.useState<any[]>([]);
  const [kinds, setKinds] = React.useState<string[]>(Object.keys(REPORT_LABELS));
  const [kind, setKind] = React.useState("POST_MARKET");
  const [report, setReport] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(true);
  const [generating, setGenerating] = React.useState(false);
  const [error, setError] = React.useState<Error | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const d = await api("/api/market-intelligence");
      setIntel(d.intel);
      setReports(d.reports ?? []);
      if (Array.isArray(d.reportKinds) && d.reportKinds.length) setKinds(d.reportKinds);
    } catch (e) { setError(e as Error); }
    setLoading(false);
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void load(); }); }, [load]);

  const generate = async () => {
    setGenerating(true); setError(null);
    try {
      const d = await api("/api/market-intelligence", { method: "POST", body: JSON.stringify({ kind }) });
      setReport(d.report);
      await load();
    } catch (e) { setError(e as Error); }
    setGenerating(false);
  };

  const indices: any[] = intel?.indices?.rows ?? [];
  const reg = intel?.regime ?? {};
  const br = intel?.breadth ?? {};
  const hl = intel?.highs_lows ?? {};
  const vol = intel?.volume_participation ?? {};
  const sec = intel?.sectors ?? {};
  const inst = intel?.institutional_activity ?? {};
  const fresh = intel?.data_freshness ?? {};

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Market Intelligence Centre"
        eyebrow="MODULE D · UNIFIED MARKET VIEW"
        subtitle="Index overview, breadth, highs/lows, volume participation, sector heatmap & rotation, a rule-based market regime with methodology/confidence/historical validation, and automated reports that feed the AI office."
        right={
          <div className="flex flex-wrap items-center gap-2">
            <MockBadge />
            <Button variant="outline" size="sm" onClick={load} disabled={loading}><RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? "animate-spin" : ""}`} />Refresh</Button>
          </div>
        }
      />
      {error && <NoticeBox kind="warn"><b>{error.message}</b></NoticeBox>}
      {loading && !intel && <Loading rows={5} />}

      {intel && (
        <>
          <div className="text-[11px] text-muted-foreground">
            Data label <b>{intel.label}</b> · latest bar {fmt.time(fresh.latest_bar_ts)} · {fresh.index_symbols} indices · {fresh.universe_symbols} universe symbols{fresh.universe_symbols_skipped ? ` (${fresh.universe_symbols_skipped} skipped)` : ""} · lookback {intel.lookback}d · source {fresh.source} · computed {fmt.time(intel.generated_at)}
          </div>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Index overview</CardTitle></CardHeader>
            <CardContent>
              {!intel.indices?.available ? (
                <div className="text-xs text-muted-foreground">No index history available in the local store.</div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {indices.map((r) => (
                    <div key={r.symbol} className="rounded-lg border p-3">
                      <div className="flex items-center justify-between">
                        <div className="text-xs font-semibold tracking-wide">{r.symbol}</div>
                        <Badge variant="outline" className={`text-[9px] tracking-wider ${trendTone(r.trend)}`}>{String(r.trend ?? "—").replace(/_/g, " ")}</Badge>
                      </div>
                      <div className="num text-lg font-semibold mt-1">{fmt.num(r.close, 2)}</div>
                      <div className={`num text-xs ${pnlCls(Number(r.change_pct ?? 0))}`}>{fmt.pct(r.change_pct)} today</div>
                      <div className="mt-1.5 flex gap-3 text-[11px] text-muted-foreground">
                        <span>5d <b className={pnlCls(Number(r.ret_5d_pct ?? 0))}>{fmt.pct(r.ret_5d_pct)}</b></span>
                        <span>20d <b className={pnlCls(Number(r.ret_20d_pct ?? 0))}>{fmt.pct(r.ret_20d_pct)}</b></span>
                        <span>60d <b className={pnlCls(Number(r.ret_60d_pct ?? 0))}>{fmt.pct(r.ret_60d_pct)}</b></span>
                      </div>
                      <div className="text-[10px] text-muted-foreground mt-1">last bar {String(r.last_ts ?? "").slice(0, 10)} · {r.data_points} bars</div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Market regime engine</CardTitle></CardHeader>
              <CardContent className="space-y-2 text-xs">
                {!reg.available ? (
                  <div className="text-muted-foreground">Regime unavailable: {reg.reason}</div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline" className="text-[11px] font-bold tracking-wider">{String(reg.regime ?? "").replace(/_/g, " ")}</Badge>
                      <Badge variant="outline" className="text-[10px]">vol: {String(reg.vol_state ?? "—").replace(/_/g, " ")}</Badge>
                      <span className="text-muted-foreground">confidence <b className="text-foreground">{fmt.num(reg.confidence, 1)}</b> (heuristic, not a probability)</span>
                    </div>
                    <div className="text-muted-foreground">
                      {reg.symbol} close <b className="text-foreground">{fmt.num(reg.index_close, 2)}</b> · 60d {fmt.pct(reg.ret_60d_pct)} · India VIX <b className="text-foreground">{reg.vix != null ? fmt.num(reg.vix, 2) : "n/a"}</b> · EMA separation {reg.ema_separation_pct != null ? `${fmt.num(reg.ema_separation_pct, 2)}%` : "—"}
                    </div>
                    <ul className="list-disc pl-4 text-muted-foreground space-y-0.5">
                      {(reg.reasons ?? []).map((r: string, i: number) => <li key={i}>{r}</li>)}
                    </ul>
                    <div className="text-[11px] text-muted-foreground">
                      <div><b>Inputs:</b> {(reg.methodology?.inputs ?? []).join(" · ")}</div>
                      <div><b>Rules:</b> {(reg.methodology?.rules ?? []).join(" · ")}</div>
                      <div><b>Model:</b> {reg.methodology?.model}</div>
                      <div><b>Confidence basis:</b> {reg.confidence_basis}</div>
                      <div>as of bar {String(reg.as_of ?? "").slice(0, 10)} · computed {fmt.time(reg.computed_at)}</div>
                    </div>
                    {reg.historical_validation?.available ? (
                      <div>
                        <div className="font-semibold mb-1">Descriptive historical check ({reg.historical_validation.points} past points, {reg.historical_validation.horizon_bars}-bar forward return)</div>
                        <Table>
                          <TableHeader><TableRow>
                            <TableHead>Regime</TableHead><TableHead className="text-right">Samples</TableHead>
                            <TableHead className="text-right">Mean fwd</TableHead><TableHead className="text-right">Positive</TableHead>
                          </TableRow></TableHeader>
                          <TableBody>
                            {Object.entries(reg.historical_validation.by_regime ?? {}).map(([name, s]: any) => (
                              <TableRow key={name}>
                                <TableCell className="text-[11px]">{name.replace(/_/g, " ")}</TableCell>
                                <TableCell className="text-right tabular-nums">{s.samples}</TableCell>
                                <TableCell className={`text-right tabular-nums ${pnlCls(Number(s.mean_forward_5d_return_pct ?? 0))}`}>{fmt.pct(s.mean_forward_5d_return_pct)}</TableCell>
                                <TableCell className="text-right tabular-nums">{fmt.num(s.positive_pct, 1)}%</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                        <div className="text-[10px] text-muted-foreground mt-1">{reg.historical_validation.note}</div>
                      </div>
                    ) : <div className="text-[11px] text-muted-foreground">Historical validation unavailable on this history.</div>}
                  </>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Breadth, participation &amp; volatility inputs</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-xs">
                {br.available === false ? (
                  <div className="text-muted-foreground">Breadth unavailable: {br.reason ?? br.note ?? "insufficient history"}</div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-lg border p-2"><div className="text-[10px] text-muted-foreground">Advancers</div><div className="num text-base font-semibold text-emerald-600 dark:text-emerald-400">{br.advancers ?? "—"}</div></div>
                      <div className="rounded-lg border p-2"><div className="text-[10px] text-muted-foreground">Decliners</div><div className="num text-base font-semibold text-rose-600 dark:text-rose-400">{br.decliners ?? "—"}</div></div>
                      <div className="rounded-lg border p-2"><div className="text-[10px] text-muted-foreground">Unchanged</div><div className="num text-base font-semibold">{br.unchanged ?? "—"}</div></div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded-lg border p-2"><div className="text-[10px] text-muted-foreground">A/D ratio</div><div className="font-semibold">{fmt.num(br.advance_decline_ratio, 2)}</div></div>
                      <div className="rounded-lg border p-2"><div className="text-[10px] text-muted-foreground">Breadth positive</div><div className="font-semibold">{br.breadth_pct_positive != null ? `${fmt.num(br.breadth_pct_positive, 1)}%` : "—"}</div></div>
                      <div className="rounded-lg border p-2"><div className="text-[10px] text-muted-foreground">Above 20-SMA</div><div className="font-semibold">{br.pct_above_sma_short != null ? `${fmt.num(br.pct_above_sma_short, 1)}%` : "—"}</div></div>
                      <div className="rounded-lg border p-2"><div className="text-[10px] text-muted-foreground">Above long SMA</div><div className="font-semibold">{br.pct_above_sma_long != null ? `${fmt.num(br.pct_above_sma_long, 1)}%` : "—"}</div></div>
                    </div>
                    <div className="text-[10px] text-muted-foreground">Counted {br.symbols_counted ?? "—"} symbols · lookback {br.lookback ?? intel.lookback}d · {br.note}</div>
                  </>
                )}
                <div className="border-t pt-2 space-y-1">
                  <div className="font-semibold">New highs / lows</div>
                  {hl.available ? (
                    <div className="text-muted-foreground">
                      52w highs/lows: <b className="text-emerald-600 dark:text-emerald-400">{hl.new_highs_52w}</b> / <b className="text-rose-600 dark:text-rose-400">{hl.new_lows_52w}</b> · 20d highs/lows: <b>{hl.new_highs_20d}</b> / <b>{hl.new_lows_20d}</b> across {hl.symbols_counted} symbols
                      <div className="text-[10px]">{hl.method}</div>
                    </div>
                  ) : <div className="text-muted-foreground">{hl.reason}</div>}
                </div>
                <div className="border-t pt-2 space-y-1">
                  <div className="font-semibold">Volume participation</div>
                  {vol.available ? (
                    <div className="text-muted-foreground">
                      Average volume ratio <b className="text-foreground">{fmt.num(vol.avg_volume_ratio, 2)}×</b> · <b className="text-foreground">{fmt.num(vol.pct_symbols_above_avg_volume, 1)}%</b> of {vol.symbols_counted} symbols above their 20-bar average
                      <div className="text-[10px]">{vol.method}</div>
                    </div>
                  ) : <div className="text-muted-foreground">{vol.reason}</div>}
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Sector heatmap &amp; rotation</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {!sec.available ? (
                <div className="text-xs text-muted-foreground">{sec.reason}</div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2 text-[11px]">
                    <span className="text-muted-foreground">Leaders:</span>
                    {(sec.rotation?.leaders ?? []).map((s: string) => <Badge key={s} variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-700 dark:text-emerald-300">{s}</Badge>)}
                    <span className="text-muted-foreground ml-2">Laggards:</span>
                    {(sec.rotation?.laggards ?? []).map((s: string) => <Badge key={s} variant="outline" className="text-[10px] border-rose-500/40 text-rose-700 dark:text-rose-300">{s}</Badge>)}
                  </div>
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader><TableRow>
                        <TableHead>#</TableHead><TableHead>Sector</TableHead>
                        <TableHead className="text-right">Avg {sec.lookback}d return</TableHead>
                        <TableHead className="text-right">RS vs index</TableHead>
                        <TableHead className="text-right">Advance ratio</TableHead>
                        <TableHead className="text-right">Above 20-SMA</TableHead>
                        <TableHead className="text-right">Symbols</TableHead>
                      </TableRow></TableHeader>
                      <TableBody>
                        {(sec.sectors ?? []).map((r: any) => (
                          <TableRow key={r.sector}>
                            <TableCell className="text-muted-foreground text-xs">{r.rank}</TableCell>
                            <TableCell className="text-xs font-medium">{r.sector}</TableCell>
                            <TableCell className={`text-right tabular-nums ${pnlCls(Number(r.avg_return_pct ?? 0))}`} style={heatStyle(r.avg_return_pct)}>{fmt.pct(r.avg_return_pct)}</TableCell>
                            <TableCell className={`text-right tabular-nums ${pnlCls(Number(r.relative_strength_vs_index_pct ?? 0))}`} style={heatStyle(r.relative_strength_vs_index_pct)}>{fmt.pct(r.relative_strength_vs_index_pct)}</TableCell>
                            <TableCell className="text-right tabular-nums">{fmt.num(r.advance_ratio, 2)}</TableCell>
                            <TableCell className="text-right tabular-nums">{fmt.num(r.pct_above_sma20, 1)}%</TableCell>
                            <TableCell className="text-right tabular-nums">{r.symbols}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <div className="text-[11px] text-muted-foreground">{sec.rotation?.note} {sec.note}</div>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Institutional activity (FII / DII)</CardTitle></CardHeader>
            <CardContent>
              {inst.available ? (
                <div className="text-xs">{JSON.stringify(inst)}</div>
              ) : (
                <NoticeBox kind="warn">
                  <b>UNAVAILABLE — not estimated:</b> {inst.reason} Source: {inst.source}. Exchange-published FII/DII cash and derivatives positioning is not available from a free, compliant feed in this deployment, so no value is shown or fabricated.
                </NoticeBox>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Automated market reports (AI-office feed)</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <select value={kind} onChange={(e) => setKind(e.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm" aria-label="Report kind">
                  {kinds.map((k) => <option key={k} value={k}>{REPORT_LABELS[k] ?? k}</option>)}
                </select>
                <Button onClick={generate} disabled={generating}><FileText className="h-4 w-4 mr-1" />{generating ? "Generating…" : "Generate report"}</Button>
                <span className="text-[11px] text-muted-foreground">Deterministic, generated from the current intelligence payload; saved as a MarketReport and posted to the office noticeboard for the AI CEO / committee.</span>
              </div>
              {report && (
                <div className="rounded-lg border">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-[11px] text-muted-foreground">
                    <span><b className="text-foreground">{report.title}</b> · {report.kind} · {fmt.time(report.generatedAt)}</span>
                    <span>data label {report.data_label}</span>
                  </div>
                  <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap p-3 text-[11px] leading-relaxed font-mono">{report.body}</pre>
                </div>
              )}
              <div>
                <div className="text-xs font-semibold mb-1">Recent stored reports</div>
                {reports.length === 0 ? (
                  <div className="text-[11px] text-muted-foreground">No reports generated yet.</div>
                ) : (
                  <Table>
                    <TableHeader><TableRow><TableHead>Generated</TableHead><TableHead>Kind</TableHead><TableHead>Title</TableHead><TableHead>Label</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {reports.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="text-[11px] text-muted-foreground">{fmt.time(r.generatedAt)}</TableCell>
                          <TableCell className="text-xs">{r.kind}</TableCell>
                          <TableCell className="text-xs">{r.title}</TableCell>
                          <TableCell className="text-[11px] text-muted-foreground">{r.dataLabel}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            </CardContent>
          </Card>

          <NoticeBox>
            <b>Limitations:</b>
            <ul className="list-disc pl-4 mt-1 space-y-0.5">
              {(intel.limitations ?? []).map((l: string, i: number) => <li key={i}>{l}</li>)}
            </ul>
          </NoticeBox>
        </>
      )}
    </div>
  );
}
