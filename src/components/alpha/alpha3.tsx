/**
 * ALPHA 3.0 VIEWS — Skills Intelligence Centre, Agent Training Centre, GitHub
 * Intelligence, Approval Centre, Budget Management, Department HQ, Decision
 * Ledger. Every widget is wired to the real APIs; nothing decorative.
 */
"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { api, SectionTitle, Loading, NoticeBox, MockBadge } from "./shared";
import {
  Sparkles, GitBranch, GraduationCap, ShieldCheck, Wallet, Building2, BookOpenCheck,
  Lock, PlayCircle, RefreshCw, Send, Ban, Clock3, MoreHorizontal, PauseCircle,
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
  React.useEffect(() => { queueMicrotask(() => { void load(); }); }, deps);
  return { data, error, loading, reload: load };
}

const STATUS_TONE: Record<string, string> = {
  INTEGRATED: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  TESTED_PENDING_APPROVAL: "bg-sky-500/15 text-sky-600 dark:text-sky-400",
  PENDING_EVALUATION: "bg-amber-500/15 text-amber-600 dark:text-amber-500",
  REJECTED: "bg-rose-500/15 text-rose-600 dark:text-rose-400",
  INCOMPATIBLE: "bg-zinc-500/15 text-zinc-500",
  DUPLICATE: "bg-zinc-500/15 text-zinc-500",
  DOC_ONLY: "bg-violet-500/15 text-violet-500",
};
const VERDICT_TONE: Record<string, string> = {
  PROCEED: "bg-emerald-500/15 text-emerald-600", HOLD: "bg-amber-500/15 text-amber-600", REJECT: "bg-rose-500/15 text-rose-600",
};

// ─────────────────────────── Skills Intelligence Centre ───────────────────────────

