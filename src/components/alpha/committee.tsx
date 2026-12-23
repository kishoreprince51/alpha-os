"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { api, fmt, Loading, MockBadge, NoticeBox, SectionTitle, VerdictBadge } from "./shared";
import { Gavel, MessageSquare, ShieldAlert, Loader2, ChevronRight } from "lucide-react";

type Message = { seq: number; role: string; name: string; phase: string; round: number; content: string; verdict: string | null; confidence: number | null; evidence: any };

const ROLE_LABEL: Record<string, string> = {
  MASTER_MANAGER: "Master Investment Manager", MARKET_ANALYST: "Market Analyst",
  TECHNICAL_ANALYST: "Technical Analyst", FUNDAMENTAL_ANALYST: "Fundamental Analyst",
  NEWS_ANALYST: "News & Sentiment Analyst", QUANT_ANALYST: "Quantitative Research Analyst",
  FNO_SPECIALIST: "F&O Specialist", BULL_RESEARCHER: "Bull Researcher",
  BEAR_RESEARCHER: "Bear Researcher", RISK_MANAGER: "Risk Manager",
  SKEPTIC_AUDITOR: "Skeptic / Auditor", RED_TEAM: "Red Team",
};

export function Committee({ initialSymbol, onDecided }: { initialSymbol?: string; onDecided?: () => void }) {
  const [symbol, setSymbol] = React.useState(initialSymbol || "RELIANCE");
  const [running, setRunning] = React.useState(false);
  const [detail, setDetail] = React.useState<any>(null);
  const [sessions, setSessions] = React.useState<any[]>([]);
  const [error, setError] = React.useState<Error | null>(null);

  const open = React.useCallback(async (id: string) => {
    try { setDetail(await api(`/api/committee/${id}`)); setError(null); } catch (e) { setError(e as Error); }
  }, []);

  const loadSessions = React.useCallback(async () => {
    try { const d = await api("/api/committee"); setSessions(d.sessions); if (d.sessions.length) await open(d.sessions[0].id); } catch {}
  }, [open]);
  React.useEffect(() => { queueMicrotask(() => { void loadSessions(); }); }, [loadSessions]);
  React.useEffect(() => { if (initialSymbol) queueMicrotask(() => setSymbol(initialSymbol)); }, [initialSymbol]);

  const run = async () => {
    setRunning(true); setError(null); setDetail(null);
    try {
      const res = await api("/api/committee/run", { method: "POST", body: JSON.stringify({ symbol }) });
      await loadSessions();
      await open(res.sessionId);
      onDecided?.();
    } catch (e) { setError(e as Error); }
    setRunning(false);
  };

  return (
    <div className="space-y-5">
      <SectionTitle
        title="AI Investment Committee"
        subtitle="Six analysts → bull/bear debate → deterministic risk gate → Red Team audit → Master decision. Every number comes from the Python engine; LLM text is grounded-audited. The risk engine cannot be overridden by any agent."
        right={<MockBadge />}
      />

      <Card>
        <CardContent className="pt-4 flex flex-wrap items-center gap-3">
          <Input value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} className="w-44 font-mono" placeholder="SYMBOL" />
          <Button onClick={run} disabled={running}>
            {running ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Committee in session (engine + debate)…</> : <><Gavel className="h-4 w-4 mr-2" /> Convene Committee</>}
          </Button>
          <span className="text-xs text-muted-foreground">Typical run: 8–25 s (quant models + risk gate + optional LLM narrative).</span>
        </CardContent>
      </Card>

      {error && <NoticeBox kind="warn">{error.message}</NoticeBox>}
      {running && (
        <Card className="p-6">
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-500" />
            Workflow: collecting evidence (indicators → regime → quant models → chain) → weighted vote → debate → risk gate → red-team audit → decision.
          </div>
        </Card>
      )}

      {sessions.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {sessions.slice(0, 10).map((s: any) => (
            <button key={s.id} onClick={() => open(s.id)}
              className={`shrink-0 rounded-lg border px-3 py-2 text-xs transition-colors hover:bg-accent ${detail?.session?.id === s.id ? "border-emerald-600/60 bg-emerald-600/10" : ""}`}>
              <span className="font-medium">{s.symbol ?? "—"}</span>
              <span className="text-muted-foreground"> · {fmt.ago(s.startedAt)}</span>
              <div className="mt-1"><VerdictBadge verdict={s.decision ?? s.status} /></div>
            </button>
          ))}
        </div>
      )}

      {detail ? <CommitteeDetail detail={detail} /> : !running && !error ? (
        <NoticeBox>Select a past session above or convene a new committee. All sessions, evidence and disagreements are stored permanently.</NoticeBox>
      ) : null}
    </div>
  );
}

