"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, fmt, Loading, MockBadge, NoticeBox, SectionTitle } from "./shared";
import { ScanSearch } from "lucide-react";

export function Scanner({ onSendToCommittee }: { onSendToCommittee: (symbol: string) => void }) {
  const [data, setData] = React.useState<any>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<Error | null>(null);

  const load = React.useCallback(async () => {
    try { const d = await api("/api/scan"); if (d.run) setData(d); } catch {}
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void load; }) }, [load]);

  const runScan = async () => {
    setBusy(true); setError(null);
    try { setData(await api("/api/scan", { method: "POST", body: JSON.stringify({ topN: 12 }) })); }
    catch (e) { setError(e as Error); }
    setBusy(false);
  };

  const results = data?.results?.results ?? data?.results;

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Stock Discovery Scanner"
        subtitle="Transparent, configurable scoring across all seeded NSE equities: breakout/breakdown, volume anomaly, momentum, relative strength vs NIFTY, trend quality, volatility regime. A high rank is attention priority — never a probability of profit."
        right={<div className="flex gap-2 items-center"><MockBadge /><Button onClick={runScan} disabled={busy}><ScanSearch className="h-4 w-4 mr-1" />{busy ? "Scanning…" : "Run Scan"}</Button></div>}
      />
      {error && <NoticeBox kind="warn">{error.message}</NoticeBox>}

      {results?.length ? (
        <>
          <div className="text-xs text-muted-foreground">
            Last run {fmt.time(data?.run?.ts)} · universe {data?.run?.universeSize} · {data?.run?.durationMs}ms
            {data?.results?.skipped?.length ? ` · skipped (insufficient data): ${data.results.skipped.length}` : ""}
          </div>
          <Card>
            <CardContent className="pt-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Symbol</TableHead>
                    <TableHead className="text-right">Score</TableHead>
                    <TableHead className="text-right">Close</TableHead>
                    <TableHead className="text-right">20d ret</TableHead>
                    <TableHead className="text-right">RS vs NIFTY</TableHead>
                    <TableHead className="text-right">Vol ×</TableHead>
                    <TableHead>Flags</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {results.map((r: any, i: number) => (
                    <TableRow key={r.symbol}>
                      <TableCell className="text-muted-foreground">{i + 1}</TableCell>
                      <TableCell className="font-medium">{r.symbol}</TableCell>
                      <TableCell className="text-right tabular-nums font-semibold">{r.composite.toFixed(1)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmt.inr(r.close, 2)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmt.pct(r.metrics.ret_20d_pct)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmt.pct(r.metrics.rs_vs_index_pct)}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmt.num(r.metrics.vol_ratio)}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {r.flags.slice(0, 3).map((f: string) => <Badge key={f} variant="outline" className="text-[9px]">{f.replace(/_/g, " ")}</Badge>)}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Button variant="outline" size="sm" onClick={() => onSendToCommittee(r.symbol)}>Committee →</Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Score transparency — component weights (configurable)</CardTitle></CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2">
                {Object.entries(data?.results?.weights ?? {}).map(([k, v]: any) => (
                  <Badge key={k} variant="outline" className="text-[10px]">{k.replace(/_/g, " ")}: {v}</Badge>
                ))}
              </div>
              <p className="text-xs text-muted-foreground mt-2">{data?.results?.note}</p>
            </CardContent>
          </Card>
        </>
      ) : (
        <NoticeBox>No scan results yet — press <b>Run Scan</b>. The scanner reads the seeded MOCK daily bars for {""}all equities and ranks candidates with published weights.</NoticeBox>
      )}
    </div>
  );
}
