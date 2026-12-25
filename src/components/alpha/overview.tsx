"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, fmt, AnimatedNumber, Kpi, Loading, Meter, MockBadge, NoticeBox, pnlCls, ResearchDisclaimer, SectionTitle, Sparkline, Stagger, StaggerItem, VerdictBadge } from "./shared";
import { RefreshCw, Activity, ShieldCheck, ShieldAlert, BrainCircuit, Wallet, TrendingUp, TrendingDown, Gauge, ArrowRight } from "lucide-react";

const FIT_TONE: Record<string, string> = {
  FAVORED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
  FAVORED_SHORT: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
  FAVORED_LONG: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
  CAUTION: "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300",
  AVOID_SHORT_CALLS_UNHEDGED: "border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400",
};

const FIT_LABEL: Record<string, string> = {
  trend_following: "TREND",
  breakout: "BREAKOUT",
  mean_reversion: "MEAN-REV",
  option_selling: "OPT-SELL",
};

const FIT_VALUE: Record<string, string> = {
  FAVORED: "FAVORED",
  FAVORED_SHORT: "FAVORED SHORT",
  FAVORED_LONG: "FAVORED LONG",
  CAUTION: "CAUTION",
  AVOID_SHORT_CALLS_UNHEDGED: "AVOID UNHEDGED",
};

