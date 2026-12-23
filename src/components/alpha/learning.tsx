"use client";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api, fmt, Kpi, SectionTitle, NoticeBox, Loading, ErrorNote, pnlCls, Stagger, StaggerItem } from "./shared";
import {
  BrainCircuit, Database, FlaskConical, GitBranch, History, Library,
  RefreshCw, Search, ShieldCheck, Sparkles, TrendingUp, Trophy,
} from "lucide-react";

type Tab = "overview" | "analytics" | "memory" | "models" | "skills" | "timeline";

function B({ children, tone = "flat" }: { children: React.ReactNode; tone?: "pos" | "neg" | "warn" | "flat" }) {
  const cls = tone === "pos" ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
    : tone === "neg" ? "border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400"
    : tone === "warn" ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300"
    : "border-border text-muted-foreground";
  return <Badge variant="outline" className={`text-[9px] tracking-wider ${cls}`}>{children}</Badge>;
}

function statusTone(s: string): "pos" | "neg" | "warn" | "flat" {
  if (["COMPLETE", "REVIEWED", "ACTIVE", "VERIFIED", "PAPER_SHADOW", "PASSED", "OK", "VALIDATED"].includes(s)) return "pos";
  if (["FAILED", "REJECTED", "ARCHIVED", "RETIRED", "DRIFT"].includes(s)) return "neg";
  if (["PROPOSED", "UNDER_REVIEW", "STALE", "WATCH", "INCONCLUSIVE", "EXPERIMENTAL", "PENDING"].includes(s)) return "warn";
  return "flat";
}

