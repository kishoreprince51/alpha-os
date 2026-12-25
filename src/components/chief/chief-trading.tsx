"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { api, fmt } from "@/components/alpha/shared";

const ACTION_TONE: Record<string, string> = {
  BUY: "bg-emerald-500/15 text-emerald-500 border-emerald-500/40",
  SELL: "bg-rose-500/15 text-rose-500 border-rose-500/40",
  HOLD: "bg-amber-500/15 text-amber-500 border-amber-500/40",
  WAIT: "bg-sky-500/15 text-sky-400 border-sky-500/40",
  NO_TRADE: "bg-slate-500/15 text-slate-300 border-slate-500/40",
};

function inr(n: number | null | undefined) {
  return n == null ? "—" : fmt.inr(n, 2);
}

function CheckList({ checks }: { checks: any[] }) {
  if (!checks?.length) return <span className="text-[11px] text-muted-foreground">No checks recorded.</span>;
  return (
    <ul className="space-y-0.5 text-[11px]">
      {checks.map((c, i) => (
        <li key={`${c.name}-${i}`} className={c.ok ? "text-emerald-500" : "text-rose-500"}>
          <span className="font-mono">{c.ok ? "PASS" : "FAIL"}</span> <b>{c.name}</b>: {c.detail}
        </li>
      ))}
    </ul>
  );
}

