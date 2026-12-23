"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, fmt, Loading, NoticeBox, SectionTitle } from "./shared";
import { Trophy } from "lucide-react";

export function Leaderboard() {
  const [data, setData] = React.useState<any>(null);
  const [error, setError] = React.useState<Error | null>(null);

  React.useEffect(() => {
    api("/api/leaderboard").then(setData).catch((e) => setError(e));
  }, []);

  if (error) return <div className="space-y-4"><SectionTitle title="Agent Performance Leaderboard" /><NoticeBox kind="warn">{error.message}</NoticeBox></div>;
  if (!data) return <div className="space-y-4"><SectionTitle title="Agent Performance Leaderboard" /><Loading rows={5} /></div>;

  const hasData = data.agents.some((a: any) => a.predictions > 0);

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Agent Performance Leaderboard"
        subtitle="Feature 1 — every agent prediction is settled against actual labeled outcomes. Rank = risk-adjusted, calibration-aware, P&L-attributed score. Frequency never earns points; unreliable agents lose vote weight through a transparent formula."
        right={<Badge variant="outline" className="text-[10px]">{data.resolvedNow} settled this refresh</Badge>}
      />

      <Card>
        <CardContent className="pt-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rank</TableHead>
                <TableHead>Agent</TableHead>
                <TableHead className="text-right">Predictions</TableHead>
                <TableHead className="text-right">Hit rate</TableHead>
                <TableHead className="text-right">Shrunk</TableHead>
                <TableHead className="text-right">Avg conf</TableHead>
                <TableHead className="text-right">Calib. err</TableHead>
                <TableHead className="text-right">Brier</TableHead>
                <TableHead className="text-right">P&L attrib.</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead className="text-right">Vote weight</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.agents.map((a: any, i: number) => (
                <TableRow key={a.role}>
                  <TableCell className="font-semibold">{i + 1}</TableCell>
                  <TableCell>
                    <div className="font-medium">{a.name}</div>
                    <div className="text-[10px] text-muted-foreground">{a.role}</div>
                    {a.lowSample && <Badge variant="outline" className="text-[9px] text-amber-600 mt-1">LOW SAMPLE (weight not applied)</Badge>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{a.predictions}</TableCell>
                  <TableCell className="text-right tabular-nums">{a.hitRate != null ? fmt.num(a.hitRate * 100, 1) + "%" : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmt.num(a.shrunkHitRate)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmt.num(a.avgConfidence)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmt.num(a.calibrationError)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmt.num(a.brier)}</TableCell>
                  <TableCell className={`text-right tabular-nums ${(a.pnlAttributed ?? 0) > 0 ? "text-emerald-600" : (a.pnlAttributed ?? 0) < 0 ? "text-rose-600" : "text-muted-foreground"}`}>{a.pnlAttributed != null ? fmt.inr(a.pnlAttributed) : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums font-semibold">{fmt.num(a.score)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmt.num(a.weight)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Trophy className="h-4 w-4 text-amber-500" /> Transparent scoring formula</CardTitle></CardHeader>
        <CardContent className="text-xs text-muted-foreground space-y-1">
          <div><code className="text-foreground">{data.formula.score}</code></div>
          <div>{data.formula.shrunk}</div>
          <div><code className="text-foreground">{data.formula.weight}</code></div>
          <div>{data.formula.lowSample}</div>
          <div className="pt-1 text-foreground">{data.formula.note}</div>
        </CardContent>
      </Card>

      {!hasData && (
        <NoticeBox>
          <b>No predictions have settled yet.</b> The leaderboard fills as the committee makes direction predictions (5-session horizon, resolved 2 days later against labeled bars). No fabricated performance is ever displayed — an empty board is an honest board.
        </NoticeBox>
      )}

      <NoticeBox>
        Weight updates &gt; 0.15 are written to the audit trail with sample size and hit rate, so weight changes are always explainable.
      </NoticeBox>
    </div>
  );
}