export function LearningIntelligence({ refreshKey = 0 }: { refreshKey?: number }) {
  const [tab, setTab] = React.useState<Tab>("overview");
  const [data, setData] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<Error | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true); setError(null);
    try { setData(await api("/api/learning")); }
    catch (e: any) { setError(e); }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { void load(); }, [load, refreshKey]);

  const act = async (label: string, body: Record<string, unknown>, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(label); setNotice(null);
    try {
      const res = await api("/api/learning", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setNotice(`${label}: ${JSON.stringify(res).slice(0, 240)}`);
      await load();
    } catch (e: any) {
      setNotice(`${label} failed: ${e.message}`);
    } finally { setBusy(null); }
  };

  if (loading && !data) return <Loading rows={5} />;
  if (error) return <ErrorNote error={error} />;
  if (!data) return null;

  const o = data.overview;
  const a = data.analytics;
  const tabs: Array<{ key: Tab; label: string; icon: any }> = [
    { key: "overview", label: "Experience Overview", icon: BrainCircuit },
    { key: "analytics", label: "Learning Analytics", icon: TrendingUp },
    { key: "memory", label: "Memory Explorer", icon: Search },
    { key: "models", label: "Model Laboratory", icon: FlaskConical },
    { key: "skills", label: "Lessons & Skills", icon: Library },
    { key: "timeline", label: "Learning Timeline", icon: History },
  ];

  return (
    <div className="space-y-5">
      <SectionTitle
        eyebrow="SELF-LEARNING INTELLIGENCE"
        title="Learning Intelligence Center"
        subtitle="Every reconciled paper trade becomes an immutable experience, a labeled research row, an evidence-backed review and — only after validation — a versioned skill. Statistical models are promoted only by the owner after an out-of-sample gate. Live trading remains disabled."
        right={
          <div className="flex items-center gap-2">
            <B tone="pos"><ShieldCheck className="h-3 w-3 mr-1" /> RISK FIREWALL INDEPENDENT</B>
            <Button size="sm" variant="outline" onClick={() => act("Run learning tick", { action: "tick" }, "Run one learning cycle (sweep queue, reviews, training check)?")} disabled={!!busy}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${busy ? "animate-spin" : ""}`} /> Tick
            </Button>
          </div>
        }
      />

      {notice && <NoticeBox kind="warn"><span className="break-all">{notice}</span></NoticeBox>}

      <div className="flex flex-wrap gap-1.5 border-b pb-2">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12px] transition-colors ${tab === t.key ? "bg-primary/12 text-primary border border-primary/25" : "text-muted-foreground hover:bg-accent/50"}`}>
            <t.icon className="h-3.5 w-3.5" /> {t.label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="space-y-5">
          <Stagger className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi title="Trades learned" value={o.experience.total} sub={`${o.experience.reviewed} reviewed · ${o.experience.notYetLearned} awaiting ingestion`} tone="pos" icon={<Database className="h-4 w-4" />} index={0} />
            <Kpi title="Active skills" value={o.memory.skillsActive} sub={`${o.memory.skillVersionsPendingApproval} version(s) pending approval`} icon={<Library className="h-4 w-4" />} index={1} />
            <Kpi title="Saved lessons" value={o.memory.lessonsTotal} sub={`${o.memory.verified} verified · ${o.memory.activeLessons} active · ${o.memory.stale} stale`} icon={<Sparkles className="h-4 w-4" />} index={2} />
            <Kpi title="Champion models" value={`${o.models.promotedCount}/6`} sub={o.models.latestDataset ? `dataset ${o.models.latestDataset.version} · ${o.models.latestDataset.rows} rows` : "no dataset yet"} icon={<Trophy className="h-4 w-4" />} index={3} />
          </Stagger>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-4">
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground mb-2">Pipeline state</div>
              <div className="space-y-1.5 text-[12px]">
                <Row k="Closed paper trades" v={String(o.experience.closedTrades)} />
                <Row k="Awaiting learning (recovered by sweep)" v={String(o.experience.notYetLearned)} tone={o.experience.notYetLearned ? "warn" : "flat"} />
                <Row k="Failed pipeline stages" v={String(o.experience.pipelineFailedRuns)} tone={o.experience.pipelineFailedRuns ? "neg" : "flat"} />
                <Row k="Lessons under review (conflict/staleness)" v={String(o.memory.underReview)} tone={o.memory.underReview ? "warn" : "flat"} />
                <Row k="Research hypotheses" v={String(o.research.hypotheses)} />
                <Row k="Experiments passed" v={`${o.research.passedExperiments}/${o.research.experiments}`} />
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Button size="sm" variant="outline" onClick={() => act("Sweep queue", { action: "sweep", limit: 10 })} disabled={!!busy}>Sweep unlearned trades</Button>
                <Button size="sm" variant="outline" onClick={() => act("Reindex memory", { action: "reindex" })} disabled={!!busy}>Reindex search</Button>
                <Button size="sm" variant="outline" onClick={() => act("Seed skills", { action: "seed_skills" })} disabled={!!busy}>Seed skill catalog</Button>
              </div>
            </Card>

            <Card className="p-4">
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground mb-2">Controlled training</div>
              <div className="space-y-1.5 text-[12px]">
                <Row k="Training due" v={data.training.due ? "YES" : "NO"} tone={data.training.due ? "warn" : "flat"} />
                <Row k="New observations since champion" v={String(data.training.newObservations)} />
                <Row k="Minimum new observations" v={String(data.training.thresholds.minNewObservations)} />
                <Row k="Minimum dataset rows" v={String(data.training.thresholds.minRows)} />
                <Row k="Champion" v={data.training.champion ? `${data.training.champion.modelId}@${data.training.champion.version}` : "none"} />
              </div>
              <p className="mt-3 text-[11px] text-muted-foreground leading-relaxed">
                Trades update memory immediately; the production model is retrained only when the declared thresholds are met, on a chronological,
                leak-checked dataset. A challenger never replaces the champion automatically.
              </p>
              <Button size="sm" className="mt-2" onClick={() => act("Train models", { action: "train" }, "Run a controlled training cycle? Champions will NOT change.")} disabled={!!busy}>
                Run controlled training
              </Button>
            </Card>
          </div>

          <Card className="p-4">
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground mb-2">Safety boundary</div>
            <div className="grid gap-2 sm:grid-cols-2 text-[12px]">
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/[0.06] p-2.5">Live trading: <b>disabled</b> — no learning path can enable it.</div>
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/[0.06] p-2.5">Risk policy / stops / sizing: <b>owned by the deterministic engine</b>, not by learning.</div>
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/[0.06] p-2.5">Automatic model promotion: <b>never</b> — owner approval only.</div>
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/[0.06] p-2.5">Lessons without source trade IDs: <b>refused</b> at write time.</div>
            </div>
          </Card>

          <Card className="p-4">
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground mb-2">Recent learning runs</div>
            <div className="space-y-1.5">
              {(data.runs ?? []).slice(0, 8).map((r: any) => (
                <div key={r.id} className="flex flex-wrap items-center gap-2 text-[11px] border-b border-border/50 pb-1.5">
                  <B tone={statusTone(r.status)}>{r.status}</B>
                  <span className="font-medium">{r.stage}</span>
                  <span className="text-muted-foreground">{r.tradeId ? `trade ${String(r.tradeId).slice(0, 10)}` : "scheduled"}</span>
                  <span className="ml-auto text-muted-foreground">{fmt.time(r.startedAt)}</span>
                  {r.error && <span className="w-full text-red-500">{r.error}</span>}
                </div>
              ))}
              {!(data.runs ?? []).length && <div className="text-[12px] text-muted-foreground">No learning runs yet — close a paper trade or run a tick.</div>}
            </div>
          </Card>
        </div>
      )}

      {tab === "analytics" && (
        <div className="space-y-4">
          <NoticeBox>{a.note} {a.totals.low_sample ? "Sample below 20 — treat every table as anecdotal." : ""}</NoticeBox>
          <Stagger className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi title="Expectancy" value={`${fmt.num(a.totals.expectancy_r)}R`} sub={`${a.totals.n} learned trades`} tone={(a.totals.expectancy_r ?? 0) >= 0 ? "pos" : "neg"} index={0} />
            <Kpi title="Win rate" value={a.totals.win_rate != null ? `${(a.totals.win_rate * 100).toFixed(1)}%` : "—"} sub={`W ${a.totals.wins} / L ${a.totals.losses}`} index={1} />
            <Kpi title="Expected shortfall (worst 20%)" value={`${fmt.num(a.totals.expected_shortfall_r)}R`} tone="neg" index={2} />
            <Kpi title="Streaks" value={`${a.streaks.current_wins}W / ${a.streaks.current_losses}L`} sub={`max ${a.streaks.max_wins}W · ${a.streaks.max_losses}L`} index={3} />
          </Stagger>

          <div className="grid gap-4 lg:grid-cols-2">
            <GroupTable title="Performance by market regime" rows={a.by_regime} />
            <GroupTable title="Performance by strategy" rows={a.by_strategy} />
            <GroupTable title="Performance by setup type" rows={a.by_setup} />
            <GroupTable title="Process × outcome quadrants" rows={a.by_quadrant} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-4">
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground mb-2">Exit effectiveness</div>
              <MiniTable head={["Exit", "n", "Expectancy", "Win rate", "ES"]}
                rows={a.exits.map((e: any) => [e.key, e.n, `${fmt.num(e.expectancy_r)}R`, e.win_rate != null ? `${(e.win_rate * 100).toFixed(1)}%` : "—", `${fmt.num(e.expected_shortfall_r)}R`])} />
            </Card>
            <Card className="p-4">
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground mb-2">MAE / MFE distribution</div>
              <MiniTable head={["Metric", "P50", "P90", "Mean", "n"]}
                rows={[
                  ["MFE", fmt.inr(a.excursions.mfe.p50), fmt.inr(a.excursions.mfe.p90), fmt.inr(a.excursions.mfe.mean), a.excursions.mfe.n],
                  ["MAE", fmt.inr(a.excursions.mae.p50), fmt.inr(a.excursions.mae.p90), fmt.inr(a.excursions.mae.mean), a.excursions.mae.n],
                ]} />
              <div className="mt-3 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground mb-1">R distribution</div>
              <div className="text-[12px]">P10 {fmt.num(a.totals.r_distribution.p10)}R · Median {fmt.num(a.totals.r_distribution.median)}R · P90 {fmt.num(a.totals.r_distribution.p90)}R</div>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-4">
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground mb-2">Slippage by instrument</div>
              <MiniTable head={["Symbol", "n", "Mean bps", "Max bps"]}
                rows={a.slippage_by_instrument.slice(0, 10).map((s: any) => [s.symbol, s.n, fmt.num(s.mean_bps, 1), fmt.num(s.max_bps, 1)])} />
            </Card>
            <Card className="p-4">
              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground mb-2">Strategy deterioration (first vs second half)</div>
              <MiniTable head={["Strategy", "n", "Early", "Late", "Flag"]}
                rows={a.deterioration.map((d: any) => [d.strategy, d.n, `${fmt.num(d.early_expectancy_r)}R`, `${fmt.num(d.late_expectancy_r)}R`, d.flag])} />
              {!a.deterioration.length && <div className="text-[12px] text-muted-foreground">Needs ≥12 trades per strategy.</div>}
            </Card>
          </div>
        </div>
      )}

      {tab === "memory" && <MemoryExplorer />}

      {tab === "models" && (
        <ModelLab data={data} act={act} busy={busy} />
      )}

      {tab === "skills" && (
        <SkillsAndLessons data={data} act={act} busy={busy} />
      )}

      {tab === "timeline" && (
        <Card className="p-4">
          <div className="flex items-center gap-2 mb-3">
            <History className="h-4 w-4 text-primary" />
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">How knowledge evolved</div>
          </div>
          <div className="relative space-y-2 border-l border-border pl-3">
            {(data.timeline.items ?? []).map((it: any, i: number) => (
              <div key={`${it.kind}-${it.ref}-${i}`} className="relative">
                <span className="absolute -left-[17px] top-1.5 h-2 w-2 rounded-full bg-primary/70" />
                <div className="flex flex-wrap items-center gap-2">
                  <B>{it.kind}</B>
                  <span className="text-[12px] font-medium">{it.title}</span>
                  <span className="ml-auto text-[10px] text-muted-foreground">{fmt.time(it.at)}</span>
                </div>
                {it.detail && <div className="text-[11px] text-muted-foreground mt-0.5">{it.detail}</div>}
              </div>
            ))}
            {!(data.timeline.items ?? []).length && <div className="text-[12px] text-muted-foreground">Nothing learned yet.</div>}
          </div>
        </Card>
      )}
    </div>
  );
}

