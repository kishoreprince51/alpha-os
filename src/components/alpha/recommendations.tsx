"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { api, fmt, Loading, NoticeBox, ResearchDisclaimer, SectionTitle, VerdictBadge } from "./shared";
import { CheckCircle2, XCircle } from "lucide-react";

export function Recommendations({ onChanged }: { onChanged?: () => void }) {
  const [data, setData] = React.useState<any>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<Error | null>(null);
  const { toast } = useToast();

  const load = React.useCallback(async () => {
    try { setData(await api("/api/recommendations")); setError(null); } catch (e) { setError(e as Error); }
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void load(); }) }, [load]);

  const approve = async (r: any) => {
    setBusy(r.id);
    try {
      const res = await api(`/api/recommendations/${r.id}/approve`, { method: "POST", body: JSON.stringify({ confirm: true }) });
      toast({ title: "SIMULATED FILL executed", description: `${r.symbol} ${r.recommendation} ${res.risk.position_size} @ ₹${res.fill.fill_price} (max loss ₹${res.risk.max_loss_estimate})` });
      await load(); onChanged?.();
    } catch (e: any) {
      toast({ title: `Order blocked: ${e.code ?? "ERROR"}`, description: e.message, variant: "destructive" as any });
    }
    setBusy(null);
  };

  const reject = async (r: any) => {
    setBusy(r.id);
    try {
      await api(`/api/recommendations/${r.id}/reject`, { method: "POST", body: JSON.stringify({ note: "Operator rejected" }) });
      toast({ title: "Recommendation rejected", description: `${r.symbol} marked REJECTED_BY_USER (logged to audit trail)` });
      await load(); onChanged?.();
    } catch (e: any) { toast({ title: "Error", description: e.message, variant: "destructive" as any }); }
    setBusy(null);
  };

  if (error) return <div className="space-y-4"><SectionTitle title="Trade Recommendations" /><NoticeBox kind="warn">{error.message}</NoticeBox></div>;
  if (!data) return <Loading rows={6} />;

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Trade Recommendations & Human Approval"
        subtitle="Every committee output lands here with full traceability. Approve → simulated fill through the deterministic risk gate. Reject → recorded in the append-only audit log. No trade executes without your explicit approval."
      />
      <ResearchDisclaimer />

      {data.recommendations.length === 0 ? (
        <NoticeBox>No recommendations yet — run the AI Investment Committee first.</NoticeBox>
      ) : (
        <Card>
          <CardContent className="pt-4 space-y-3">
            {data.recommendations.map((r: any) => (
              <div key={r.id} className={`rounded-xl border p-4 ${r.recommendation === "BUY" ? "border-emerald-600/40" : r.recommendation === "SELL" ? "border-rose-600/40" : ""}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-lg">{r.symbol}</span>
                      <VerdictBadge verdict={r.recommendation} />
                      <Badge variant="outline" className="text-[10px]">{r.status.replace(/_/g, " ")}</Badge>
                      <Badge variant="outline" className="text-[10px]">{r.committeeMode}</Badge>
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">{r.exchange} · {r.segment}</Badge>
                    </div>
                    <div className="text-xs text-muted-foreground mt-1">{r.name} · {fmt.ago(r.createdAt)} · data ts {r.dataTimestamp} · conf {fmt.num(r.confidence)} · R:R {fmt.num(r.riskReward)} · bull {r.bullAnalysts}/bear {r.bearAnalysts}</div>
                  </div>
                  {r.recommendation === "BUY" || r.recommendation === "SELL" ? (
                    <div className="flex gap-2">
                      <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700" disabled={busy === r.id || r.status !== "PROPOSED"} onClick={() => approve(r)}>
                        <CheckCircle2 className="h-4 w-4 mr-1" /> Approve (paper)
                      </Button>
                      <Button size="sm" variant="outline" disabled={busy === r.id || r.status !== "PROPOSED"} onClick={() => reject(r)}>
                        <XCircle className="h-4 w-4 mr-1" /> Reject
                      </Button>
                    </div>
                  ) : null}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 mt-3 text-xs tabular-nums">
                  <div className="rounded-lg border p-2"><div className="text-[10px] text-muted-foreground">MKT PRICE</div>{fmt.inr(r.marketPrice, 2)}</div>
                  <div className="rounded-lg border p-2"><div className="text-[10px] text-muted-foreground">ENTRY ZONE</div>{r.entryZone ? `${fmt.inr(r.entryZone[0], 2)}–${fmt.inr(r.entryZone[1], 2)}` : "—"}</div>
                  <div className="rounded-lg border p-2"><div className="text-[10px] text-muted-foreground">STOP</div>{fmt.inr(r.stopLoss, 2)}</div>
                  <div className="rounded-lg border p-2"><div className="text-[10px] text-muted-foreground">T1 / T2</div>{fmt.inr(r.target1, 2)} / {fmt.inr(r.target2, 2)}</div>
                  <div className="rounded-lg border p-2"><div className="text-[10px] text-muted-foreground">SIZE / MAX LOSS</div>{r.positionSize ?? "—"} · {fmt.inr(r.maxLossEstimate)}</div>
                  <div className="rounded-lg border p-2"><div className="text-[10px] text-muted-foreground">RISK : REWARD</div>{fmt.num(r.riskReward)}</div>
                </div>

                <p className="text-xs text-muted-foreground mt-2 leading-relaxed">{r.finalDecisionReason}</p>
                {r.riskWarnings?.length ? (
                  <div className="mt-2 rounded-lg border border-amber-600/40 bg-amber-600/5 p-2 text-[11px] text-amber-700 dark:text-amber-400 leading-relaxed">
                    {r.riskWarnings.slice(0, 3).map((w: string, i: number) => <div key={i}>⚠ {w}</div>)}
                  </div>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-1">
                  {r.agentsParticipated?.slice(0, 12).map((a: string) => <Badge key={a} variant="outline" className="text-[9px] text-muted-foreground">{a.replace(/_/g, " ")}</Badge>)}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Table aria-label="Status legend">
        <TableHeader><TableRow><TableHead>PROPOSED</TableHead><TableHead>APPROVED_PAPER</TableHead><TableHead>REJECTED_BY_USER</TableHead><TableHead>RISK_BLOCKED</TableHead></TableRow></TableHeader>
        <TableBody><TableRow>
          <TableCell className="text-xs">awaiting your decision</TableCell>
          <TableCell className="text-xs">simulated fill placed</TableCell>
          <TableCell className="text-xs">declined, audited</TableCell>
          <TableCell className="text-xs">risk engine vetoed at approval time</TableCell>
        </TableRow></TableBody>
      </Table>
    </div>
  );
}