function CommitteeDetail({ detail }: { detail: any }) {
  const rec = detail.recommendation?.payload;
  const messages: Message[] = detail.messages;
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const [tab, setTab] = React.useState("all");
  if (!rec) return <Loading rows={4} />;

  const phases = [
    { key: "all", label: "Discussion Room", icon: MessageSquare, roles: null },
    { key: "audit", label: "Red Team Audit Room", icon: ShieldAlert, roles: ["RED_TEAM", "SKEPTIC_AUDITOR"] },
    { key: "risk", label: "Risk Gate", icon: Gavel, roles: ["RISK_MANAGER"] },
  ];

  return (
    <div className="space-y-4">
      <Card className={rec.recommendation === "BUY" ? "border-emerald-600/50" : rec.recommendation === "SELL" ? "border-rose-600/50" : ""}>
        <CardContent className="pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-2xl font-bold">{rec.instrument}</span>
                <VerdictBadge verdict={rec.recommendation} />
                <Badge variant="outline" className="text-[10px]">{detail.session.mode} mode</Badge>
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                {detail.session.symbol} · decision at {fmt.time(detail.session.finishedAt)} · {detail.session.durationMs}ms · score {rec.master_score} (bull {rec.bull_analysts} / bear {rec.bear_analysts}) · data ts {rec.data_timestamp}
              </div>
            </div>
            {rec.entry_zone && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
                <div className="rounded-lg border p-2"><div className="text-muted-foreground text-[10px]">ENTRY ZONE</div>{fmt.inr(rec.entry_zone[0], 2)}–{fmt.inr(rec.entry_zone[1], 2)}</div>
                <div className="rounded-lg border p-2"><div className="text-muted-foreground text-[10px]">STOP</div>{fmt.inr(rec.stop_loss, 2)}</div>
                <div className="rounded-lg border p-2"><div className="text-muted-foreground text-[10px]">TARGETS</div>{fmt.inr(rec.target_1, 2)} / {fmt.inr(rec.target_2, 2)}</div>
                <div className="rounded-lg border p-2"><div className="text-muted-foreground text-[10px]">SIZE / MAX LOSS</div>{rec.position_size ?? "—"} / {fmt.inr(rec.maximum_loss_estimate)}</div>
              </div>
            )}
          </div>
          <p className="text-sm mt-3 leading-relaxed">{rec.final_decision_reason}</p>
        </CardContent>
      </Card>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          {phases.map((p) => <TabsTrigger key={p.key} value={p.key}><p.icon className="h-4 w-4 mr-1" />{p.label}</TabsTrigger>)}
        </TabsList>

        {phases.map((p) => {
          const msgs = p.roles ? messages.filter((m) => p.roles!.includes(m.role)) : messages;
          return (
            <TabsContent key={p.key} value={p.key} className="mt-3">
              <ScrollArea className="max-h-[520px] rounded-lg border">
                <div className="p-4 space-y-3">
                  {msgs.map((m) => (
                    <div key={m.seq} className="rounded-lg border p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm">{ROLE_LABEL[m.role] ?? m.name}</span>
                        {m.verdict && <VerdictBadge verdict={m.verdict} />}
                        {m.confidence != null && <Badge variant="outline" className="text-[10px]">conf {fmt.num(m.confidence)}</Badge>}
                        <Badge variant="outline" className="text-[9px] text-muted-foreground">{m.phase}</Badge>
                        {m.evidence?.source === "LLM" && <Badge variant="outline" className="text-[9px] text-emerald-600">LLM narrative</Badge>}
                        {m.evidence?.source === "TEMPLATE" && <Badge variant="outline" className="text-[9px] text-muted-foreground">fallback template</Badge>}
                      </div>
                      <p className="text-sm mt-2 leading-relaxed text-foreground/90">{m.content}</p>
                      {m.evidence && Object.keys(m.evidence).length > 0 && (
                        <div className="mt-2">
                          <button className="text-[11px] text-muted-foreground hover:text-foreground inline-flex items-center" onClick={() => setExpanded(expanded === `${m.seq}` ? null : `${m.seq}`)}>
                            <ChevronRight className={`h-3 w-3 transition-transform ${expanded === `${m.seq}` ? "rotate-90" : ""}`} /> evidence / data ({Object.keys(m.evidence).length} fields)
                          </button>
                          {expanded === `${m.seq}` && (
                            <pre className="mt-2 rounded-md bg-muted p-3 text-[10px] leading-snug overflow-x-auto max-h-60">{JSON.stringify(m.evidence, null, 2)}</pre>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </ScrollArea>
            </TabsContent>
          );
        })}
      </Tabs>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Bullish arguments & invalidations</CardTitle></CardHeader>
          <CardContent className="text-xs space-y-2">
            {(rec.bullish_arguments ?? []).map((a: any, i: number) => (
              <div key={i}>
                <p className="leading-relaxed">{a.text}</p>
                {a.invalidations?.length ? <p className="text-muted-foreground mt-1">Invalidates if: {a.invalidations.join("; ")}</p> : null}
              </div>
            ))}
            {!rec.bullish_arguments?.length && <p className="text-muted-foreground">No explicit bull case drafted.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Bearish arguments & risks</CardTitle></CardHeader>
          <CardContent className="text-xs space-y-2">
            {(rec.bearish_arguments ?? []).map((a: any, i: number) => (
              <div key={i}>
                <p className="leading-relaxed">{a.text}</p>
                {a.risks?.length ? <p className="text-muted-foreground mt-1">Risks: {a.risks.join("; ")}</p> : null}
              </div>
            ))}
            {!rec.bearish_arguments?.length && <p className="text-muted-foreground">No explicit bear case drafted.</p>}
          </CardContent>
        </Card>
      </div>

      <NoticeBox>
        <b>Multi-timeframe confluence (feature 4-lite):</b> {(rec.supporting_evidence ?? []).find((e: any) => e.kind === "indicators")?.data?.confluence?.alignment_score != null
          ? `alignment score ${rec.supporting_evidence.find((e: any) => e.kind === "indicators").data.confluence.alignment_score}, conflicts: ${rec.supporting_evidence.find((e: any) => e.kind === "indicators").data.confluence.conflicts.join("; ") || "none"}`
          : "n/a"}. Agreement across timeframes does NOT imply profitability.
      </NoticeBox>
    </div>
  );
}
