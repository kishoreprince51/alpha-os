"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, fmt, Loading, MockBadge, NoticeBox, UnofficialBadge, pnlCls, SectionTitle } from "./shared";
import { RefreshCw, Globe } from "lucide-react";

export function MarketMonitor() {
  const [data, setData] = React.useState<any>(null);
  const [yahoo, setYahoo] = React.useState<any>(null);
  const [yahooBusy, setYahooBusy] = React.useState(false);
  const [error, setError] = React.useState<Error | null>(null);
  const [tick, setTick] = React.useState(0);

  const load = React.useCallback(async () => {
    try { setData(await api("/api/market/monitor")); setError(null); }
    catch (e) { setError(e as Error); }
  }, []);

  React.useEffect(() => {
    queueMicrotask(() => { void load(); });
    const iv = setInterval(load, 5000);
    return () => clearInterval(iv);
  }, [load]);

  const testYahoo = async () => {
    setYahooBusy(true);
    try {
      const res = await api("/api/market/monitor", { method: "POST", body: JSON.stringify({ symbol: "RELIANCE" }) });
      setYahoo(res);
    } catch (e: any) {
      setYahoo({ ok: false, error: e.message, note: "Yahoo unavailable — DATA UNAVAILABLE shown instead of inventing prices." });
    }
    setYahooBusy(false);
  };

  if (error) return <div className="space-y-4"><SectionTitle title="Live Market Monitor" /><NoticeBox kind="warn">{error.message}</NoticeBox></div>;
  if (!data) return <Loading rows={8} />;

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Live Market Monitor"
        subtitle={`Simulated session: ${data.marketStatus?.session?.replace(/_/g, " ")} (IST ${data.marketStatus?.istTime}). Ticks are deterministic SIMULATED updates around the last seeded close — never a real feed.`}
        right={<div className="flex gap-2"><MockBadge /><Button variant="outline" size="sm" onClick={load}><RefreshCw className="h-4 w-4 mr-1" /> Refresh now</Button></div>}
      />

      {data.vix && (
        <Card className="p-4">
          <div className="flex items-center gap-6">
            <div>
              <div className="text-xs text-muted-foreground">INDIA VIX (MOCK)</div>
              <div className="text-2xl font-semibold tabular-nums">{fmt.num(data.vix.price)}</div>
            </div>
            <div className={`text-sm ${pnlCls(data.vix.changePct)}`}>{fmt.pct(data.vix.changePct)} vs prev close</div>
            <Badge variant="outline" className="text-[10px]">{data.vix.price > 18 ? "ELEVATED VOL" : data.vix.price < 11 ? "LOW VOL" : "NORMAL VOL"}</Badge>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-sm">Watchlist & Indices (refreshes every 5s)</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Symbol</TableHead>
                <TableHead className="text-right">Last (SIM)</TableHead>
                <TableHead className="text-right">Seed Close</TableHead>
                <TableHead className="text-right">Change</TableHead>
                <TableHead className="text-right">Day Range</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Bar Age</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((r: any) => (
                <TableRow key={r.symbol}>
                  <TableCell className="font-medium">{r.symbol}<div className="text-[10px] text-muted-foreground">{r.name}</div></TableCell>
                  <TableCell className="text-right tabular-nums">{fmt.inr(r.price, 2)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{fmt.inr(r.basePrice, 2)}</TableCell>
                  <TableCell className={`text-right tabular-nums ${pnlCls(r.changePct)}`}>{fmt.pct(r.changePct)}</TableCell>
                  <TableCell className="text-right tabular-nums text-xs text-muted-foreground">{fmt.inr(r.dayLow, 2)}–{fmt.inr(r.dayHigh, 2)}</TableCell>
                  <TableCell><Badge variant="outline" className="text-[10px]">{r.label}</Badge></TableCell>
                  <TableCell className="text-xs text-muted-foreground">{fmt.ago(r.barTs)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-sm flex items-center gap-2"><Globe className="h-4 w-4 text-orange-500" /> Unofficial Yahoo Quote (informational only)</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={testYahoo} disabled={yahooBusy}>
              {yahooBusy ? "Testing…" : "Fetch UNOFFICIAL RELIANCE quote from Yahoo"}
            </Button>
            {yahoo?.ok && <UnofficialBadge />}
          </div>
          {yahoo?.ok ? (
            <div className="text-sm">
              <span className="font-semibold tabular-nums">{fmt.inr(yahoo.quote.price, 2)}</span>
              <span className="text-xs text-muted-foreground"> · {yahoo.quote.exchange} · {yahoo.label}</span>
            </div>
          ) : yahoo ? (
            <NoticeBox kind="warn"><b>DATA UNAVAILABLE:</b> {yahoo.error}. {yahoo.note}</NoticeBox>
          ) : null}
          <NoticeBox>
            Yahoo Finance is <b>not an authorized NSE/BSE data vendor</b>. UNOFFICIAL values are delayed/unlicensed, never redistributed, and <b>never used for order pricing, risk sizing or valuation</b> — only for informal reference. Disable anytime in Settings.
          </NoticeBox>
        </CardContent>
      </Card>

      <NoticeBox><b>Tick simulation note:</b> there is no WebSocket market feed in v1. Ticks are computed deterministically per minute around the last labeled close, clearly flagged SIM. Broker WebSocket adapters (Kite/Angel/Upstox) are coded but inert without keys — see Data Providers.</NoticeBox>
    </div>
  );
}
