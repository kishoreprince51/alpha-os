"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/components/alpha/shared";
import { Loading, NoticeBox, SectionTitle } from "@/components/alpha/shared";

export function SmcAnalysis() {
  const [symbol, setSymbol] = React.useState("RELIANCE");
  const [data, setData] = React.useState<any>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  const run = async () => {
    setBusy(true); setErr(null); setData(null);
    try {
      const d = await api("/api/smc", { method: "POST", body: JSON.stringify({ symbol, days: 365 }) });
      setData(d);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const r = data?.result;
  return (
    <div className="space-y-5">
      <SectionTitle title="SMC Analysis" subtitle="Deterministic Smart Money Concepts detection over stored price history. Descriptive market-structure labels only — not trading signals." />
      <div className="flex gap-2 items-center">
        <Input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} className="w-40 font-mono h-9" />
        <Button size="sm" onClick={run} disabled={busy}>{busy ? "Running…" : "Detect"}</Button>
      </div>
      {err && <NoticeBox kind="warn">{err}</NoticeBox>}
      {!data && !err && !busy && <NoticeBox>Enter a symbol with synced price history and run detection.</NoticeBox>}
      {busy && <Loading rows={4} />}
      {r && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Summary</CardTitle></CardHeader>
            <CardContent className="text-xs space-y-1">
              <div>Instrument: {r.instrument} · {r.timeframe} · source {r.source}</div>
              <div>Bars: {r.bars} · trend: {r.market_structure?.trend}</div>
              <div>Swings {r.summary?.swings} · BOS {r.summary?.bos} · CHoCH {r.summary?.choch}</div>
              <div>Order blocks {r.summary?.order_blocks} · FVG {r.summary?.fvg} · Sweeps {r.summary?.sweeps}</div>
              <div>Equal levels {r.summary?.equal_levels} · Displacement {r.summary?.displacement}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Provenance</CardTitle></CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              {r.note}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}