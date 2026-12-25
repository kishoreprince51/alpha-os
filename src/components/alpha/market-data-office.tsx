/**
 * MARKET DATA ENGINEERING OFFICE — the department's 8 screens (A–H).
 * Every widget is wired to the real /api/market-data/* endpoints; every
 * status comes from actual backend data. Configuration-required and
 * UNSUPPORTED states are shown honestly — never faked connections or prices.
 */
"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { api, SectionTitle, Loading, NoticeBox, fmt } from "./shared";
import {
  Database, Radio, ShieldCheck, History, Plug, Users, RefreshCw, PlayCircle,
  Download, Search, Activity, TriangleAlert, CircleSlash, CheckCircle2, Clock3,
} from "lucide-react";

function useApi<T>(path: string, deps: unknown[] = []) {
  const [data, setData] = React.useState<T | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const load = React.useCallback(async () => {
    try {
      setError(null);
      setData(await api<T>(path));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [path]);
  React.useEffect(() => { queueMicrotask(() => { void load(); }) }, deps);
  return { data, error, loading, reload: load };
}

const FRESHNESS_TONE: Record<string, string> = {
  LIVE: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  DELAYED: "bg-sky-500/15 text-sky-600 dark:text-sky-400",
  INDICATIVE: "bg-amber-500/15 text-amber-600 dark:text-amber-500",
  HISTORICAL: "bg-violet-500/15 text-violet-500",
  STALE: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
  UNAVAILABLE: "bg-rose-500/15 text-rose-600 dark:text-rose-400",
  CONFLICTED: "bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400",
};

const INTEGRATION_TONE: Record<string, string> = {
  OPERATIONAL: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  VERIFIED_RESTRICTED: "bg-sky-500/15 text-sky-600 dark:text-sky-400",
  INTERFACE_ONLY: "bg-amber-500/15 text-amber-600 dark:text-amber-500",
  CREDENTIALS_REQUIRED: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
  BLOCKED_NETWORK: "bg-rose-500/15 text-rose-600 dark:text-rose-400",
  DISABLED_PENDING_REVIEW: "bg-zinc-500/15 text-zinc-500",
};

const AGENT_STATE_TONE: Record<string, string> = {
  ACTIVE: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  ERROR: "bg-rose-500/15 text-rose-600 dark:text-rose-400",
  IDLE: "bg-zinc-500/15 text-zinc-400",
};

// ─────────────────────────── A. Department Overview ───────────────────────────

export function MdOverview() {
  const { data, loading, reload } = useApi<any>("/api/market-data/overview");
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Market Data Engineering" /><Loading rows={6} /></div>;
  const health = data.department.health;
  return (
    <div className="space-y-5">
      <SectionTitle title="Market Data Engineering — Department Overview" subtitle="Manager Harish and eight specialist engineers. States and assignments derive from real task activity — nothing is simulated." />
      <div className="grid gap-3 sm:grid-cols-4">
        <Card><CardContent className="pt-4">
          <div className="text-2xl font-bold">{data.pipelineHealth.providersOperational.length}/{data.pipelineHealth.providersTotal}</div>
          <div className="text-xs text-muted-foreground">providers enabled &amp; verified</div>
        </CardContent></Card>
        <Card><CardContent className="pt-4">
          <div className="text-2xl font-bold">{data.pipelineHealth.quarantine24h}</div>
          <div className="text-xs text-muted-foreground">quarantined records (24h)</div>
        </CardContent></Card>
        <Card><CardContent className="pt-4">
          <div className="text-2xl font-bold">{data.pipelineHealth.errors24h}</div>
          <div className="text-xs text-muted-foreground">feed errors (24h)</div>
        </CardContent></Card>
        <Card><CardContent className="pt-4">
          <div className="text-2xl font-bold">{data.pipelineHealth.mode}</div>
          <div className="text-xs text-muted-foreground">operating policy</div>
        </CardContent></Card>
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Database className="h-4 w-4" /> Department health</CardTitle></CardHeader>
        <CardContent className="space-y-1.5 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className={health === "OPERATIONAL" ? FRESHNESS_TONE.DELAYED : health === "DEGRADED" ? FRESHNESS_TONE.STALE : FRESHNESS_TONE.UNAVAILABLE}>
              {health.replace(/_/g, " ")}
            </Badge>
            <span className="text-xs text-muted-foreground">
              session {data.session.phase}{data.session.note ? ` (${data.session.note})` : ""} · IST {data.session.istTime}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Freshest validated observation: {data.pipelineHealth.freshestQuote
              ? `${data.pipelineHealth.freshestQuote.symbol} from ${data.pipelineHealth.freshestQuote.source} (${data.pipelineHealth.freshestQuote.freshness}) ${fmt.ago(data.pipelineHealth.freshestQuote.ts)}`
              : "none yet — run a collection cycle from the Live Market Monitor"}
            . Last ingest: {fmt.ago(data.pipelineHealth.lastIngestAt)}.
            {data.pipelineHealth.lastQualityReport && <> Quality success rate: <b>{data.pipelineHealth.lastQualityReport.successRate}%</b>.</>}
          </p>
          <p className="text-xs text-muted-foreground">
            Enabled providers: {data.enabledProviders.length ? data.enabledProviders.join(", ") : "none (configuration required)"}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Users className="h-4 w-4" /> The team — manager + 8 specialists</CardTitle></CardHeader>
        <CardContent className="grid gap-2 md:grid-cols-2">
          {data.department.agents.map((a: any) => (
            <div key={a.role} className="rounded-md border px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: a.accent }} />
                <span className="text-sm font-medium">{a.name}</span>
                <span className="text-xs text-muted-foreground truncate">{a.title}</span>
                <Badge variant="secondary" className={`ml-auto ${AGENT_STATE_TONE[a.currentState] ?? ""}`}>{a.currentState}</Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {a.assignment
                  ? <>Working on: <span className="text-foreground/80">{a.assignment.title}</span> (since {fmt.ago(a.assignment.startedAt)})</>
                  : a.lastCompleted
                    ? <>Last: {a.lastCompleted.title} — {a.lastCompleted.status.toLowerCase()} {fmt.ago(a.lastCompleted.at)}</>
                    : "No recorded task yet — waiting for the first scheduled cycle."}
              </p>
              <p className="text-[11px] text-muted-foreground/70">{a.tasks24h} task(s) in 24h · {a.errors7d} error(s) in 7d</p>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Latest manager report to the CEO</CardTitle></CardHeader>
        <CardContent className="space-y-1 text-sm">
          {data.latestManagerReport ? (
            <>
              <p className="text-xs text-muted-foreground">{fmt.time(data.latestManagerReport.at)} · priority {data.latestManagerReport.priority}</p>
              <p className="whitespace-pre-wrap">{data.latestManagerReport.body}</p>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">No manager report yet. Reports are sent after each EOD sync and source sweep — automatically, from real pipeline results.</p>
          )}
          <Button size="sm" variant="outline" className="mt-1" onClick={reload}><RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh</Button>
        </CardContent>
      </Card>
      <NoticeBox>
        Zero-budget policy: free sources only (NSE public MCP, TejHQ, Yahoo fallback, open-source adapters where reachable). No broker account or demat integration is required. Paid vendors stay disabled until the Owner approves and provides credentials — the manager can only recommend.
      </NoticeBox>
    </div>
  );
}

// ─────────────────────────── B. Data Provider Centre ───────────────────────────

export function MdProviders() {
  const { data, loading, reload } = useApi<any>("/api/market-data/sources");
  const { toast } = useToast();
  const [busy, setBusy] = React.useState<string | null>(null);
  const act = async (name: string, body: object, okMsg: (r: any) => string) => {
    setBusy(name);
    try {
      const r = await api<any>("/api/market-data/sources", { method: "POST", body: JSON.stringify(body) });
      toast({ title: okMsg(r), description: "" });
      await reload();
    } catch (e: any) { toast({ title: `${name} failed`, description: e.message, variant: "destructive" as any }); }
    setBusy(null);
  };
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Data Provider Centre" /><Loading rows={6} /></div>;
  return (
    <div className="space-y-5">
      <SectionTitle title="Data Provider Centre" subtitle="Ten adapters: free public services, datasets, open-source libraries and paid vendors. Connection results are real probes — failures are shown, never hidden." />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy === "sweep"} onClick={() => act("sweep", { action: "sweep" }, (r) => `Sweep ${r.status}: all providers re-verified`)}>
          <PlayCircle className="mr-1 h-3.5 w-3.5" />{busy === "sweep" ? "Verifying…" : "Run verification sweep"}
        </Button>
        <span className="text-xs text-muted-foreground self-center">mode: {data.mode} · {data.providers.filter((p: any) => p.enabled).length} enabled</span>
      </div>
      <div className="space-y-2">
        {data.providers.map((p: any) => (
          <Card key={p.id}>
            <CardContent className="pt-4 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">{p.name}</span>
                <Badge variant="secondary" className={INTEGRATION_TONE[p.integrationStatus] ?? ""}>{p.integrationStatus.replace(/_/g, " ")}</Badge>
                <Badge variant="outline">{p.category.replace(/_/g, " ")}</Badge>
                {p.isFree ? <Badge variant="outline" className="text-emerald-600">FREE</Badge> : <Badge variant="outline" className="text-orange-600">PAID</Badge>}
                {p.authRequired && <Badge variant="outline">AUTH: {p.authStatus}</Badge>}
                {p.requiresOwnerApproval && <Badge variant="outline" className="text-amber-600">OWNER APPROVAL REQUIRED</Badge>}
                <span className="ml-auto flex items-center gap-1.5">
                  <Button size="sm" variant="outline" disabled={busy === `test-${p.id}`} onClick={() => act(`test-${p.id}`, { action: "test", provider: p.id }, (r) => `${p.id}: ${r.ok ? "OK" : "FAIL"} (${r.latencyMs}ms)`)}>
                    <Plug className="mr-1 h-3.5 w-3.5" />{busy === `test-${p.id}` ? "Testing…" : "Test connection"}
                  </Button>
                  <Button size="sm" variant={p.enabled ? "destructive" : "outline"} disabled={busy === `en-${p.id}`} onClick={() => act(`en-${p.id}`, { action: p.enabled ? "disable" : "enable", provider: p.id }, (r) => r.status === "PENDING_APPROVAL" ? `Approval request ${r.approvalId} created — the Owner must decide` : `${p.id} ${r.status.toLowerCase()}`)}>
                    {p.enabled ? "Disable" : p.requiresOwnerApproval ? "Request activation" : "Enable"}
                  </Button>
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                {p.coverage.exchanges.join("/")} · {p.coverage.dataTypes.join(", ").toLowerCase()} · {p.coverage.historicalDepth} · latency {p.latencyClass.replace(/_/g, " ").toLowerCase()}
                {p.transport.length > 0 && <> · {p.transport.join("+")}</>}
              </p>
              <p className="text-xs text-muted-foreground">
                Permission <b>{p.permissionCategory.replace(/_/g, " ")}</b> · rate limits: {p.rateLimitNote} · health score {(p.healthScore * 100).toFixed(0)}%
              </p>
              <p className="text-xs text-muted-foreground/80">{p.notes}</p>
              <p className="text-xs text-muted-foreground/70">
                Licence: {p.licenceNote}
                {p.docsUrl && <> · <a className="underline hover:text-foreground" href={p.docsUrl} target="_blank" rel="noreferrer">documentation</a></>}
                {p.lastVerifiedAt && <> · verified {fmt.ago(p.lastVerifiedAt)}: {p.lastVerifyResult?.slice(0, 140)}</>}
              </p>
              {!p.envEnabled && <p className="text-[11px] text-amber-600">Env policy: {p.runtimeReason}</p>}
            </CardContent>
          </Card>
        ))}
      </div>
      <NoticeBox>
        TrueData and Global Financial Datafeeds remain disabled until the Owner obtains credentials and approves activation. The market-depth adapter stays disabled — no authorised depth feed is configured, and order-book depth is never manufactured.
      </NoticeBox>
    </div>
  );
}

// ─────────────────────────── C. Live Market Monitor ───────────────────────────

export function MdLiveMonitor() {
  const [q, setQ] = React.useState("");
  const { data, loading, reload } = useApi<any>("/api/market-data/quotes");
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const refresh = async () => {
    setBusy(true);
    try {
      const r = await api<any>("/api/market-data/quotes", { method: "POST", body: JSON.stringify({ action: "refresh" }) });
      toast({ title: `Collection cycle ${r.status}`, description: "Real provider requests were made; see the API & Connections screen for telemetry." });
      await reload();
    } catch (e: any) { toast({ title: "Refresh failed", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Live Market Monitor" /><Loading rows={6} /></div>;
  const rows = (data.instruments as any[]).filter((r) => !q || r.symbol.includes(q.toUpperCase()) || (r.name ?? "").toUpperCase().includes(q.toUpperCase()));
  return (
    <div className="space-y-5">
      <SectionTitle title="Live Market Monitor" subtitle="Validated quotes with source, exchange timestamp, received timestamp and honest delayed/indicative labelling. No price is fabricated; UNAVAILABLE means no source provided it." />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search symbol or name…" className="h-9 w-64 pl-8" />
        </div>
        <Button size="sm" disabled={busy} onClick={refresh}><RefreshCw className={`mr-1 h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />{busy ? "Collecting…" : "Run collection cycle"}</Button>
        <Badge variant="outline">session {data.session.phase}{data.session.note ? ` · ${data.session.note}` : ""}</Badge>
      </div>
      {rows.length === 0 ? (
        <Card><CardContent className="py-8 text-center space-y-2">
          <CircleSlash className="mx-auto h-8 w-8 text-muted-foreground/50" />
          <p className="text-sm font-medium">No validated quotes yet</p>
          <p className="text-xs text-muted-foreground">
            The collection cycle runs automatically every 5 minutes while the market is open (09:15–15:30 IST), or press “Run collection cycle”.
            Quotes arrive from the NSE public MCP service (delayed crawl snapshots) with Yahoo as labelled fallback.
          </p>
          <Button size="sm" variant="outline" onClick={refresh} disabled={busy}>{busy ? "Collecting…" : "Run first collection"}</Button>
        </CardContent></Card>
      ) : (
        <Card>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-3 py-2">Symbol</th><th className="px-3 py-2">Exchange</th>
                  <th className="px-3 py-2 text-right">LTP</th><th className="px-3 py-2 text-right">Change</th>
                  <th className="px-3 py-2 text-right">Volume</th><th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2">Exchange ts (IST)</th><th className="px-3 py-2">Received</th>
                  <th className="px-3 py-2">Freshness</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.exchange}-${r.symbol}`} className="border-b last:border-0">
                    <td className="px-3 py-2">
                      <div className="font-medium">{r.symbol}</div>
                      <div className="text-[11px] text-muted-foreground">{r.name}</div>
                      {r.sources.length > 1 && <div className="text-[11px] text-muted-foreground">{r.sources.length} sources</div>}
                    </td>
                    <td className="px-3 py-2 text-xs">{r.exchange}</td>
                    <td className="px-3 py-2 text-right num">{r.ltp != null ? fmt.inr(r.ltp, 2) : "—"}</td>
                    <td className={`px-3 py-2 text-right num ${(r.changePct ?? 0) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>{fmt.pct(r.changePct)}</td>
                    <td className="px-3 py-2 text-right num text-xs">{r.volume != null ? r.volume.toLocaleString("en-IN") : "—"}</td>
                    <td className="px-3 py-2 text-xs">{r.source}</td>
                    <td className="px-3 py-2 text-xs">{fmt.time(r.exchangeTs)}</td>
                    <td className="px-3 py-2 text-xs">{fmt.ago(r.receivedTs)}</td>
                    <td className="px-3 py-2">
                      <Badge variant="secondary" className={FRESHNESS_TONE[r.freshness] ?? ""}>{r.freshness}</Badge>
                      {r.isDelayed && r.delaySeconds != null && <span className="ml-1 text-[11px] text-muted-foreground">+{r.delaySeconds}s</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
      <NoticeBox>{data.note}</NoticeBox>
    </div>
  );
}

// ─────────────────────────── D. F&O Monitor ───────────────────────────

export function MdFnoMonitor() {
  const { data, loading } = useApi<any>("/api/market-data/fno");
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="F&O Monitor" /><Loading rows={5} /></div>;
  const c = data.coverage;
  return (
    <div className="space-y-5">
      <SectionTitle title="F&O Monitor — futures &amp; options data" subtitle="Honest coverage first: what is available, what is not, and why. Greeks shown anywhere are DERIVED (model output), never provider values." />
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ["Live option chain", c.liveOptionChain],
          ["EOD F&O bhavcopy", c.eodFuturesBhavcopy],
          ["Open interest", c.openInterest],
          ["Greeks engine", c.greeks],
        ].map(([label, status]) => (
          <Card key={label as string}><CardContent className="pt-4">
            <div className="text-sm font-semibold">{label as string}</div>
            <Badge variant="secondary" className={`mt-1 ${status === "UNSUPPORTED" ? FRESHNESS_TONE.UNAVAILABLE : status === "RESTRICTED" ? FRESHNESS_TONE.STALE : FRESHNESS_TONE.DELAYED}`}>{status as string}</Badge>
          </CardContent></Card>
        ))}
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><TriangleAlert className="h-4 w-4 text-amber-500" /> Why the chain is empty — the honest gap</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="text-muted-foreground">{c.explanation}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {Object.entries(c.vendorPaths as Record<string, { enabled: boolean; reason: string }>).map(([id, v]) => (
              <div key={id} className="rounded-md border px-3 py-2">
                <div className="flex items-center gap-2 text-sm font-medium">{id}<Badge variant="secondary" className={v.enabled ? FRESHNESS_TONE.DELAYED : "bg-zinc-500/15 text-zinc-400"}>{v.enabled ? "ENABLED" : "DISABLED"}</Badge></div>
                <p className="mt-1 text-[11px] text-muted-foreground">{v.reason}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{c.derivedExpiryScheduleNote} Next derived weekly candidates: {c.derivedExpiryCandidates.map((d: string) => d.slice(0, 10)).join(", ")}.</p>
        </CardContent>
      </Card>
      {data.contracts.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Stored contracts (provider-supplied only)</CardTitle></CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-xs text-muted-foreground">
                <th className="px-3 py-2">Underlying</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Expiry</th>
                <th className="px-3 py-2 text-right">Strike</th><th className="px-3 py-2 text-right">LTP</th><th className="px-3 py-2 text-right">OI</th>
                <th className="px-3 py-2 text-right">ΔOI</th><th className="px-3 py-2 text-right">Volume</th><th className="px-3 py-2">IV</th><th className="px-3 py-2">Source</th>
              </tr></thead>
              <tbody>
                {data.contracts.slice(0, 40).map((k: any, i: number) => (
                  <tr key={i} className="border-b last:border-0">
                    <td className="px-3 py-2 font-medium">{k.underlying}</td>
                    <td className="px-3 py-2">{k.instrumentType}</td>
                    <td className="px-3 py-2 text-xs">{k.expiry.slice(0, 10)}</td>
                    <td className="px-3 py-2 text-right num">{k.strike ?? "—"}</td>
                    <td className="px-3 py-2 text-right num">{k.ltp != null ? fmt.inr(k.ltp, 2) : "—"}</td>
                    <td className="px-3 py-2 text-right num">{k.openInterest?.toLocaleString("en-IN") ?? "—"}</td>
                    <td className="px-3 py-2 text-right num">{k.oiChange?.toLocaleString("en-IN") ?? "—"}</td>
                    <td className="px-3 py-2 text-right num">{k.volume?.toLocaleString("en-IN") ?? "—"}</td>
                    <td className="px-3 py-2 num text-xs">{k.impliedVol != null ? `${k.impliedVol}%` : "—"}</td>
                    <td className="px-3 py-2 text-xs">{k.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
      {data.greeksExample && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Activity className="h-4 w-4" /> Greeks calculator — DERIVED demonstration</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="text-xs text-muted-foreground">{data.greeksExample.note}</p>
            <p className="text-xs">Input: spot ₹{data.greeksExample.input.spot?.toLocaleString("en-IN")} · strike ₹{data.greeksExample.input.strike?.toLocaleString("en-IN")} · source {data.greeksExample.input.source} · received {fmt.ago(data.greeksExample.input.receivedTs)}</p>
            <div className="flex flex-wrap gap-2 text-xs">
              <Badge variant="outline">delta {data.greeksExample.result.delta ?? "n/a"}</Badge>
              <Badge variant="outline">gamma {data.greeksExample.result.gamma ?? "n/a"}</Badge>
              <Badge variant="outline">theta/day {data.greeksExample.result.theta ?? "n/a"}</Badge>
              <Badge variant="outline">vega {data.greeksExample.result.vega ?? "n/a"}</Badge>
              <Badge variant="outline">rho {data.greeksExample.result.rho ?? "n/a"}</Badge>
            </div>
            <p className="text-[11px] text-muted-foreground/70">
              Model {data.greeksExample.result.assumptions.model} · risk-free {data.greeksExample.result.assumptions.riskFreeRate * 100}% ({data.greeksExample.result.assumptions.interestRateSource}) · dividend {data.greeksExample.result.assumptions.dividendYield * 100}% ({data.greeksExample.result.assumptions.dividendNote})
              {data.greeksExample.result.delta == null && " — inputs unsuitable (no provider IV or option price to derive from); nulls are returned rather than fabricated values."}
            </p>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Underlyings the desk is ready to track</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-1.5">
          {data.underlyings.map((u: any) => (
            <Badge key={u.symbol} variant={u.kind === "INDEX" ? "secondary" : "outline"}>{u.symbol}</Badge>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

// ─────────────────────────── E. Data Quality Centre ───────────────────────────

export function MdQualityCentre() {
  const { data, loading, reload } = useApi<any>("/api/market-data/quality");
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const runReport = async () => {
    setBusy(true);
    try {
      const r = await api<any>("/api/market-data/quality", { method: "POST", body: JSON.stringify({ action: "run_report", windowHours: 24 }) });
      toast({ title: `Quality report: ${r.report.successRate}% success (${r.report.checked} checked)`, description: "" });
      await reload();
    } catch (e: any) { toast({ title: "Report failed", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Data Quality Centre" /><Loading rows={6} /></div>;
  return (
    <div className="space-y-5">
      <SectionTitle title="Data Quality Centre" subtitle="The Data Validation Agent's domain: quarantined records, rule failures, conflicts and success rates — from real validation runs." />
      <div className="grid gap-3 sm:grid-cols-4">
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.summary ? `${data.summary.successRate}%` : "—"}</div><div className="text-xs text-muted-foreground">validation success rate</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.quarantine.length}</div><div className="text-xs text-muted-foreground">quarantined records (recent)</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.validationEvents24h.conflicts}</div><div className="text-xs text-muted-foreground">cross-source conflicts (24h)</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.validationEvents24h.rejectionEvents}</div><div className="text-xs text-muted-foreground">validation rejections (24h)</div></CardContent></Card>
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={runReport}><PlayCircle className="mr-1 h-3.5 w-3.5" />{busy ? "Validating…" : "Run quality report now"}</Button>
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> Quarantine — records blocked from the trusted stream</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {data.quarantine.length === 0 && <p className="text-xs text-muted-foreground">Nothing quarantined recently — either every record passed validation, or no collection has run yet (both are honest states).</p>}
          {data.quarantine.slice(0, 12).map((qr: any) => (
            <div key={qr.id} className="rounded-md border px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary" className="bg-rose-500/15 text-rose-600 dark:text-rose-400">{qr.reason.replace(/_/g, " ")}</Badge>
                <span className="font-medium">{qr.symbol ?? "—"}</span>
                <span className="text-xs text-muted-foreground">{qr.sourceId} · {qr.dataType}</span>
                <span className="ml-auto text-xs text-muted-foreground">{fmt.ago(qr.at)}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{qr.detail}</p>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Quality reports</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {data.reports.length === 0 && <p className="text-xs text-muted-foreground">No reports yet — they are generated after each EOD sync, or run one manually above.</p>}
          {data.reports.slice(0, 8).map((r: any) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <span className="num font-medium">{r.successRate}%</span>
              <span className="text-xs text-muted-foreground">{r.checked} checked · {r.passed} passed · {r.quarantined} quarantined · {r.conflicts} conflicts · {r.staleRecords} stale</span>
              <span className="ml-auto text-xs text-muted-foreground">{fmt.time(r.runTs)} · {r.notes}</span>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Per-source validation status</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {Object.entries(data.bySource as Record<string, any>).map(([id, s]) => (
            <div key={id} className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <span className="font-medium">{id}</span>
              <span className="text-xs text-muted-foreground">{s.total} stored · {s.valid} valid · {s.stale} stale · {s.conflicted} conflicted</span>
              {s.quarantined > 0 && <Badge variant="secondary" className="bg-rose-500/15 text-rose-600">{s.quarantined} quarantined</Badge>}
            </div>
          ))}
          {Object.keys(data.bySource).length === 0 && <p className="text-xs text-muted-foreground">No stored quotes yet.</p>}
        </CardContent>
      </Card>
    </div>
  );
}

// ─────────────────────────── F. Historical Data Centre ───────────────────────────

export function MdHistoryCentre() {
  const { data, loading, reload } = useApi<any>("/api/market-data/history");
  const { toast } = useToast();
  const [busy, setBusy] = React.useState(false);
  const sync = async () => {
    setBusy(true);
    try {
      const r = await api<any>("/api/market-data/history", { method: "POST", body: JSON.stringify({ action: "sync_eod" }) });
      toast({ title: `EOD sync ${r.status}`, description: "TejHQ OHLCV rows are appended source-labelled; see the workflow queue for the audit trail." });
      await reload();
    } catch (e: any) { toast({ title: "Sync failed", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Historical Data Centre" /><Loading rows={6} /></div>;
  return (
    <div className="space-y-5">
      <SectionTitle title="Historical Data Centre" subtitle="Dataset coverage with per-row source labels. TejHQ is the free research-permitted EOD source; MOCK is the labelled synthetic simulator dataset." />
      <div className="grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{(data.inventory.TEJHQ?.bars ?? 0).toLocaleString("en-IN")}</div><div className="text-xs text-muted-foreground">TejHQ research bars stored</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{(data.inventory.MOCK?.bars ?? 0).toLocaleString("en-IN")}</div><div className="text-xs text-muted-foreground">labelled MOCK bars (simulator)</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.pipeline.trading_date ?? "—"}</div><div className="text-xs text-muted-foreground">TejHQ pipeline trading date</div></CardContent></Card>
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        <Button size="sm" disabled={busy} onClick={sync}><History className={`mr-1 h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />{busy ? "Syncing…" : "Sync EOD now (TejHQ)"}</Button>
        <span className="text-xs text-muted-foreground">Automatic daily sync runs after ~18:45 IST (post publication). Syncs are append-only — labelled MOCK history is never overwritten.</span>
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Instrument coverage</CardTitle></CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-xs text-muted-foreground">
              <th className="px-3 py-2">Symbol</th><th className="px-3 py-2">Exchange</th>
              <th className="px-3 py-2 text-right">Bars</th><th className="px-3 py-2">First</th><th className="px-3 py-2">Last</th>
              <th className="px-3 py-2">Sources</th><th className="px-3 py-2">Export</th>
            </tr></thead>
            <tbody>
              {data.coverage.slice(0, 50).map((c: any) => (
                <tr key={c.symbol} className="border-b last:border-0">
                  <td className="px-3 py-2"><div className="font-medium">{c.symbol}</div><div className="text-[11px] text-muted-foreground">{c.name}</div></td>
                  <td className="px-3 py-2 text-xs">{c.exchange}</td>
                  <td className="px-3 py-2 text-right num">{c.bars.toLocaleString("en-IN")}</td>
                  <td className="px-3 py-2 text-xs">{c.firstDate}</td>
                  <td className="px-3 py-2 text-xs">{c.lastDate}</td>
                  <td className="px-3 py-2 text-xs">{Object.entries(c.bySource).map(([s, n]) => `${s}:${n}`).join(" · ")}</td>
                  <td className="px-3 py-2">
                    <a href={`/api/market-data/history?export=csv&symbol=${c.symbol}`} className="inline-flex items-center gap-1 text-xs underline hover:text-foreground"><Download className="h-3 w-3" /> CSV</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Recent EOD ingest batches</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {data.recentIngests.length === 0 && <p className="text-xs text-muted-foreground">No EOD batches yet — run a sync above or wait for the daily cycle.</p>}
          {data.recentIngests.slice(0, 8).map((i: any) => (
            <div key={i.id} className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <Badge variant="secondary" className={i.status === "COMPLETE" ? "bg-emerald-500/15 text-emerald-600" : i.status === "PARTIAL" ? "bg-amber-500/15 text-amber-600" : "bg-rose-500/15 text-rose-600"}>{i.status}</Badge>
              <span className="text-xs text-muted-foreground">{i.sourceId} · {i.recordsStored} stored · {i.quarantined} quarantined</span>
              <span className="ml-auto text-xs text-muted-foreground">{fmt.ago(i.at)}</span>
            </div>
          ))}
        </CardContent>
      </Card>
      <NoticeBox>Exports carry a provenance header and are for internal research use only — the sources do not licence redistribution of exchange-derived data.</NoticeBox>
    </div>
  );
}

// ─────────────────────────── G. API & Connection Monitor ───────────────────────────

export function MdConnections() {
  const { data, loading } = useApi<any>("/api/market-data/connections");
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="API & Connection Monitor" /><Loading rows={6} /></div>;
  return (
    <div className="space-y-5">
      <SectionTitle title="API &amp; Connection Monitor" subtitle="Request counts, error rates, rate-limit warnings and response times from real outbound telemetry (last 24 hours)." />
      <div className="grid gap-3 md:grid-cols-2">
        {data.providers.map((p: any) => (
          <Card key={p.id}>
            <CardContent className="pt-4 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">{p.name}</span>
                <Badge variant="secondary" className={INTEGRATION_TONE[p.integrationStatus] ?? ""}>{p.integrationStatus.replace(/_/g, " ")}</Badge>
                {p.transport.map((t: string) => <Badge key={t} variant="outline">{t}</Badge>)}
                {p.wsConnected === null && p.transport.includes("WEBSOCKET") && <Badge variant="outline" className="text-zinc-400">WS: N/A (disabled)</Badge>}
              </div>
              <p className="text-xs text-muted-foreground">
                min interval {p.minIntervalMs}ms · health {(p.healthScore * 100).toFixed(0)}% · {p.rateLimitNote}
              </p>
              {p.stats ? (
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-muted-foreground sm:grid-cols-3">
                  <span><b className="text-foreground">{p.stats.requests}</b> requests</span>
                  <span><b className="text-emerald-600">{p.stats.ok}</b> ok</span>
                  <span><b className="text-rose-600">{p.stats.errors}</b> errors</span>
                  <span><b className="text-amber-600">{p.stats.rateLimited}</b> rate-limited</span>
                  <span><b className="text-amber-600">{p.stats.timeouts}</b> timeouts</span>
                  <span><b className="text-rose-600">{p.stats.validationRejects}</b> validation rejects</span>
                  <span>avg {p.stats.avgLatencyMs ?? "—"}ms · p95 {p.stats.p95LatencyMs ?? "—"}ms</span>
                  <span>last event {fmt.ago(p.stats.lastEventAt)}</span>
                  {p.stats.reconnections > 0 && <span><b>{p.stats.reconnections}</b> reconnects</span>}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No requests in the last 24h — this provider has not been exercised (idle, disabled or blocked; shown honestly rather than simulated).</p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Radio className="h-4 w-4" /> Recent connection events</CardTitle></CardHeader>
        <CardContent className="space-y-1">
          <div className="max-h-80 overflow-y-auto divide-y rounded-md border">
            {data.recentEvents.length === 0 && <p className="px-3 py-3 text-xs text-muted-foreground">No events yet — run a collection cycle or a provider test.</p>}
            {data.recentEvents.map((e: any) => (
              <div key={e.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-xs">
                <Badge variant="secondary" className={
                  e.kind === "REQUEST_OK" ? "bg-emerald-500/15 text-emerald-600"
                    : e.kind === "RATE_LIMITED" ? "bg-amber-500/15 text-amber-600"
                      : e.kind === "REQUEST_ERROR" || e.kind === "TIMEOUT" ? "bg-rose-500/15 text-rose-600"
                        : e.kind === "VALIDATION_REJECT" ? "bg-fuchsia-500/15 text-fuchsia-600"
                          : "bg-sky-500/15 text-sky-600"
                }>{e.kind.replace(/_/g, " ")}</Badge>
                <span className="font-medium">{e.sourceId}</span>
                {e.status != null && <span className="num">HTTP {e.status}</span>}
                {e.latencyMs != null && <span className="num text-muted-foreground">{e.latencyMs}ms</span>}
                <span className="truncate text-muted-foreground">{e.detail}</span>
                <span className="ml-auto num text-muted-foreground">{fmt.ago(e.at)}</span>
              </div>
            ))}
          </div>
          {data.mcpSessions.length > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              MCP sessions live: {data.mcpSessions.map((s: any) => `${s.serverId} (${s.tools} tools)`).join(" · ")}
            </p>
          )}
        </CardContent>
      </Card>
      <NoticeBox>{data.note}</NoticeBox>
    </div>
  );
}

// ─────────────────────────── H. Agent Activity ───────────────────────────

export function MdAgentActivity() {
  const { data, loading } = useApi<any>("/api/market-data/activity");
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Agent Activity" /><Loading rows={6} /></div>;
  return (
    <div className="space-y-5">
      <SectionTitle title="Agent Activity — who is doing what" subtitle="Real task history from the nine department agents, plus manager ↔ CEO communications. Idle means idle; errors are shown, never hidden." />
      <div className="grid gap-2 md:grid-cols-2">
        {data.agents.map((a: any) => (
          <Card key={a.role}>
            <CardContent className="pt-4 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold">{a.name}</span>
                <span className="text-xs text-muted-foreground">{a.title}</span>
                <Badge variant="secondary" className={`ml-auto ${a.state === "ANALYSING" || a.state === "RESEARCHING_SKILLS" ? "bg-sky-500/15 text-sky-600" : a.state === "ERROR" ? "bg-rose-500/15 text-rose-600" : a.state === "COMPLETED" || a.state === "PREPARING_REPORT" ? "bg-emerald-500/15 text-emerald-600" : "bg-zinc-500/15 text-zinc-400"}`}>{a.state.replace(/_/g, " ")}</Badge>
              </div>
              {a.current ? (
                <p className="text-xs"><Clock3 className="mr-1 inline h-3 w-3" />Working: <span className="text-foreground/80">{a.current.title}</span> (since {fmt.ago(a.current.startedAt)})</p>
              ) : (
                <p className="text-xs text-muted-foreground">No task in progress.</p>
              )}
              <div className="space-y-1">
                {a.tasks.slice(0, 4).map((t: any) => (
                  <div key={t.id} className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge variant="outline" className={t.status === "COMPLETED" ? "text-emerald-600" : t.status === "FAILED" ? "text-rose-600" : "text-amber-600"}>{t.status}</Badge>
                    <span className="truncate">{t.title}</span>
                    <span className="ml-auto text-muted-foreground">{fmt.ago(t.completedAt ?? t.startedAt)}</span>
                  </div>
                ))}
                {a.tasks.length === 0 && <p className="text-xs text-muted-foreground">No recorded tasks yet.</p>}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Messages className="h-4 w-4" /> Manager ↔ CEO communications</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {data.communications.length === 0 && <p className="text-xs text-muted-foreground">No communications yet — the manager reports after each EOD sync and source sweep.</p>}
          {data.communications.slice(0, 12).map((m: any) => (
            <div key={m.id} className="rounded-md border px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline" className={m.direction === "MANAGER_TO_CEO" ? "text-sky-600" : "text-amber-600"}>{m.direction.replace(/_/g, " ")}</Badge>
                <span>{m.fromName} → {m.toName}</span>
                <Badge variant="secondary">{m.priority}</Badge>
                <span className="ml-auto">{fmt.time(m.at)}</span>
              </div>
              <p className="mt-1 whitespace-pre-wrap text-xs">{m.body}</p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function Messages({ className }: { className?: string }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className ?? "h-4 w-4"}><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" /></svg>;
}

export function MdConfigurationRequired({ children }: { children?: React.ReactNode }) {
  return (
    <Card><CardContent className="py-8 text-center space-y-2">
      <CheckCircle2 className="mx-auto h-8 w-8 text-muted-foreground/50" />
      {children}
    </CardContent></Card>
  );
}