export function Overview({ go }: { go: (v: string) => void }) {
  const [health, setHealth] = React.useState<any>(null);
  const [regime, setRegime] = React.useState<any>(null);
  const [portfolio, setPortfolio] = React.useState<any>(null);
  const [recs, setRecs] = React.useState<any>(null);
  const [sessions, setSessions] = React.useState<any>(null);
  const [error, setError] = React.useState<Error | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [updatedAt, setUpdatedAt] = React.useState<Date | null>(null);

  const load = React.useCallback(async () => {
    setError(null);
    const results = await Promise.allSettled([
      api("/api/health"), api("/api/regime"), api("/api/paper/portfolio"),
      api("/api/recommendations"), api("/api/committee"),
    ]);
    const [h, r, p, rec, s] = results;
    if (h.status === "fulfilled") setHealth(h.value);
    if (r.status === "fulfilled") setRegime(r.value);
    if (p.status === "fulfilled") setPortfolio(p.value);
    if (rec.status === "fulfilled") setRecs(rec.value);
    if (s.status === "fulfilled") setSessions(s.value);
    if (results.every((x) => x.status === "rejected")) setError(new Error("Backend unreachable"));
    else setUpdatedAt(new Date());
    setLoading(false);
  }, []);

  React.useEffect(() => { queueMicrotask(() => { void load(); }) }, [load]);

  if (loading) return <Loading rows={6} />;
  const acct = portfolio?.account;
  const kill = health?.risk?.killSwitch;
  const curve: number[] = (portfolio?.equityCurve ?? []).map((p: any) => p.totalValue);
  const spark = curve.length > 1 ? curve.slice(-48) : null;
  const regimeDown = regime?.trend_down;
  const equityTone = (acct?.equity ?? 0) >= (acct?.capital ?? 0) ? "pos" : "neg";

  // Deduplicate committee feed: latest session per symbol, with per-symbol counts
  const allSessions: any[] = sessions?.sessions ?? [];
  const sessionCounts: Record<string, number> = {};
  allSessions.forEach((s) => { sessionCounts[s.symbol] = (sessionCounts[s.symbol] ?? 0) + 1; });
  const uniqueSessions = Array.from(
    allSessions.reduce((m, s) => { if (!m.has(s.symbol)) m.set(s.symbol, s); return m; }, new Map<string, any>()).values(),
  ).slice(0, 5);

  return (
    <div className="space-y-5">
      <SectionTitle
        eyebrow="COMMAND CENTER"
        title="Command Overview"
        subtitle="Virtual investment research company status. Default mode: RESEARCH ONLY — every trade requires explicit human approval."
        right={(
          <div className="flex items-center gap-2.5">
            {updatedAt && (
              <span className="num hidden sm:inline text-[10px] text-muted-foreground tracking-wide">
                UPDATED {updatedAt.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour12: false })} IST
              </span>
            )}
            <Button variant="outline" size="sm" onClick={load} className="gap-1.5">
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
          </div>
        )}
      />
      {error && <NoticeBox kind="warn">{error.message} — check Data Providers status.</NoticeBox>}
      {kill && (
        <NoticeBox kind="warn">
          <b>KILL SWITCH ENGAGED:</b> {health?.risk?.killSwitchReason}. All trading actions are blocked. Risk Management → to lift with confirmation.
        </NoticeBox>
      )}

      {/* Hero KPI row */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Kpi
          index={0}
          title="Paper Equity · Simulated"
          icon={<Wallet className="h-4 w-4" />}
          value={<AnimatedNumber value={acct?.equity ?? 0} format={(n) => fmt.inr(Math.round(n))} />}
          sub={`Cash ${fmt.inr(acct?.cash)} · MV ${fmt.inr(acct?.marketValue)}`}
          spark={spark}
          sparkTone={equityTone}
          tone={equityTone}
        />
        <Kpi
          index={1}
          title="Today P&L"
          icon={(acct?.todayPnl ?? 0) >= 0 ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
          value={<AnimatedNumber value={acct?.todayPnl ?? 0} format={(n) => fmt.inr(Math.round(n))} className={pnlCls(acct?.todayPnl ?? 0)} />}
          sub={`Week ${fmt.inr(acct?.weekPnl)} · Realized ${fmt.inr(acct?.realizedToDate)}`}
          tone={acct?.todayPnl > 0 ? "pos" : acct?.todayPnl < 0 ? "neg" : "flat"}
        />
        <Kpi
          index={2}
          title="Open Positions"
          icon={<Activity className="h-4 w-4" />}
          value={<AnimatedNumber value={acct?.positions?.length ?? 0} format={(n) => String(Math.round(n))} />}
          sub={acct?.priceUnavailable?.length ? `DATA UNAVAILABLE: ${acct.priceUnavailable.join(", ")}` : "All positions priced · MOCK source"}
        />
        <Kpi
          index={3}
          title="Risk State"
          icon={kill ? <ShieldAlert className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
          value={kill ? "HALTED" : health?.risk?.tradingEnabled ? "ACTIVE" : "DISABLED"}
          sub={`${health?.llm?.provider?.toUpperCase()} LLM · engine ${health?.engine?.version ?? "down"}`}
          tone={kill ? "neg" : "pos"}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Committee feed */}
        <Card className="lg:col-span-2 card-lift">
          <CardHeader className="pb-3">
            <CardTitle className="text-[13px] font-semibold flex items-center gap-2">
              <BrainCircuit className="h-4 w-4 text-primary" /> Latest Committee Decisions
              {allSessions.length ? (
                <Badge variant="outline" className="ml-auto text-[9px] tracking-widest text-foreground/70">{allSessions.length} SESSIONS</Badge>
              ) : null}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {uniqueSessions.length ? (
              <Stagger className="space-y-1.5" gap={0.07} delay={0.12}>
                {uniqueSessions.map((s: any) => (
                  <StaggerItem key={s.id}>
                    <button
                      onClick={() => go("committee")}
                      className="group w-full flex items-center justify-between gap-3 rounded-lg border bg-card/50 px-3 py-2.5 text-left transition-all hover:border-primary/30 hover:bg-accent/40"
                    >
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-2">
                          <span className="num text-sm font-semibold tracking-tight">{s.symbol ?? "—"}</span>
                          {(sessionCounts[s.symbol] ?? 0) > 1 && (
                            <Badge variant="outline" className="num text-[9px] tracking-wider text-foreground/70">×{sessionCounts[s.symbol]}</Badge>
                          )}
                          <span className="text-[11px] text-muted-foreground">{fmt.ago(s.startedAt)}</span>
                        </div>
                        <div className="num mt-0.5 text-[10px] text-muted-foreground">
                          {s.mode} · {s.llmCalls} LLM calls · {((s.durationMs ?? 0) / 1000).toFixed(1)}s · {s.status}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <VerdictBadge verdict={s.decision ?? "—"} />
                        <ArrowRight className="h-3.5 w-3.5 text-muted-foreground/40 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                      </div>
                    </button>
                  </StaggerItem>
                ))}
                <StaggerItem>
                  <Button variant="outline" size="sm" className="w-full mt-1 gap-1.5" onClick={() => go("committee")}>
                    Open Investment Committee <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </StaggerItem>
              </Stagger>
            ) : (
              <div className="text-sm text-muted-foreground py-6 text-center">No committee sessions yet. Run the AI Investment Committee to generate traceable research.</div>
            )}
          </CardContent>
        </Card>

        {/* Market regime */}
        <Card className="card-lift">
          <CardHeader className="pb-3">
            <CardTitle className="text-[13px] font-semibold flex items-center gap-2">
              <Gauge className="h-4 w-4 text-amber-500" /> Market Regime <MockBadge />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3.5">
            {regime ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <span className={`flex items-center gap-1.5 text-xl font-semibold tracking-tight ${regimeDown ? "text-red-500 dark:text-red-400" : "text-emerald-500 dark:text-emerald-400"}`}>
                    {regimeDown ? <TrendingDown className="h-5 w-5" /> : <TrendingUp className="h-5 w-5" />}
                    {regime.regime.replace(/_/g, " ")}
                  </span>
                  <Badge variant="outline" className="num text-[10px] shrink-0 mt-1">VIX {fmt.num(regime.vix, 1)}</Badge>
                </div>

                <div className="space-y-2.5 rounded-lg border bg-muted/30 p-3">
                  <div>
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground mb-1">
                      <span className="uppercase tracking-wider">VIX percentile</span>
                      <span className="num text-foreground/80">{fmt.num(regime.vix_percentile, 0)} / 100</span>
                    </div>
                    <Meter value={regime.vix_percentile ?? 0} tone={(regime.vix_percentile ?? 0) > 70 ? "neg" : (regime.vix_percentile ?? 0) > 40 ? "warn" : "pos"} />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-[10px] text-muted-foreground mb-1">
                      <span className="uppercase tracking-wider">60d index return</span>
                      <span className={`num ${(regime.ret_60d_pct ?? 0) >= 0 ? "text-emerald-500 dark:text-emerald-400" : "text-red-500 dark:text-red-400"}`}>{fmt.pct(regime.ret_60d_pct, 1)}</span>
                    </div>
                    <Meter value={Math.min(100, Math.abs(regime.ret_60d_pct ?? 0) * 5)} tone={(regime.ret_60d_pct ?? 0) >= 0 ? "pos" : "neg"} />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {Object.entries(regime.strategy_fit ?? {})
                    .filter(([k]) => k !== "note")
                    .map(([k, v]) => (
                      <div key={k} className={`flex flex-col justify-between rounded-md border px-2 py-1.5 ${FIT_TONE[String(v)] ?? "border-zinc-400/30 text-zinc-500 dark:text-zinc-300"}`}>
                        <div className="text-[9px] font-semibold tracking-wider text-muted-foreground">{FIT_LABEL[k] ?? k.toUpperCase()}</div>
                        <div className="mt-1 text-[9px] font-bold leading-tight">{FIT_VALUE[String(v)] ?? String(v).replace(/_/g, " ")}</div>
                      </div>
                    ))}
                </div>

                <p className="text-[11px] text-muted-foreground leading-relaxed">{regime.strategy_fit?.note}</p>

                <div className="space-y-1 text-[10px] text-muted-foreground">
                  {(regime.reasons ?? []).slice(0, 3).map((r: string, i: number) => (
                    <div key={i} className="flex gap-1.5">
                      <span className="text-primary/70">▸</span> {r}
                    </div>
                  ))}
                </div>

                <Button variant="outline" size="sm" className="w-full gap-1.5" onClick={() => go("regime")}>
                  Regime Monitor <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </>
            ) : (
              <div className="text-sm text-muted-foreground py-4 text-center">Regime engine unavailable (needs 210+ index bars).</div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recommendations */}
      <Card className="card-lift">
        <CardHeader className="pb-3"><CardTitle className="text-[13px] font-semibold">Latest Trade Recommendations</CardTitle></CardHeader>
        <CardContent>
          {recs?.recommendations?.length ? (
            <Stagger className="space-y-1.5" gap={0.06} delay={0.1}>
              {recs.recommendations.slice(0, 4).map((r: any) => (
                <StaggerItem key={r.id}>
                  <button
                    onClick={() => go("recommendations")}
                    className="group w-full flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card/50 px-3 py-2.5 text-left transition-all hover:border-primary/30 hover:bg-accent/40"
                  >
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2">
                        <span className="num text-sm font-semibold tracking-tight">{r.symbol}</span>
                        <span className="text-[11px] text-muted-foreground truncate">{r.name}</span>
                      </div>
                      <div className="num mt-0.5 text-[10px] text-muted-foreground">
                        {fmt.ago(r.createdAt)} · R:R {fmt.num(r.riskReward)} · {r.committeeMode}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="hidden sm:block w-24">
                        <div className="flex items-center justify-between text-[9px] text-muted-foreground mb-1">
                          <span className="uppercase tracking-wider">Conf</span>
                          <span className="num text-foreground/70">{fmt.num(r.confidence, 0)}</span>
                        </div>
                        <Meter value={(r.confidence ?? 0) * 100} tone={(r.confidence ?? 0) >= 0.65 ? "pos" : (r.confidence ?? 0) >= 0.4 ? "warn" : "flat"} height={4} />
                      </div>
                      <Badge variant="outline" className="text-[9px] tracking-widest">{r.status.replace(/_/g, " ")}</Badge>
                      <VerdictBadge verdict={r.recommendation} />
                    </div>
                  </button>
                </StaggerItem>
              ))}
              <StaggerItem>
                <Button variant="outline" size="sm" className="w-full mt-1 gap-1.5" onClick={() => go("recommendations")}>
                  All Recommendations &amp; Approvals <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </StaggerItem>
            </Stagger>
          ) : (
            <div className="text-sm text-muted-foreground py-6 text-center">No recommendations yet.</div>
          )}
        </CardContent>
      </Card>

      <NoticeBox>
        <b>System:</b> {health?.providers?.filter((p: any) => p.status === "UP").map((p: any) => `${p.provider}(${p.mode})`).join(", ") || "providers loading"} ·
        {" "}LIVE trading: <b>disabled in code</b> (compliance). All prices labeled; unofficial sources never drive orders.
      </NoticeBox>
      <ResearchDisclaimer />
    </div>
  );
}