export function SkillsCentre() {
  const { data, loading, reload } = useApi<any>("/api/skills");
  const { toast } = useToast();
  const [busy, setBusy] = React.useState<string | null>(null);
  const act = async (name: string, body: object, okMsg: (r: any) => string) => {
    setBusy(name);
    try {
      const r = await api<any>("/api/skills", { method: "POST", body: JSON.stringify(body) });
      toast({ title: okMsg(r), description: "" });
      await reload();
    } catch (e: any) { toast({ title: `${name} failed`, description: e.message, variant: "destructive" as any }); }
    setBusy(null);
  };
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Skills Intelligence Centre" /><Loading rows={6} /></div>;
  const pendingEval = data.skills.filter((s: any) => s.status === "PENDING_EVALUATION");
  return (
    <div className="space-y-5">
      <SectionTitle title="Skills Intelligence Centre" subtitle="The 19th department: discovery, evaluation, allocation and upgrades — nothing deploys without Owner approval." />
      <div className="grid gap-3 sm:grid-cols-4">
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.repos.length}</div><div className="text-xs text-muted-foreground">repos under watch</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.skills.length}</div><div className="text-xs text-muted-foreground">skills in registry</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.gaps.filter((g: any) => g.status === "OPEN").length}</div><div className="text-xs text-muted-foreground">open skill gaps</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.pendingApprovals}</div><div className="text-xs text-muted-foreground">approvals pending</div></CardContent></Card>
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Sparkles className="h-4 w-4" /> Workforce audit — Skills Development &amp; Enablement Manager (Dr. Nandini)</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy === "audit"} onClick={() => act("audit", { action: "run_workforce_audit", kind: "ON_DEMAND" }, () => "Workforce audit complete — see the runs below")}>
              <RefreshCw className="mr-1 h-3.5 w-3.5" />{busy === "audit" ? "Auditing workforce…" : "Run workforce audit"}
            </Button>
            <Button size="sm" variant="outline" disabled={busy === "weekly"} onClick={() => act("weekly", { action: "run_workforce_audit", kind: "WEEKLY_DISCOVERY" }, () => "GitHub discovery cycle dispatched")}>
              <GitBranch className="mr-1 h-3.5 w-3.5" />{busy === "weekly" ? "Discovering…" : "Weekly GitHub discovery"}
            </Button>
          </div>
          {data.workforce?.error ? (
            <p className="text-xs text-amber-600">Workforce audit unavailable: {data.workforce.error}</p>
          ) : data.workforce ? (
            <>
              <div className="grid gap-2 rounded-md border bg-muted/30 p-3 text-xs">
                <div>Latest audit: <span className="font-medium">{data.workforce.latestRuns?.[0]?.kind ?? "none yet"}</span> · {data.workforce.latestRuns?.[0]?.status ?? "—"} · employees {data.workforce.latestRuns?.[0]?.employees ?? "—"} · critical gaps {data.workforce.latestRuns?.[0]?.criticalGaps ?? 0}</div>
                <div>Open skill gaps: <span className="font-medium">{data.workforce.gaps?.open ?? 0}</span> · proposals pending owner approval: <span className="font-medium">{data.workforce.proposals?.pendingApproval ?? 0}</span> · deployed {data.workforce.proposals?.deployed ?? 0} · rolled back {data.workforce.proposals?.rolledBack ?? 0}</div>
                <div className="text-muted-foreground">
                  Next scheduled — daily health {new Date(data.workforce.nextAudit?.DAILY_HEALTH).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} · weekly discovery {new Date(data.workforce.nextAudit?.WEEKLY_DISCOVERY).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })} · monthly audit {new Date(data.workforce.nextAudit?.MONTHLY_AUDIT).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })} · quarterly review {new Date(data.workforce.nextAudit?.QUARTERLY_REVIEW).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}
                </div>
                <div className="text-muted-foreground">Permission boundary: {data.workforce.permissionBoundary?.trading} · {data.workforce.permissionBoundary?.secrets} · risk limits {data.workforce.permissionBoundary?.riskLimits}</div>
              </div>
              {data.workforce.gaps?.items?.length > 0 && (
                <div className="divide-y rounded-md border">
                  {data.workforce.gaps.items.slice(0, 6).map((g: any) => (
                    <div key={g.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                      <Badge variant="outline" className={g.severity === "HIGH" ? "text-rose-600" : ""}>{g.severity}</Badge>
                      <span className="font-medium">{g.role ?? g.dept}</span>
                      <span>lacks</span>
                      <span>{g.capability}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : null}
          <p className="text-xs text-muted-foreground">The manager audits all 57 employees against role requirements (evidence-based: implementation + verified tests only), runs weekly GitHub discovery, and prepares owner-approved upgrade proposals. It can never trade, touch secrets or change risk limits — enforced in code.</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Sparkles className="h-4 w-4" /> SkillsDirectory — shared free-plan quota &amp; discovery</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy === "sd"} onClick={() => act("sd", { action: "sd_discover", mode: "SD_MANUAL" }, (r) => `SkillsDirectory: ${r.status}, stored ${r.candidatesStored}, gate-rejected ${r.candidatesRejected}, quota ${r.quota?.used}/${r.quota?.ceiling}`)}>
              <Sparkles className="mr-1 h-3.5 w-3.5" />{busy === "sd" ? "Researching…" : "SkillsDirectory discovery"}
            </Button>
            <Button size="sm" variant="outline" disabled={busy === "sdrep"} onClick={() => act("sdrep", { action: "sd_reports" }, (r) => `Regenerated ${r.files?.length ?? 0} skill reports into docs/`)}>
              <RefreshCw className="mr-1 h-3.5 w-3.5" />{busy === "sdrep" ? "Generating…" : "Regenerate skill reports"}
            </Button>
          </div>
          {data.skillsDirectory?.error ? (
            <p className="text-xs text-amber-600">SkillsDirectory status unavailable: {data.skillsDirectory.error}</p>
          ) : data.skillsDirectory ? (
            <div className="grid gap-2 rounded-md border bg-muted/30 p-3 text-xs sm:grid-cols-2">
              <div>API tier: <span className="font-medium">{data.skillsDirectory.quota?.documentedLimit ?? 100}/day documented (free · $0)</span> · internal ceiling <span className="font-medium">{data.skillsDirectory.quota?.ceiling ?? 80}/day</span> · reserved unused <span className="font-medium">{data.skillsDirectory.quota?.reservedUnused ?? 20}</span></div>
              <div>Today ({data.skillsDirectory.quota?.date}): consumed <span className="font-medium">{data.skillsDirectory.quota?.used ?? 0}</span> · remaining <span className="font-medium">{data.skillsDirectory.quota?.remainingToCeiling ?? 80}</span> · cache hits <span className="font-medium">{data.skillsDirectory.quota?.cacheHits ?? 0}</span> · 429s <span className="font-medium">{data.skillsDirectory.quota?.rate429s ?? 0}</span></div>
              <div>Mode: <span className="font-medium">{data.skillsDirectory.client?.mode ?? "—"}</span>{data.skillsDirectory.client?.keyMasked ? <> · key <span className="font-mono">{data.skillsDirectory.client.keyMasked}</span></> : <> · no API key → public registry fallback</>}</div>
              <div>Paused: <span className="font-medium">{data.skillsDirectory.quota?.pausedUntil ? `YES until ${new Date(data.skillsDirectory.quota.pausedUntil).toLocaleTimeString("en-IN")}` : "no"}</span> · resets {data.skillsDirectory.quota?.resetAt ? new Date(data.skillsDirectory.quota.resetAt).toLocaleTimeString("en-IN", { timeZone: "UTC" }) : "—"} UTC</div>
              <div>Last discovery: <span className="font-medium">{data.skillsDirectory.lastDiscovery ? `${new Date(data.skillsDirectory.lastDiscovery.startedAt).toLocaleDateString("en-IN")} — ${data.skillsDirectory.lastDiscovery.skillsFound} candidate(s)` : "never"}</span> · pending approvals <span className="font-medium">{data.skillsDirectory.pendingApprovals ?? 0}</span></div>
              <div>Security review: {Object.entries(data.skillsDirectory.candidates?.byGate ?? {}).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join(" · ") || "no candidates yet"} · paid endpoints structurally blocked</div>
              {data.skillsDirectory.candidates?.recent?.length > 0 && (
                <div className="sm:col-span-2 divide-y rounded border">
                  {data.skillsDirectory.candidates.recent.slice(0, 5).map((c: any) => (
                    <div key={c.slug} className="flex flex-wrap items-center gap-2 px-2 py-1.5">
                      <span className="font-medium">{c.name}</span>
                      <Badge variant="outline" className={c.gate === "REJECT" || c.gate === "REJECT_DEFAULT" ? "text-rose-600" : c.gate === "ELIGIBLE_FOR_REVIEW" ? "text-emerald-600" : ""}>{(c.gate ?? "UNGRADED").replace(/_/g, " ")}</Badge>
                      <Badge variant="secondary">{c.status.replace(/_/g, " ")}</Badge>
                      <span className="text-muted-foreground">{c.licence ?? "licence unverified"}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">One shared 80-request/day budget across the whole company (midnight-UTC reset, 20 reserved). Every search, detail lookup, retry and stats call by any employee counts. Duplicates are answered from cache at zero cost. Pro-only endpoints (semantic search, /api/v1/scan) can never be called. Nothing discovered here is installed without security review and owner approval.</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Sparkles className="h-4 w-4" /> Registry</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy === "discover"} onClick={() => act("discover", { action: "discover", mode: "MANUAL" }, (r) => `Discovery: ${r.reposInspected} inspected, ${r.newRepos} new repos, ${r.skillsFound} capabilities`)}>
              <GitBranch className="mr-1 h-3.5 w-3.5" />{busy === "discover" ? "Discovering…" : "Run discovery cycle"}
            </Button>
            <Button size="sm" variant="outline" disabled={busy === "gaps"} onClick={() => act("gaps", { action: "gap_analysis" }, (r) => `Gap analysis: ${r.openGaps} open gap(s)`)}>
              <RefreshCw className="mr-1 h-3.5 w-3.5" />{busy === "gaps" ? "Analysing…" : "Run gap analysis"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Discovery inspects the 15 initial repositories plus ≥10 new ones per cycle (rate-limit aware), classifies capabilities honestly and NEVER marks anything integrated without a tested deployment.</p>
          <div className="divide-y rounded-md border">
            {data.skills.slice(0, 14).map((s: any) => (
              <div key={s.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <span className="font-medium">{s.name}</span>
                <Badge variant="secondary" className={STATUS_TONE[s.status] ?? ""}>{s.status.replace(/_/g, " ")}</Badge>
                <Badge variant="outline">{s.category.replace(/_/g, " ")}</Badge>
                {s.qualityScore != null && <span className="text-xs text-muted-foreground">quality {s.qualityScore}/100{typeof s.securityScore === "number" ? ` · security ${s.securityScore}/15` : ""}</span>}
                <span className="ml-auto flex items-center gap-1.5">
                  {s.status === "PENDING_EVALUATION" && (
                    <Button size="sm" variant="outline" disabled={busy === `eval-${s.id}`} onClick={() => act(`eval-${s.id}`, { action: "evaluate", skillId: s.id }, (r) => `Evaluation: ${r.total}/100 — ${r.verdict}`)}>Evaluate</Button>
                  )}
                  {(s.status === "TESTED_PENDING_APPROVAL" || s.qualityScore != null) && (
                    <Button size="sm" variant="outline" disabled={busy === `prop-${s.id}`} onClick={() => act(`prop-${s.id}`, { action: "create_proposal", skillId: s.id }, () => "CEO brief prepared — see the proposals list")}>CEO brief</Button>
                  )}
                </span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Latest evaluations (25/20/15/15/15/10 framework)</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {data.evaluations.length === 0 && <p className="text-xs text-muted-foreground">No evaluations yet — run one from the registry above.</p>}
          {data.evaluations.slice(0, 6).map((e: any) => (
            <div key={e.id} className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <span className="font-medium">{e.skillName}</span>
              <Badge variant="secondary" className={VERDICT_TONE[e.verdict] ?? ""}>{e.verdict}</Badge>
              <span className="text-xs text-muted-foreground">R{e.relevance} C{e.codeQuality} D{e.docs} T{e.testing} S{e.security} M{e.maintenance} = <b>{e.total}/100</b></span>
              <span className="ml-auto text-xs text-muted-foreground">{new Date(e.createdAt).toLocaleString("en-IN")}</span>
            </div>
          ))}
        </CardContent>
      </Card>
      <NoticeBox>Only skills scoring ≥ 75/100 normally proceed to controlled testing — and a high score never authorises deployment by itself. External code is never auto-executed.</NoticeBox>
    </div>
  );
}

// ─────────────────────────── Agent Training Centre ───────────────────────────

export function TrainingCentre() {
  const { data, loading, reload } = useApi<any>("/api/skills");
  const { toast } = useToast();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [prepSkill, setPrepSkill] = React.useState("");
  const [prepRole, setPrepRole] = React.useState("TECHNICAL_ANALYST");
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Agent Training Centre" /><Loading rows={5} /></div>;
  const trainable = data.skills.filter((s: any) => ["PENDING_EVALUATION", "TESTED_PENDING_APPROVAL"].includes(s.status));
  const act = async (name: string, body: object, okMsg: (r: any) => string) => {
    setBusy(name);
    try {
      const r = await api<any>("/api/skills", { method: "POST", body: JSON.stringify(body) });
      toast({ title: okMsg(r), description: "" });
      await reload();
    } catch (e: any) { toast({ title: `${name} failed`, description: e.message, variant: "destructive" as any }); }
    setBusy(null);
  };
  return (
    <div className="space-y-5">
      <SectionTitle title="Agent Training Centre" subtitle="The Agent Skill Trainer prepares isolated training programmes; benchmarks compare old vs new performance. The trainer can NEVER activate a production upgrade." />
      <div className="grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.trainings.length}</div><div className="text-xs text-muted-foreground">training programmes</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.trainings.filter((t: any) => t.status === "PASSED").length}</div><div className="text-xs text-muted-foreground">passed benchmarks</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.gaps.filter((g: any) => g.status === "OPEN").length}</div><div className="text-xs text-muted-foreground">open skill gaps</div></CardContent></Card>
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><GraduationCap className="h-4 w-4" /> Prepare a training programme</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2 text-sm">
          <select value={prepSkill} onChange={(e) => setPrepSkill(e.target.value)} className="h-9 max-w-72 rounded-md border bg-background px-3 text-sm">
            <option value="">— select capability —</option>
            {trainable.map((s: any) => <option key={s.id} value={s.id}>{s.name} ({s.status === "TESTED_PENDING_APPROVAL" ? "evaluated" : "pending evaluation"})</option>)}
          </select>
          <select value={prepRole} onChange={(e) => setPrepRole(e.target.value)} className="h-9 rounded-md border bg-background px-3 text-sm">
            {["TECHNICAL_ANALYST", "QUANT_ANALYST", "FNO_SPECIALIST", "KRONOS_SPECIALIST", "DATA_VALIDATION_AGENT", "BACKTEST_ENGINEER", "PRICE_ACTION_ANALYST"].map((r) => <option key={r} value={r}>{r.replace(/_/g, " ")}</option>)}
          </select>
          <Button size="sm" disabled={!prepSkill || busy === "prep"} onClick={() => act("prep", { action: "prepare_training", skillId: prepSkill, agentRole: prepRole }, (r) => `Programme ${r.programId.slice(-6)} prepared — ${r.testCases.length} test cases`)}>
            <PlayCircle className="mr-1 h-3.5 w-3.5" /> Prepare training
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Programmes & benchmarks</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {data.trainings.length === 0 && <p className="text-xs text-muted-foreground">No programmes yet. Prepare one above — test cases are derived deterministically per capability category.</p>}
          {data.trainings.slice(0, 10).map((t: any) => (
            <div key={t.id} className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <span className="font-medium">{t.skillName}</span>
              <span className="text-xs text-muted-foreground">→ {t.agentRole.replace(/_/g, " ")}</span>
              <Badge variant="secondary" className={t.status === "PASSED" ? "bg-emerald-500/15 text-emerald-600" : t.status === "FAILED" ? "bg-rose-500/15 text-rose-600" : "bg-amber-500/15 text-amber-600"}>{t.status}</Badge>
              {t.newBenchmark != null && (
                <span className="text-xs text-muted-foreground">benchmark {t.oldBenchmark != null ? `${t.oldBenchmark} → ` : ""}<b>{t.newBenchmark}</b>/100</span>
              )}
              {(t.status === "PENDING" || t.status === "PREPARING") && (
                <Button size="sm" variant="outline" className="ml-auto" disabled={busy === t.id} onClick={() => act(t.id, { action: "run_training", programId: t.id }, (r) => `Training ${r.status}: benchmark ${r.benchmark}/100`)}>
                  <PlayCircle className="mr-1 h-3.5 w-3.5" /> Run in sandbox
                </Button>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Open skill gaps</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {data.gaps.filter((g: any) => g.status === "OPEN").slice(0, 10).map((g: any) => (
            <div key={g.id} className="rounded-md border px-3 py-2 text-sm">
              <div className="flex items-center gap-2"><Badge variant="outline">{g.deptKey.replace(/_/g, " ")}</Badge><span className="font-medium">{g.capability.replace(/_/g, " ")}</span><Badge variant="secondary" className="ml-auto">{g.severity}</Badge></div>
              <p className="mt-1 text-xs text-muted-foreground">{g.evidence}</p>
            </div>
          ))}
          {data.gaps.filter((g: any) => g.status === "OPEN").length === 0 && <p className="text-xs text-muted-foreground">No open gaps — run a gap analysis from the Skills Intelligence Centre.</p>}
        </CardContent>
      </Card>
      <NoticeBox>Training runs in an isolated sandbox with deterministic test batteries. Deployment happens only after the CEO brief and the Owner&apos;s approval, and every upgrade keeps a rollback version.</NoticeBox>
    </div>
  );
}

// ─────────────────────────── GitHub Repository Intelligence ───────────────────────────

export function GithubIntel() {
  const { data, loading } = useApi<any>("/api/skills");
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="GitHub Repository Intelligence" /><Loading rows={5} /></div>;
  const clsTone: Record<string, string> = { SKILL_LIBRARY: "bg-fuchsia-500/15 text-fuchsia-600", PACKAGE: "bg-sky-500/15 text-sky-600", SOURCE_CODE: "bg-zinc-500/15 text-zinc-500", DOCS: "bg-violet-500/15 text-violet-500", EXAMPLE: "bg-amber-500/15 text-amber-600", RESEARCH: "bg-emerald-500/15 text-emerald-600", REJECTED: "bg-rose-500/15 text-rose-600", CANDIDATE: "bg-slate-500/15 text-slate-500" };
  return (
    <div className="space-y-5">
      <SectionTitle title="GitHub Repository Intelligence" subtitle="The 15 initial research repositories + discovery cycles. Candidates are research targets — NOT pre-approved production dependencies." />
      <div className="grid gap-3 sm:grid-cols-4">
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.repos.filter((r: any) => r.initial).length}/15</div><div className="text-xs text-muted-foreground">initial repos inspected</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.repos.filter((r: any) => !r.initial).length}</div><div className="text-xs text-muted-foreground">additional discovered</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.discoveryRuns.length}</div><div className="text-xs text-muted-foreground">discovery runs</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.discoveryRuns[0]?.newRepos ?? 0}</div><div className="text-xs text-muted-foreground">new repos last cycle</div></CardContent></Card>
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Discovery runs</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {data.discoveryRuns.length === 0 && <p className="text-xs text-muted-foreground">No discovery run yet — start one from the Skills Intelligence Centre.</p>}
          {data.discoveryRuns.map((r: any) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <Badge variant="secondary">{r.mode}</Badge>
              <Badge variant="outline" className={r.status === "COMPLETED" ? "text-emerald-600" : r.status === "FAILED" ? "text-rose-600" : ""}>{r.status}</Badge>
              <span className="text-xs text-muted-foreground">{r.reposInspected} inspected · {r.newRepos} new · {r.skillsFound} capabilities found{r.githubApiRemaining != null ? ` · GitHub quota left ${r.githubApiRemaining}` : ""}</span>
              <span className="ml-auto text-xs text-muted-foreground">{new Date(r.startedAt).toLocaleString("en-IN")}</span>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Repositories ({data.repos.length})</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {data.repos.slice(0, 24).map((r: any) => (
            <div key={r.id} className="rounded-md border px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <a href={r.url} target="_blank" rel="noreferrer" className="font-medium underline-offset-2 hover:underline">{r.fullName}</a>
                <Badge variant="secondary" className={clsTone[r.classification] ?? ""}>{r.classification.replace(/_/g, " ")}</Badge>
                {r.initial && <Badge variant="outline">initial target</Badge>}
                <span className="ml-auto text-xs text-muted-foreground">★ {r.stars} · {r.language ?? "?"} · {r.licence ?? "no licence"}</span>
              </div>
              <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{r.description}{r.notes ? ` — ${r.notes}` : ""}</p>
            </div>
          ))}
        </CardContent>
      </Card>
      <NoticeBox>Repositories are classified as installable skill / source code / package / docs / example / research — never lumped together as &quot;skills&quot;. Integration is claimed only after a tested deployment.</NoticeBox>
    </div>
  );
}

// ─────────────────────────── Approval Centre ───────────────────────────

export function ApprovalCentre() {
  const { data, loading, reload } = useApi<any>("/api/approvals");
  const { toast } = useToast();
  const [busy, setBusy] = React.useState<string | null>(null);
  const decide = async (approvalId: string, decision: string) => {
    setBusy(approvalId + decision);
    try {
      await api("/api/approvals", { method: "POST", body: JSON.stringify({ action: "decide", approvalId, decision }) });
      toast({ title: `Recorded: ${decision}`, description: `${approvalId} — fully audited.` });
      await reload();
    } catch (e: any) { toast({ title: "Decision rejected", description: e.message, variant: "destructive" as any }); }
    setBusy(null);
  };
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Approval Centre" /><Loading rows={4} /></div>;
  return (
    <div className="space-y-5">
      <SectionTitle title="Approval Centre" subtitle="The CEO advises; only the Owner authorises. Approvals expire; each can be decided exactly once; every decision is audited." />
      {data.pending.length === 0 && <Card><CardContent className="pt-4 text-sm text-muted-foreground">No pending approvals. Skill-upgrade proposals submitted for approval appear here (and in Telegram, when connected).</CardContent></Card>}
      {data.pending.map((a: any) => (
        <Card key={a.approvalId}>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex flex-wrap items-center gap-2"><Lock className="h-4 w-4" />{a.approvalId} · {a.title}<Badge variant="outline" className="ml-auto">{a.kind.replace(/_/g, " ")}</Badge></CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <pre className="whitespace-pre-wrap rounded-md bg-muted/40 p-3 text-xs leading-relaxed">{a.summary}</pre>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={busy != null} onClick={() => decide(a.approvalId, "APPROVED")}><ShieldCheck className="mr-1 h-3.5 w-3.5" /> Approve</Button>
              <Button size="sm" variant="destructive" disabled={busy != null} onClick={() => decide(a.approvalId, "REJECTED")}><Ban className="mr-1 h-3.5 w-3.5" /> Reject</Button>
              <Button size="sm" variant="outline" disabled={busy != null} onClick={() => decide(a.approvalId, "INFO_REQUESTED")}><MoreHorizontal className="mr-1 h-3.5 w-3.5" /> More info</Button>
              <Button size="sm" variant="outline" disabled={busy != null} onClick={() => decide(a.approvalId, "DEFERRED")}><Clock3 className="mr-1 h-3.5 w-3.5" /> Defer</Button>
              <span className="ml-auto text-xs text-muted-foreground">expires in {Math.ceil(a.secondsLeft / 60)} min</span>
            </div>
          </CardContent>
        </Card>
      ))}
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Recent decisions</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {data.recent.filter((a: any) => a.status !== "PENDING").slice(0, 8).map((a: any) => (
            <div key={a.approvalId} className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <span className="font-medium">{a.approvalId}</span>
              <span className="text-xs text-muted-foreground">{a.title}</span>
              <Badge variant="secondary" className={a.status === "APPROVED" ? "bg-emerald-500/15 text-emerald-600" : a.status === "REJECTED" ? "bg-rose-500/15 text-rose-600" : ""} >{a.status.replace(/_/g, " ")}</Badge>
              <span className="ml-auto text-xs text-muted-foreground">{a.decidedBy ?? ""} {a.decidedAt ? new Date(a.decidedAt).toLocaleString("en-IN") : ""}</span>
            </div>
          ))}
          {data.recent.filter((a: any) => a.status !== "PENDING").length === 0 && <p className="text-xs text-muted-foreground">No decisions recorded yet.</p>}
        </CardContent>
      </Card>
    </div>
  );
}

// ─────────────────────────── Budget Management ───────────────────────────

export function BudgetManagement() {
  const { data, loading, reload } = useApi<any>("/api/budget");
  const { toast } = useToast();
  const [form, setForm] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Daily Budget Management" /><Loading rows={4} /></div>;
  const cfg = data.config;
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
  const save = async () => {
    setBusy(true);
    try {
      const patch: Record<string, number> = {};
      for (const [k, v] of Object.entries(form)) if (v !== "") patch[k] = Number(v);
      await api("/api/budget", { method: "PUT", body: JSON.stringify(patch) });
      toast({ title: "Budget updated", description: "All paper-trade gates now enforce the new limits." });
      setForm({});
      await reload();
    } catch (e: any) { toast({ title: "Update failed", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };
  const reconcile = async () => {
    setBusy(true);
    try {
      await api("/api/budget", { method: "POST", body: JSON.stringify({ action: "reconcile" }) });
      toast({ title: "Reconciled", description: "End-of-day budget reconciliation recorded." });
      await reload();
    } catch (e: any) { toast({ title: "Reconcile failed", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };
  const num = (n: number) => `₹${Number(n).toLocaleString("en-IN")}`;
  return (
    <div className="space-y-5">
      <SectionTitle title="Daily Budget Management" subtitle="Owner-controlled research budget. The CEO advises; the budget manager enforces; nobody raises limits but you." />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{num(data.remainingToday)}</div><div className="text-xs text-muted-foreground">deployable remaining today</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{num(data.realisedPnlToday)}</div><div className="text-xs text-muted-foreground">realised PnL today <MockBadge /></div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{data.openPositions}/{cfg.maxConcurrentPositions}</div><div className="text-xs text-muted-foreground">open positions</div></CardContent></Card>
        <Card><CardContent className="pt-4"><div className="text-2xl font-bold">{num(data.dailyLossRemaining)}</div><div className="text-xs text-muted-foreground">daily loss head-room</div></CardContent></Card>
      </div>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Wallet className="h-4 w-4" /> Configuration (test values)</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-3 text-sm">
            {[
              ["totalCapital", "Total capital (₹)"], ["dailyDeployable", "Daily deployable (₹)"], ["maxUtilisationPct", "Max utilisation (%)"],
              ["maxDailyLoss", "Max daily loss (₹)"], ["maxRiskPerPosition", "Max risk/position (₹)"], ["maxConcurrentPositions", "Max concurrent positions"],
              ["maxConcentrationPct", "Max concentration (%)"], ["costBpsPerSide", "Cost per side (bps)"], ["slippageBpsPerSide", "Slippage per side (bps)"],
            ].map(([k, label]) => (
              <label key={k} className="space-y-1">
                <span className="text-xs text-muted-foreground">{label}</span>
                <div className="flex items-center gap-1.5">
                  <input className="h-9 w-full rounded-md border bg-background px-3 text-sm" placeholder={String(cfg[k] ?? "")} value={form[k] ?? ""} onChange={set(k)} />
                </div>
              </label>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={busy || Object.keys(form).length === 0} onClick={save}>Save budget</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={reconcile}><RefreshCw className="mr-1 h-3.5 w-3.5" /> Run EOD reconciliation</Button>
            <span className="text-xs text-muted-foreground">Last updated by {cfg.updatedBy} · {new Date(cfg.updatedAt).toLocaleString("en-IN")}</span>
          </div>
          <p className="text-xs text-muted-foreground">Current: capital {num(cfg.totalCapital)} · daily {num(cfg.dailyDeployable)} (cap {cfg.maxUtilisationPct}%) · max loss {num(cfg.maxDailyLoss)} · risk/position {num(cfg.maxRiskPerPosition)} · costs {cfg.costBpsPerSide}bps + slippage {cfg.slippageBpsPerSide}bps · timeframe {cfg.intradayTimeframe}.</p>
        </CardContent>
      </Card>
      {data.blockedToday?.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Gate rejections today ({data.rejections})</CardTitle></CardHeader>
          <CardContent className="space-y-1.5">
            {data.blockedToday.slice(-8).map((b: any, i: number) => (
              <div key={i} className="rounded-md border px-3 py-2 text-sm"><b>{b.symbol}</b> × {b.qty} @ ₹{b.price} — <span className="text-rose-600">{b.reason}</span></div>
            ))}
          </CardContent>
        </Card>
      )}
      <NoticeBox>A daily budget is permission to RESEARCH ON PAPER — never a spend or transfer authorisation. All fills are SIMULATED. <MockBadge /></NoticeBox>
    </div>
  );
}

// ─────────────────────────── Department HQ ───────────────────────────

export function DepartmentHQ() {
  const { data, loading } = useApi<any>("/api/departments");
  const [open, setOpen] = React.useState<string | null>(null);
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Department Headquarters" /><Loading rows={6} /></div>;
  return (
    <div className="space-y-5">
      <SectionTitle title="Department Headquarters" subtitle={`${data.totals.departments} departments · ${data.totals.employees} employees. Managers report to the CEO; every task and message is real backend activity.`} />
      <div className="grid gap-3 lg:grid-cols-2">
        {data.departments.map((d: any) => (
          <Card key={d.key}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-muted-foreground">#{d.seq}</span> {d.label}
                <Button size="sm" variant="ghost" className="ml-auto h-6 px-2 text-xs" onClick={() => setOpen(open === d.key ? null : d.key)}>{open === d.key ? "Collapse" : `Inspect (${d.employees.length})`}</Button>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <p className="text-xs text-muted-foreground">{d.blurb}</p>
              <div className="text-xs"><b>Manager:</b> {d.manager?.name} — {d.manager?.title}</div>
              {open === d.key && (
                <div className="space-y-1.5 rounded-md border p-2">
                  {d.employees.map((e: any) => (
                    <div key={e.role} className="flex flex-wrap items-center gap-2 border-b last:border-0 py-1">
                      <span className="font-medium">{e.name}</span>
                      <span className="text-xs text-muted-foreground">{e.title}</span>
                      {e.onFloor ? <Badge variant="outline">on floor</Badge> : <Badge variant="outline" className="text-muted-foreground">annex</Badge>}
                      {e.runningTask && <Badge className="bg-amber-500/15 text-amber-600">{e.runningTask.kind}</Badge>}
                      {e.skills.length > 0 && <span className="ml-auto text-[11px] text-muted-foreground">{e.skills.map((s: any) => `${s.name.split(" — ")[0]} ${s.version}`).join(" · ")}</span>}
                    </div>
                  ))}
                  {d.messagesToCeo.length > 0 && (
                    <div className="pt-1">
                      <div className="text-xs font-semibold">Manager → CEO messages</div>
                      {d.messagesToCeo.slice(0, 3).map((m: any) => (
                        <div key={m.id} className="mt-1 rounded bg-muted/40 p-2 text-xs"><b>{m.priority}</b> · {new Date(m.createdAt).toLocaleString("en-IN")}<div>{m.body.slice(0, 220)}</div></div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────── CEO ↔ Manager communication ───────────────────────────

export function ManagerComms() {
  const { data, loading, reload } = useApi<any>("/api/ceo/messages");
  const { toast } = useToast();
  const [toRole, setToRole] = React.useState("RISK_MANAGER");
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      await api("/api/ceo/messages", { method: "POST", body: JSON.stringify({ action: "send_to_manager", toRole, body: text, priority: "NORMAL" }) });
      toast({ title: "Sent", description: `CEO → ${toRole.replace(/_/g, " ")}` });
      setText("");
      await reload();
    } catch (e: any) { toast({ title: "Send failed", description: e.message, variant: "destructive" as any }); }
    setBusy(false);
  };
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="CEO ↔ Manager Communication" /><Loading rows={4} /></div>;
  return (
    <div className="space-y-5">
      <SectionTitle title="CEO ↔ Manager Communication" subtitle="Two-way thread: managers report findings, challenge conclusions and request resources; the CEO delegates and resolves conflicts. Full history is kept." />
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Send className="h-4 w-4" /> CEO instruction to a manager</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2 text-sm">
          <select value={toRole} onChange={(e) => setToRole(e.target.value)} className="h-9 rounded-md border bg-background px-3 text-sm">
            {["RISK_MANAGER", "SKILLS_DEV_MANAGER", "TECH_RESEARCH_MANAGER", "MARKET_INTEL_MANAGER", "COMPLIANCE_MANAGER", "SIMULATION_MANAGER", "VALIDATION_MANAGER"].map((r) => <option key={r} value={r}>{r.replace(/_/g, " ")}</option>)}
          </select>
          <input className="h-9 min-w-64 flex-1 rounded-md border bg-background px-3 text-sm" placeholder="e.g. Please re-validate the momentum setup on RELIANCE with the new multi-timeframe suite." value={text} onChange={(e) => setText(e.target.value)} />
          <Button size="sm" disabled={busy || !text.trim()} onClick={send}><Send className="mr-1 h-3.5 w-3.5" /> Send</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Communication history ({data.messages.length})</CardTitle></CardHeader>
        <CardContent className="space-y-1.5">
          {data.messages.length === 0 && <p className="text-xs text-muted-foreground">No manager messages yet — they appear when departments report (gap analysis, budget reconciliation, proposals…).</p>}
          {[...data.messages].reverse().slice(-24).map((m: any) => (
            <div key={m.id} className="rounded-md border px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <b>{m.fromName} → {m.toName}</b>
                <Badge variant="outline">{m.deptLabel}</Badge>
                <Badge variant="secondary" className={m.priority === "HIGH" || m.priority === "URGENT" ? "bg-amber-500/15 text-amber-600" : ""}>{m.priority}</Badge>
                <span className="ml-auto text-muted-foreground">{new Date(m.createdAt).toLocaleString("en-IN")}</span>
              </div>
              <p className="mt-1 text-sm">{m.body}</p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

// ─────────────────────────── Decision Ledger ───────────────────────────

export function DecisionLedgerView() {
  const { data, loading, reload } = useApi<any>("/api/ledger");
  const { toast } = useToast();
  if (loading || !data) return <div className="space-y-4"><SectionTitle title="Decision Accountability Ledger" /><Loading rows={4} /></div>;
  const evaluate = async () => {
    try {
      const r = await api<any>("/api/ledger", { method: "POST", body: JSON.stringify({ action: "evaluate" }) });
      toast({ title: `Evaluated ${r.evaluated} entr${r.evaluated === 1 ? "y" : "ies"}`, description: "Actual outcomes come from real paper trades — never rewritten." });
      await reload();
    } catch (e: any) { toast({ title: "Evaluate failed", description: e.message, variant: "destructive" as any }); }
  };
  return (
    <div className="space-y-5">
      <SectionTitle title="Decision Accountability Ledger" subtitle="Every CEO decision with the data available at the time, contributing departments, disagreements, expected outcome — and the actual paper outcome once matured. History is never rewritten." />
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={evaluate}><BookOpenCheck className="mr-1 h-3.5 w-3.5" /> Evaluate matured entries</Button>
        <span className="text-xs text-muted-foreground">{data.entries.length} entries on record</span>
      </div>
      {data.entries.length === 0 && <Card><CardContent className="pt-4 text-sm text-muted-foreground">No decisions yet — committee runs write ledger entries automatically.</CardContent></Card>}
      {data.entries.map((e: any) => (
        <Card key={e.id}>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex flex-wrap items-center gap-2">
              <Badge variant={e.decision === "NO_TRADE" ? "secondary" : e.decision === "BUY" ? "default" : "outline"}>{e.decision}</Badge>
              <span className="text-xs text-muted-foreground">{new Date(e.decidedAt).toLocaleString("en-IN")}</span>
              {e.performanceVsExpectation && (
                <Badge variant="secondary" className={e.performanceVsExpectation === "IN_LINE" ? "bg-emerald-500/15 text-emerald-600" : "bg-rose-500/15 text-rose-600"}>
                  {e.performanceVsExpectation.replace(/_/g, " ")}
                </Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div><b>Expected:</b> {e.expectedOutcome}</div>
            {e.actualOutcome && <div><b>Actual:</b> {e.actualOutcome}</div>}
            {e.lessonsLearned && <div className="text-xs text-muted-foreground"><b>Lesson:</b> {e.lessonsLearned}</div>}
            <div className="flex flex-wrap gap-1.5 text-xs">
              {e.contributingDepts?.map((d: string) => <Badge key={d} variant="outline">{d.replace(/_/g, " ")}</Badge>)}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

// ─────────────────────────── Intraday multi-timeframe view ───────────────────────────

export function IntradayDesk() {
  const [symbol, setSymbol] = React.useState("RELIANCE");
  const [data, setData] = React.useState<any>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const run = async (sym: string) => {
    setBusy(true); setError(null); setData(null);
    try { setData(await api(`/api/market/timeframes?symbol=${sym}`)); }
    catch (e: any) { setError(e.message); }
    setBusy(false);
  };
  React.useEffect(() => { queueMicrotask(() => { void run(symbol); }); }, []);
  const suite = data?.suite;
  return (
    <div className="space-y-5">
      <SectionTitle title="Intraday Research Desk" subtitle="Multi-timeframe confirmation: 15m for structure, 5m for setup, 1m/3m for detail only. Shorter timeframes do not imply higher accuracy." />
      <Card>
        <CardContent className="flex flex-wrap items-center gap-2 pt-4 text-sm">
          <select value={symbol} onChange={(e) => { setSymbol(e.target.value); run(e.target.value); }} className="h-9 rounded-md border bg-background px-3">
            {["RELIANCE", "TCS", "INFY", "HDFCBANK", "SBIN", "TATAMOTORS", "ICICIBANK"].map((s) => <option key={s}>{s}</option>)}
          </select>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run(symbol)}><RefreshCw className="mr-1 h-3.5 w-3.5" />{busy ? "Computing…" : "Recompute"}</Button>
          {data?.dataLabels && <span className="text-xs text-muted-foreground">bars: {data.dataLabels.bars} (stored, labelled — no live feed claimed)</span>}
        </CardContent>
      </Card>
      {error && <NoticeBox kind="warn">{error} — no data is fabricated; the desk reports honestly what is stored.</NoticeBox>}
      {suite && (
        <>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {["1m", "3m", "5m", "15m", "30m", "60m"].map((tf) => {
              const v = suite.timeframes[tf];
              return (
                <Card key={tf}>
                  <CardContent className="pt-4 text-sm">
                    <div className="flex items-center justify-between"><b>{tf}</b>{v.available ? <Badge className="bg-emerald-500/15 text-emerald-600">live view</Badge> : <Badge variant="outline" className="text-muted-foreground">n/a</Badge>}</div>
                    {v.available ? (
                      <div className="mt-1 text-xs text-muted-foreground">
                        <div>{v.bars} bars · RSI {v.snapshot.rsi14} · ADX {v.snapshot.adx14}</div>
                        <div>trend {v.snapshot.trend_ema} · ATR% {v.snapshot.atr_pct}</div>
                        <div>close ₹{v.snapshot.close}</div>
                      </div>
                    ) : <div className="mt-1 line-clamp-3 text-xs text-muted-foreground">{v.reason}</div>}
                  </CardContent>
                </Card>
              );
            })}
          </div>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Research score (weighted, deterministic)</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <div className="text-3xl font-bold">{suite.score.total}<span className="text-base font-normal text-muted-foreground">/100</span></div>
              <div className="grid gap-2 sm:grid-cols-2">
                {Object.entries(suite.score.components).map(([k, c]: any) => (
                  <div key={k} className="rounded-md border px-3 py-2">
                    <div className="flex items-center justify-between text-sm"><span>{k.replace(/_/g, " ")} <span className="text-xs text-muted-foreground">(max {suite.score.weights[k]})</span></span><b>{c.score}</b></div>
                    <div className="text-[11px] text-muted-foreground">{Object.entries(c.inputs).map(([ik, iv]) => `${ik}=${iv}`).join(" · ")}</div>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{suite.score.note}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Multi-timeframe confluence</CardTitle></CardHeader>
            <CardContent className="text-sm">
              <Badge variant="secondary" className={suite.confluence.aligned === true ? "bg-emerald-500/15 text-emerald-600" : suite.confluence.aligned === false ? "bg-rose-500/15 text-rose-600" : ""}>
                {suite.confluence.aligned === true ? "ALIGNED" : suite.confluence.aligned === false ? "CONFLICTING" : "MIXED"}
              </Badge>
              <span className="ml-2 text-xs text-muted-foreground">{suite.confluence.timeframes_used?.join(" · ")}</span>
              <p className="mt-1 text-xs text-muted-foreground">{suite.confluence.note}</p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