export function ChiefTrading() {
  const [dash, setDash] = React.useState<any>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [symbol, setSymbol] = React.useState("RELIANCE");
  const [question, setQuestion] = React.useState("");
  const [timeframe, setTimeframe] = React.useState("swing (daily, 5-10 sessions)");
  const [provider, setProvider] = React.useState("local-deterministic");
  const [executePaper, setExecutePaper] = React.useState(false);
  const [result, setResult] = React.useState<any>(null);
  const [showSub, setShowSub] = React.useState(false);
  const { toast } = useToast();

  const load = React.useCallback(async () => {
    try { setDash(await api("/api/chief/decision")); setErr(null); }
    catch (e: any) { setErr(String(e?.message ?? e)); }
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void load(); }); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);

  const run = async () => {
    if (!symbol.trim()) { toast({ title: "Symbol is required", variant: "destructive" as any }); return; }
    setBusy(true);
    try {
      const res = await api("/api/chief/decision", {
        method: "POST",
        body: JSON.stringify({ symbol: symbol.trim().toUpperCase(), question: question || undefined, timeframe, provider, executePaper }),
      });
      setResult(res);
      const exec = res.execution?.status ?? res.decision?.finalStatus;
      toast({
        title: `Chief decision: ${res.decision?.action}`,
        description: `Selected ${res.decision?.selectedCandidateId ?? "WAIT"} · risk ${res.decision?.riskManagement?.verdict} · execution ${exec}`,
      });
      await load();
    } catch (e: any) {
      toast({ title: `Decision failed: ${e?.code ?? "ERROR"}`, description: String(e?.message ?? e), variant: "destructive" as any });
    }
    setBusy(false);
  };

  if (err && !dash) return <Card><CardContent className="p-6 text-sm text-rose-500">Chief Trading dashboard unavailable: {err}</CardContent></Card>;
  if (!dash) return <Card><CardContent className="p-6 text-sm text-muted-foreground">Loading Chief Trading Agent…</CardContent></Card>;

  const doc = result?.decision as any | undefined;
  const stats = dash.stats ?? {};
  const providers = dash.providers;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Chief Trading Agent <span className="text-muted-foreground">· Decision Intelligence</span></h1>
          <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
            Structured, evidence-based, Jev-style decision workflow. Receives the Boss-assigned capital before generating candidates, compares directional / options / WAIT candidates deterministically, and sends every proposal to the independent Risk Management Agent. No LLM computes arithmetic; no agent places live orders.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="border-violet-500/40 text-violet-400">Reports to BOSS</Badge>
          <Badge variant="outline" className="border-emerald-500/40 text-emerald-500">Schema {dash.agent?.schema}</Badge>
          <Button size="sm" variant="outline" onClick={load}>Refresh</Button>
        </div>
      </div>

      {/* Run form */}
      <Card className="border-violet-500/30">
        <CardHeader className="pb-2"><CardTitle className="text-sm">Ask the Chief Trading Agent</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-36"><div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Symbol</div><Input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} className="font-mono" /></div>
            <div className="w-52"><div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Timeframe</div>
              <select value={timeframe} onChange={(e) => setTimeframe(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                <option>swing (daily, 5-10 sessions)</option><option>intraday (5m-1h)</option><option>positional (weekly-monthly)</option>
              </select></div>
            <div className="w-44"><div className="mb-1 text-[10px] uppercase tracking-wider text-muted-foreground">Decision provider</div>
              <select value={provider} onChange={(e) => setProvider(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                <option value="local-deterministic">local-deterministic</option>
                <option value="alpha-llm">alpha-llm (existing)</option>

              </select></div>
            <label className="flex items-center gap-2 pb-2 text-[11px] text-muted-foreground">
              <input type="checkbox" checked={executePaper} onChange={(e) => setExecutePaper(e.target.checked)} />
              Forward approved decision to paper execution
            </label>
            <Button disabled={busy} onClick={run}>{busy ? "Running…" : "Run Chief Decision"}</Button>
          </div>
          <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Decision question (optional) — e.g. Does RELIANCE fit within the assigned budget today?" />
          <div className="flex flex-wrap gap-2 text-[10px] text-muted-foreground">
            {(providers?.providers ?? []).map((p: any) => (
              <span key={p.name} className={`rounded border px-1.5 py-0.5 ${p.available ? "border-emerald-500/30 text-emerald-500" : "border-amber-500/30 text-amber-500"}`}>
                {p.name}: {p.available ? "available" : "not configured"}
              </span>
            ))}
            <span>· {providers?.rule}</span>
          </div>
        </CardContent>
      </Card>

      {/* Result */}
      {doc && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
              <span className={`inline-flex rounded border px-2 py-0.5 font-mono text-xs font-bold ${ACTION_TONE[doc.action] ?? ""}`}>{doc.selectedAction ?? doc.action}</span>
              <span className="font-mono">{doc.instrument}</span>
              <span className="text-[11px] font-normal text-muted-foreground">{doc.decisionId} · {fmt.time(doc.timestamp)}</span>
              <Badge variant="outline" className={doc.riskManagement?.verdict === "APPROVED" ? "border-emerald-500/40 text-emerald-500" : "border-rose-500/40 text-rose-500"}>
                Risk: {doc.riskManagement?.verdict} (independent)
              </Badge>
              <Badge variant="outline" className="border-sky-500/40 text-sky-400">Execution: {result?.execution?.status ?? doc.finalStatus}</Badge>
              <Badge variant="outline" className="text-[10px]">Provider: {doc.modelProvider?.used}{doc.modelProvider?.fallbackUsed ? " (fallback)" : ""}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-md border bg-muted/40 p-3 text-xs">{doc.explanation}</div>
            {doc.modelProvider?.assessment && (
              <div className="rounded-md border border-violet-500/30 bg-violet-500/5 p-2 text-[11px]">
                <span className="font-semibold">Provider assessment: </span>{doc.modelProvider.assessment}
                <div className="mt-1 text-[10px] text-muted-foreground">{doc.modelProvider.note}</div>
              </div>
            )}
            {result?.execution && result.execution.status !== "NOT_REQUESTED" && (
              <div className={`rounded-md border p-2 text-xs ${result.execution.status === "PAPER_EXECUTED" ? "border-emerald-500/40 bg-emerald-500/5 text-emerald-500" : "border-rose-500/40 bg-rose-500/5 text-rose-500"}`}>
                Execution: {result.execution.status}{result.execution.orderId ? ` · order ${result.execution.orderId}` : ""}{result.execution.detail ? ` · ${result.execution.detail}` : ""}{result.execution.error ? ` · ${result.execution.error}` : ""}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {[
                ["Action", doc.action],
                ["Selected candidate", doc.selectedCandidateId ?? "WAIT / no trade"],
                ["Confidence score", typeof doc.confidence?.score === "number" ? doc.confidence.score.toFixed(2) : "—"],
                ["Probability estimate", doc.probability?.estimate != null ? `${(doc.probability.estimate * 100).toFixed(1)}%` : "Not shown"],
                ["Reward : risk", doc.rewardRiskRatio != null ? doc.rewardRiskRatio.toFixed(2) : "—"],
                ["Max loss", inr(doc.expectedRisk?.maxLoss)],
                ["Position size", doc.positionSizing?.qty != null ? `${doc.positionSizing.qty}` : "—"],
                ["Risk amount", inr(doc.positionSizing?.riskAmount)],
                ["Charges + slippage", inr(doc.estimatedTransactionCosts?.total)],
                ["Market data", doc.marketDataClassification?.label ?? "—"],
                ["Assigned capital", doc.capital?.assigned ?? "—"],
                ["Available capital", doc.capital?.available ?? "—"],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg border bg-card/60 p-2">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
                  <div className="mt-0.5 font-mono text-xs font-semibold">{value}</div>
                </div>
              ))}
            </div>
            <div className="text-[10px] text-muted-foreground">
              Confidence methodology: {doc.confidence?.methodology} · Probability methodology: {doc.probability?.methodology}
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div className="rounded-md border p-2">
                <div className="mb-1 text-[11px] font-semibold">Evidence</div>
                <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-muted-foreground">
                  {(doc.evidence ?? []).map((e: string, i: number) => <li key={i}>{e}</li>)}
                  {(doc.evidence ?? []).length === 0 && <li>No supporting evidence recorded.</li>}
                </ul>
              </div>
              <div className="rounded-md border p-2">
                <div className="mb-1 text-[11px] font-semibold">Contradictory evidence &amp; invalidation</div>
                <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-muted-foreground">
                  {(doc.contradictoryEvidence ?? []).map((e: string, i: number) => <li key={`c-${i}`}>{e}</li>)}
                  {(doc.invalidationConditions ?? []).map((e: string, i: number) => <li key={`i-${i}`}>Invalidation: {e}</li>)}
                  {(doc.contradictoryEvidence ?? []).length === 0 && (doc.invalidationConditions ?? []).length === 0 && <li>None recorded.</li>}
                </ul>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div className="rounded-md border p-2">
                <div className="mb-1 text-[11px] font-semibold">Independent risk review (mandatory, cannot be overridden)</div>
                <CheckList checks={doc.riskManagement?.checks ?? []} />
                <div className="mt-1 text-[10px] text-muted-foreground">{doc.riskManagement?.note}</div>
              </div>
              <div className="rounded-md border p-2">
                <div className="mb-1 text-[11px] font-semibold">Conditions</div>
                <div className="space-y-1 text-[11px] text-muted-foreground">
                  <div><b className="text-foreground">Entry:</b> {(doc.entryConditions ?? []).join(" ") || "—"}</div>
                  <div><b className="text-foreground">Stop loss:</b> {(doc.stopLossConditions ?? []).join(" ") || "—"}</div>
                  <div><b className="text-foreground">Target:</b> {(doc.targetConditions ?? []).join(" ") || "—"}</div>
                  <div><b className="text-foreground">Expected return:</b> {doc.expectedReturn?.note}</div>
                </div>
              </div>
            </div>

            {/* Candidate comparison */}
            <div>
              <div className="mb-1 text-[11px] font-semibold">Candidate comparison ({doc.alternativeCandidates?.length ?? 0} evaluated)</div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader><TableRow>
                    <TableHead>ID</TableHead><TableHead>Kind</TableHead><TableHead>Candidate</TableHead><TableHead>Valid</TableHead>
                    <TableHead className="text-right">Score</TableHead><TableHead>Risk verdict</TableHead><TableHead>Capital fits</TableHead>
                    <TableHead className="text-right">R:R</TableHead><TableHead className="text-right">Max loss</TableHead><TableHead className="text-right">Required</TableHead><TableHead>Why not selected / notes</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {(doc.candidates ?? []).slice().sort((a: any, b: any) => Number(!!b.selected) - Number(!!a.selected) || (b.score ?? 0) - (a.score ?? 0)).map((c: any) => (
                      <TableRow key={c.id} className={c.selected ? "bg-emerald-500/5" : ""}>
                        <TableCell className="font-mono text-[11px]">{c.id}{c.selected ? " ★" : ""}</TableCell>
                        <TableCell className="font-mono text-[10px]">{c.kind}</TableCell>
                        <TableCell className="max-w-[260px] text-[11px]">{c.label}</TableCell>
                        <TableCell className="font-mono text-[11px]">{c.valid ? "YES" : "NO"}</TableCell>
                        <TableCell className="text-right font-mono text-[11px]">{c.score}</TableCell>
                        <TableCell><Badge variant="outline" className={`text-[10px] ${c.riskVerdict === "REJECTED" ? "border-rose-500/40 text-rose-500" : "border-emerald-500/40 text-emerald-500"}`}>{c.riskVerdict}</Badge></TableCell>
                        <TableCell className="font-mono text-[11px]">{c.capitalFits ? "YES" : "NO"}</TableCell>
                        <TableCell className="text-right font-mono text-[11px]">{c.rewardRiskRatio ?? "—"}</TableCell>
                        <TableCell className="text-right font-mono text-[11px]">{inr(c.maxLoss)}</TableCell>
                        <TableCell className="text-right font-mono text-[11px]">{inr(c.capitalRequired)}</TableCell>
                        <TableCell className="max-w-[280px] text-[10px] text-muted-foreground">{(c.invalidReasons ?? []).join("; ") || (c.selected ? "Selected by deterministic comparison." : c.notes ?? "—")}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div className="mt-1 text-[10px] text-muted-foreground">
                {result?.comparison?.rule ?? "Only valid candidates (evidence + independent risk approval + capital fit) are eligible. WAIT is always compared."}
              </div>
            </div>

            {/* Subordinate reports */}
            <div>
              <Button size="sm" variant="outline" onClick={() => setShowSub((s) => !s)}>{showSub ? "Hide" : "Show"} subordinate agent reports ({doc.subordinateReports?.length ?? 0})</Button>
              {showSub && (
                <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
                  {(doc.subordinateReports ?? []).map((r: any, i: number) => (
                    <div key={`${r.agent}-${i}`} className="rounded border p-2 text-[11px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold">{r.agent}</span>
                        <Badge variant="outline" className={`text-[9px] ${r.status === "OK" || r.status === "MAPPED" ? "border-emerald-500/40 text-emerald-500" : "border-amber-500/40 text-amber-500"}`}>{r.status}</Badge>
                      </div>
                      <div className="mt-1 text-[10px] text-muted-foreground">maps to: {(r.mapsTo ?? []).join(", ")}</div>
                      <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] text-muted-foreground">{JSON.stringify(r.findings, null, 1)}</pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {[
          ["Decisions recorded", stats.total ?? 0],
          ["Paper executed", stats.executedPaper ?? 0],
          ["Blocked by risk", stats.blockedByRisk ?? 0],
          ["Risk rejected", stats.rejectedByRisk ?? 0],
          ["Closed linked trades", stats.closedLinkedTrades ?? 0],
          ["Win rate (closed)", stats.winRate != null ? `${stats.winRate}%` : "—"],
          ["Realized P&L", inr(stats.realizedPnl)],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-lg border bg-card/60 p-2">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
            <div className="mt-0.5 font-mono text-sm font-semibold">{value}</div>
          </div>
        ))}
      </div>
      <div className="text-[10px] text-muted-foreground">{stats.note}</div>

      {/* History */}
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Decision history <span className="ml-1 text-[10px] font-normal text-muted-foreground">append-only · latest {dash.decisions?.length ?? 0}</span></CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          {(dash.decisions ?? []).length === 0 ? <p className="text-xs text-muted-foreground">No Chief decisions yet. Run one above.</p> : (
            <Table>
              <TableHeader><TableRow>
                <TableHead>Time</TableHead><TableHead>Decision ID</TableHead><TableHead>Symbol</TableHead><TableHead>Action</TableHead>
                <TableHead>Selected</TableHead><TableHead>Risk</TableHead><TableHead>Execution</TableHead><TableHead>Provider</TableHead>
                <TableHead>Outcome</TableHead><TableHead>Explanation</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {dash.decisions.map((d: any) => (
                  <TableRow key={d.id}>
                    <TableCell className="whitespace-nowrap text-[11px]">{fmt.time(d.createdAt)}</TableCell>
                    <TableCell className="font-mono text-[10px]">{d.decisionId}</TableCell>
                    <TableCell className="font-mono text-[11px]">{d.symbol}</TableCell>
                    <TableCell><span className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${ACTION_TONE[d.action] ?? ""}`}>{d.action}</span></TableCell>
                    <TableCell className="font-mono text-[11px]">{d.selectedCandidateId ?? "WAIT"}</TableCell>
                    <TableCell className="font-mono text-[11px]">{d.riskResult}</TableCell>
                    <TableCell className="font-mono text-[11px]">{d.executionStatus}{d.orderId ? ` · ${String(d.orderId).slice(-6)}` : ""}</TableCell>
                    <TableCell className="font-mono text-[10px]">{d.provider?.used ?? "—"}{d.provider?.fallbackUsed ? " (fallback)" : ""}</TableCell>
                    <TableCell className="font-mono text-[10px]">{d.outcome?.resultLabel ? `${d.outcome.resultLabel}${d.outcome.realizedPnl != null ? ` ${inr(d.outcome.realizedPnl)}` : ""}` : "—"}</TableCell>
                    <TableCell className="max-w-[360px] truncate text-[11px] text-muted-foreground" title={d.explanation ?? ""}>{d.explanation ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Chief Trading Agent workflow &amp; authority</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-[11px] text-muted-foreground">
          <ol className="list-decimal space-y-0.5 pl-4">
            {(dash.agent?.workflow ?? []).map((s: string, i: number) => <li key={i}>{s}</li>)}
          </ol>
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline" className="border-rose-500/40 text-rose-500">Cannot override risk</Badge>
            <Badge variant="outline" className="border-rose-500/40 text-rose-500">Cannot change the Boss-assigned budget</Badge>
            <Badge variant="outline" className="border-amber-500/40 text-amber-500">Paper execution only · live disabled by default</Badge>
            <Badge variant="outline" className="border-sky-500/40 text-sky-400">Probability shown only when statistically justified</Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