function Row({ k, v, tone = "flat" }: { k: string; v: string; tone?: "pos" | "neg" | "warn" | "flat" }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">{k}</span>
      <span className={`num font-medium ${tone === "neg" ? "text-red-500" : tone === "warn" ? "text-amber-500" : tone === "pos" ? "text-emerald-500" : ""}`}>{v}</span>
    </div>
  );
}

function MiniTable({ head, rows }: { head: string[]; rows: any[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[11px]">
        <thead><tr className="border-b">{head.map((h) => <th key={h} className="text-left font-medium text-muted-foreground py-1.5 pr-3">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border/40">
              {r.map((c, j) => <td key={j} className={`py-1.5 pr-3 ${typeof c === "number" || /^-?\d/.test(String(c)) ? "num" : ""}`}>{String(c)}</td>)}
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={head.length} className="py-2 text-muted-foreground">No observations.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function GroupTable({ title, rows }: { title: string; rows: any[] }) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">{title}</div>
        {rows.some((r) => r.low_sample) && <B tone="warn">LOW SAMPLE</B>}
      </div>
      <MiniTable head={["Group", "n", "Expectancy", "Win rate", "ES"]}
        rows={rows.map((r) => [r.key, r.n, `${fmt.num(r.expectancy_r)}R`, r.win_rate != null ? `${(r.win_rate * 100).toFixed(1)}%` : "—", `${fmt.num(r.expected_shortfall_r)}R`])} />
    </Card>
  );
}

function MemoryExplorer() {
  const [q, setQ] = React.useState("");
  const [rows, setRows] = React.useState<any[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [detail, setDetail] = React.useState<any>(null);
  const [err, setErr] = React.useState<Error | null>(null);

  const search = async () => {
    setLoading(true); setErr(null);
    try {
      const res = await api(`/api/learning/experiences?q=${encodeURIComponent(q)}&limit=50`);
      setRows(res.rows ?? []);
    } catch (e: any) { setErr(e); } finally { setLoading(false); }
  };
  React.useEffect(() => { void search(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const open = async (id: string) => {
    setDetail(null);
    try { setDetail(await api(`/api/learning/experiences/${id}`)); } catch (e: any) { setErr(e); }
  };

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input className="pl-8 h-9 text-[12px]" placeholder="Search hypotheses, setups, regimes, rule flags…" value={q}
              onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void search(); }} />
          </div>
          <Button size="sm" onClick={() => void search()} disabled={loading}>Search episodic memory</Button>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">Full-text search over immutable experience snapshots. Every hit carries its exact trade ID so the memory can be verified against the source record.</p>
      </Card>
      {err && <ErrorNote error={err} />}
      {loading ? <Loading rows={3} /> : (
        <Card className="p-4">
          <MiniTable head={["Symbol", "Strategy", "Setup", "Regime", "R", "Net", "Quadrant", "Status", ""]}
            rows={rows.map((r) => [r.symbol, r.strategy ?? "—", r.setup ?? "—", r.regime ?? "—",
              fmt.num(r.rMultiple), fmt.inr(r.netPnl), r.quadrant ?? "—", r.status, "open"])} />
          <div className="mt-3 space-y-1">
            {rows.map((r) => (
              <button key={r.id} onClick={() => void open(r.id)}
                className="w-full text-left text-[11px] rounded-md border px-2 py-1.5 hover:bg-accent/40 flex flex-wrap items-center gap-2">
                <B>{r.status}</B><span className="font-medium">{r.symbol}</span>
                <span className="text-muted-foreground">{r.strategy ?? "unattributed"} · {r.setup ?? "unclassified"} · {r.regime ?? "regime unknown"}</span>
                <span className={`ml-auto num ${pnlCls(r.netPnl ?? 0)}`}>{fmt.num(r.rMultiple)}R / {fmt.inr(r.netPnl)}</span>
                <span className="text-muted-foreground">{fmt.time(r.exitAt)}</span>
              </button>
            ))}
            {!rows.length && <div className="text-[12px] text-muted-foreground">No experiences match. Close a paper trade to create one.</div>}
          </div>
        </Card>
      )}

      {detail && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <B tone={statusTone(detail.status)}>{detail.status}</B>
            <span className="text-[13px] font-semibold">{detail.symbol} · {detail.strategy ?? "UNATTRIBUTED"}</span>
            <span className="text-[11px] text-muted-foreground">{detail.setup ?? "unclassified"} / {detail.regime ?? "regime unknown"} / {detail.direction}</span>
            <Badge variant="outline" className="ml-auto text-[9px]">completeness {(Number(detail.completeness) * 100).toFixed(0)}%</Badge>
          </div>
          {detail.review && (
            <div className="rounded-lg border bg-muted/30 p-3">
              <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1">Learning review · {detail.reviewMode}</div>
              <p className="text-[12px] leading-relaxed">{detail.review.summary}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <B tone={statusTone(detail.review.process_quality === "GOOD" ? "OK" : "WATCH")}>PROCESS {detail.review.process_quality}</B>
                <B tone={detail.review.financial_outcome === "PROFIT" ? "pos" : "neg"}>{detail.review.financial_outcome}</B>
                <B tone="flat">{detail.review.quadrant}</B>
              </div>
            </div>
          )}
          <div className="grid gap-3 lg:grid-cols-2">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1">Snapshot features (entry-time)</div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px]">
                {Object.entries(detail.preTrade?.features ?? {}).slice(0, 18).map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-border/30 py-0.5"><span className="text-muted-foreground">{k}</span><span className="num">{String(v ?? "n/a")}</span></div>
                ))}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1">Review questions</div>
              <div className="space-y-1 max-h-64 overflow-y-auto">
                {(detail.review?.questions ?? []).map((qq: any) => (
                  <div key={qq.n} className="text-[11px] border-b border-border/30 pb-1">
                    <span className="text-muted-foreground">{qq.n}.</span> {qq.question} <B tone={qq.answer === "YES" ? "pos" : qq.answer === "NO" ? "neg" : "warn"}>{qq.answer}</B>
                    {qq.evidence?.[0] && <div className="text-muted-foreground mt-0.5">{qq.evidence[0]}</div>}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-1">Append-only event history</div>
            <div className="space-y-1 max-h-40 overflow-y-auto">
              {(detail.events ?? []).map((e: any) => (
                <div key={e.id} className="text-[11px] flex gap-2 border-b border-border/30 pb-0.5">
                  <span className="text-muted-foreground w-32 shrink-0">{fmt.time(e.ts)}</span>
                  <B>{e.kind}</B><span className="truncate">{e.detail}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

function ModelLab({ data, act, busy }: { data: any; act: any; busy: string | null }) {
  return (
    <div className="space-y-4">
      <NoticeBox>
        Promotion requires out-of-sample evidence, a passing champion/challenger gate and the owner&apos;s explicit confirmation.
        A champion is a PAPER_SHADOW research reference only — it cannot change live trading, risk limits, stops or order size.
      </NoticeBox>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Object.entries(data.models.champion ?? {}).map(([id, c]: any) => (
          <Card key={id} className="p-3">
            <div className="flex items-center justify-between">
              <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">{id}</div>
              {c ? <B tone="pos">CHAMPION</B> : <B>NONE</B>}
            </div>
            <div className="mt-1 text-[16px] font-semibold num">{c ? `v${c.version}` : "—"}</div>
            <div className="text-[10px] text-muted-foreground">{c ? `${c.state} · ${fmt.time(c.trainedAt)}` : "no promoted model"}</div>
            <div className="mt-2 flex gap-1.5">
              <Button size="sm" variant="outline" className="h-6 text-[10px]" disabled={!!busy}
                onClick={() => act("Drift check", { action: "drift", modelId: id })}>Drift</Button>
              <Button size="sm" variant="outline" className="h-6 text-[10px]" disabled={!!busy || !c}
                onClick={() => act("Rollback model", { action: "rollback_model", modelId: id, actor: "OWNER_WEB", confirmToken: "ROLLBACK" },
                  `Roll ${id} back to the previous promoted version?`)}>Rollback</Button>
            </div>
          </Card>
        ))}
      </div>

      <Card className="p-4">
        <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground mb-2">Registered versions</div>
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead><tr className="border-b">
              {["Model", "Version", "State", "AUC", "Calib.", "n OOS", "Gate", "Trained", ""].map((h) => (
                <th key={h} className="text-left font-medium text-muted-foreground py-1.5 pr-3">{h}</th>
              ))}
            </tr></thead>
            <tbody>
              {(data.models.models ?? []).slice(0, 40).map((m: any) => (
                <tr key={m.id} className="border-b border-border/40">
                  <td className="py-1.5 pr-3 font-medium">{m.modelId}</td>
                  <td className="py-1.5 pr-3 num">{m.version}{m.isChampion ? " ★" : ""}</td>
                  <td className="py-1.5 pr-3"><B tone={statusTone(m.state)}>{m.state}</B></td>
                  <td className="py-1.5 pr-3 num">{fmt.num(m.metrics?.auc, 3)}</td>
                  <td className="py-1.5 pr-3 num">{fmt.num(m.metrics?.calibration_error, 3)}</td>
                  <td className="py-1.5 pr-3 num">{m.metrics?.n_out_of_sample ?? "—"}</td>
                  <td className="py-1.5 pr-3"><B tone={statusTone(m.gate?.decision ?? "PENDING")}>{m.gate?.decision ?? "not run"}</B></td>
                  <td className="py-1.5 pr-3 text-muted-foreground">{fmt.time(m.trainedAt)}</td>
                  <td className="py-1.5">
                    <Button size="sm" variant="outline" className="h-6 text-[10px]" disabled={!!busy || m.isChampion || !m.gate || m.gate.decision !== "ELIGIBLE_FOR_REVIEW"}
                      onClick={() => act("Promote model", { action: "promote_model", modelId: m.modelId, version: m.version, actor: "OWNER_WEB", confirmToken: "PROMOTE" },
                        `Promote ${m.modelId}@${m.version} to PAPER_SHADOW champion?`)}>Promote</Button>
                  </td>
                </tr>
              ))}
              {!(data.models.models ?? []).length && <tr><td colSpan={9} className="py-3 text-muted-foreground">No model has been trained. Collect at least 30 learned trades, then run controlled training.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-4">
        <div className="flex items-center gap-2 mb-2">
          <FlaskConical className="h-4 w-4 text-primary" />
          <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Research hypotheses & experiments</div>
        </div>
        <div className="space-y-1.5">
          {(data.research.hypotheses ?? []).slice(0, 10).map((h: any) => (
            <div key={h.id} className="text-[11px] border-b border-border/40 pb-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <B>{h.code}</B><B tone={statusTone(h.status)}>{h.status}</B>
                <span className="font-medium">{h.statement}</span>
                <span className="ml-auto text-muted-foreground">{fmt.time(h.createdAt)}</span>
              </div>
              <div className="text-muted-foreground mt-0.5">{h.rationale}</div>
            </div>
          ))}
          {!(data.research.hypotheses ?? []).length && <div className="text-[12px] text-muted-foreground">No hypotheses yet — the reviewer proposes them when a trade shows a repeatable pattern.</div>}
        </div>
      </Card>
    </div>
  );
}

function SkillsAndLessons({ data, act, busy }: { data: any; act: any; busy: string | null }) {
  const [selected, setSelected] = React.useState<any>(null);
  const openLesson = async (id: string) => {
    try { setSelected(await api(`/api/learning/lessons/${id}`)); } catch { setSelected(null); }
  };
  return (
    <div className="space-y-4">
      <NoticeBox>
        Research memory (semantic findings) may update automatically to VERIFIED. Procedures (skills) cannot: every new version is a DRAFT
        until the owner activates it. Contradictory findings are quarantined as UNDER_REVIEW. Lessons without source trade IDs are refused.
      </NoticeBox>

      <Card className="p-4">
        <div className="flex items-center gap-2 mb-2">
          <Library className="h-4 w-4 text-primary" />
          <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Versioned trading skills ({data.skills.length})</div>
        </div>
        <div className="space-y-2">
          {(data.skills ?? []).map((s: any) => {
            const current = s.versions.find((v: any) => v.version === s.currentVersion);
            const drafts = s.versions.filter((v: any) => v.validationStatus === "DRAFT");
            return (
              <div key={s.id} className="rounded-lg border p-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] font-semibold">{s.name}</span>
                  <B>{s.category}</B>
                  <Badge variant="outline" className="text-[9px]">v{s.currentVersion}</Badge>
                  {s.riskRelated && <B tone="warn">RISK-RELATED</B>}
                  {drafts.length > 0 && <B tone="warn">{drafts.length} DRAFT</B>}
                </div>
                <div className="text-[11px] text-muted-foreground mt-1">{s.purpose}</div>
                {current && (
                  <div className="mt-1 text-[11px]">
                    <span className="text-muted-foreground">When: </span>{current.whenToApply}
                  </div>
                )}
                {drafts.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {drafts.map((d: any) => (
                      <Button key={d.id} size="sm" variant="outline" className="h-6 text-[10px]" disabled={!!busy}
                        onClick={() => act("Activate skill", { action: "activate_skill", skillId: s.id, version: d.version, actor: "OWNER_WEB", confirmToken: s.riskRelated ? "APPROVE" : undefined },
                          `Activate ${s.name} v${d.version}? This changes procedural knowledge only — risk limits are untouched.`)}>
                        Activate v{d.version}
                      </Button>
                    ))}
                  </div>
                )}
                {s.versions.length > 1 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {s.versions.filter((v: any) => v.version !== s.currentVersion).slice(0, 4).map((v: any) => (
                      <Button key={v.id} size="sm" variant="ghost" className="h-5 text-[9px]" disabled={!!busy}
                        onClick={() => act("Rollback skill", { action: "rollback_skill", skillId: s.id, toVersion: v.version, actor: "OWNER_WEB" },
                          `Roll ${s.name} back to v${v.version}?`)}>
                        → v{v.version}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <Card className="p-4">
        <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground mb-2">Lessons ({data.lessons.length})</div>
        <div className="space-y-1.5">
          {(data.lessons ?? []).slice(0, 25).map((l: any) => (
            <div key={l.id} className="text-[11px] border-b border-border/40 pb-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <B tone={statusTone(l.status)}>{l.status}</B>
                <span className="font-medium">{l.title}</span>
                <B>{l.kind}</B>
                <span className="text-muted-foreground">n={l.evidenceCount} · conf {fmt.num(l.confidence, 3)}</span>
                <button className="ml-auto text-primary underline" onClick={() => void openLesson(l.id)}>evidence</button>
              </div>
              <div className="text-muted-foreground mt-0.5">{l.statement}</div>
              <div className="mt-1 flex gap-1.5">
                {l.status === "PROPOSED" && <Button size="sm" variant="outline" className="h-6 text-[10px]" disabled={!!busy}
                  onClick={() => act("Verify lesson", { action: "transition_lesson", id: l.id, status: "VERIFIED", actor: "OWNER_WEB" })}>Verify</Button>}
                {["VERIFIED", "PROPOSED"].includes(l.status) && <Button size="sm" variant="outline" className="h-6 text-[10px]" disabled={!!busy}
                  onClick={() => act("Activate lesson", { action: "transition_lesson", id: l.id, status: "ACTIVE", actor: "OWNER_WEB" },
                    "Activate this lesson? It can influence procedures but never risk limits.")}>Activate</Button>}
                {l.status !== "ARCHIVED" && <Button size="sm" variant="ghost" className="h-6 text-[10px]" disabled={!!busy}
                  onClick={() => act("Archive lesson", { action: "transition_lesson", id: l.id, status: "ARCHIVED", actor: "OWNER_WEB" })}>Archive</Button>}
              </div>
            </div>
          ))}
          {!(data.lessons ?? []).length && <div className="text-[12px] text-muted-foreground">No lessons yet — they require repeated evidence, not a single trade.</div>}
        </div>
      </Card>

      {selected && (
        <Card className="p-4 space-y-2">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-primary" />
            <span className="text-[12px] font-semibold">Evidence for: {selected.lesson.title}</span>
            <Button size="sm" variant="ghost" className="ml-auto h-6 text-[10px]" onClick={() => setSelected(null)}>close</Button>
          </div>
          <div className="text-[11px] text-muted-foreground">{selected.lesson.limitations}</div>
          <MiniTable head={["Trade", "Symbol", "Entry", "R", "Net", "Quadrant", "Exit"]}
            rows={(selected.sources ?? []).map((s: any) => [String(s.tradeId).slice(0, 12), s.symbol, fmt.time(s.entryAt), fmt.num(s.rMultiple), fmt.inr(s.netPnl), s.quadrant ?? "—", s.exitReason ?? "—"])} />
          <div className="text-[11px] text-muted-foreground">Contradicting trade IDs: {(selected.contradicting ?? []).length} · confidence {fmt.num(selected.stats?.confidence, 3)}</div>
        </Card>
      )}
    </div>
  );
}
