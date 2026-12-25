"use client";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SectionTitle, NoticeBox, Loading, ErrorNote, api, fmt } from "./shared";
import { GitBranch, RefreshCw, Eye, ShieldCheck, RotateCcw, Unplug, Plus, Check, X } from "lucide-react";

type Source = {
  fullName: string; url: string; defaultBranch: string | null;
  latestCommit: string | null; lastSyncedCommit: string | null;
  license: string | null; licenseStatus: { status: string; spdx: string; reason: string } | null;
  security: { status: string; findings: { kind: string; path: string }[] } | null;
  categories: Record<string, { count: number; samples: string[] }> | null;
  counts: { discovered: number; imported: number };
  status: string; compatibility: string; lastSyncAt: string | null; lastError: string | null;
  policy: { selectedCategories: string[]; allowSync: boolean; allowBulk: boolean };
  disconnected: boolean; resourcesCount: number; snapshots: number; updateAvailable: boolean;
};

const STATUS_TONE: Record<string, string> = {
  SYNCED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300",
  DISCOVERED: "border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-300",
  READY: "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300",
  ERROR: "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300",
  NOT_INSPECTED: "border-zinc-400/30 bg-zinc-400/10 text-zinc-500",
  DISCONNECTED: "border-zinc-400/30 bg-zinc-400/10 text-zinc-500",
};

export function RepoSync() {
  const [data, setData] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<Error | null>(null);
  const [repoInput, setRepoInput] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [preview, setPreview] = React.useState<any>(null);
  const [changeReport, setChangeReport] = React.useState<any>(null);
  const [q, setQ] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");

  const load = React.useCallback(async () => {
    try {
      const d = await api<any>("/api/sync");
      setData(d);
      setError(null);
    } catch (e) { setError(e as Error); }
    finally { setLoading(false); }
  }, []);

  React.useEffect(() => { queueMicrotask(() => { void load(); }) }, [load]);

  async function post(action: string, payload: Record<string, unknown> = {}) {
    setBusy(action + ":" + String(payload.fullName ?? ""));
    try {
      const res = await api<any>("/api/sync", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      if (action === "preview") setPreview(res);
      if (action === "update_check") setChangeReport(res);
      await load();
      return res;
    } catch (e) { setError(e as Error); }
    finally { setBusy(null); }
  }

  const sources: Source[] = data?.sources ?? [];
  const categories: string[] = data?.categories ?? [];
  const filtered = sources.filter((s) => {
    if (q && !s.fullName.toLowerCase().includes(q.toLowerCase())) return false;
    if (statusFilter && s.status !== statusFilter) return false;
    if (s.disconnected && !statusFilter) return false;
    return true;
  });

  return (
    <div>
      <SectionTitle
        eyebrow="INTEGRATION HUB"
        title="Repository & Skills Sync"
        subtitle="Discover, inspect, license-check and synchronize approved trading resources from GitHub. Nothing is written until the backend confirms; originals are snapshotted and rollback is always available."
      />

      <div className="flex flex-wrap gap-2 mb-4">
        <Input
          value={repoInput}
          onChange={(e) => setRepoInput(e.target.value)}
          placeholder="https://github.com/owner/repo  or  owner/repo"
          className="max-w-xl"
        />
        <Button
          onClick={() => repoInput.trim() && post("add_repo", { repo: repoInput.trim() }).then(() => setRepoInput(""))}
          disabled={!repoInput.trim() || busy !== null}
        >
          <Plus className="h-4 w-4 mr-1" /> Add repository
        </Button>
        <Button variant="outline" onClick={load} disabled={loading}>
          <RefreshCw className={loading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
        </Button>
      </div>

      {error && <div className="mb-4"><ErrorNote error={error} /></div>}
      <NoticeBox>
        Sync policy: license must be ALLOWED, owner policy must enable sync, and only selected categories are fetched.
        Unlicensed/unknown sources are blocked. Original files are stored immutably; adapted Alpha OS code stays separate.
      </NoticeBox>

      <div className="flex flex-wrap gap-2 my-4">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by source…" className="max-w-xs" />
        <select
          value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-md border bg-background px-3 text-sm"
        >
          <option value="">All statuses</option>
          {["NOT_INSPECTED", "DISCOVERED", "READY", "SYNCED", "ERROR", "DISCONNECTED"].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      {preview && (
        <Card className="p-4 mb-4">
          <div className="flex items-center justify-between mb-2">
            <div className="font-medium text-sm">Preview — {preview.fullName}</div>
            <Button size="sm" variant="ghost" onClick={() => setPreview(null)}><X className="h-4 w-4" /></Button>
          </div>
          <div className="text-xs text-muted-foreground mb-2">
            commit {String(preview.latestCommit || "").slice(0, 10)} · license {preview.license?.status} ({preview.license?.spdx}) ·
            security {preview.security?.status} · {preview.previewCount} file(s) in selected categories
          </div>
          <div className="max-h-48 overflow-auto text-[11px] font-mono space-y-0.5">
            {(preview.files ?? []).map((f: any) => <div key={f.path}>{f.path}{f.category ? ` · ${f.category}` : ""}</div>)}
          </div>
          <div className="text-[11px] text-muted-foreground mt-2">{preview.note}</div>
        </Card>
      )}

      {changeReport && (
        <Card className="p-4 mb-4">
          <div className="flex items-center justify-between mb-2">
            <div className="font-medium text-sm">Update check — {changeReport.fullName}</div>
            <Button size="sm" variant="ghost" onClick={() => setChangeReport(null)}><X className="h-4 w-4" /></Button>
          </div>
          <div className="text-xs text-muted-foreground mb-1">
            {String(changeReport.fromCommit || "none").slice(0, 10)} → {String(changeReport.toCommit || "").slice(0, 10)} ·
            {changeReport.changed ? " changes detected" : " already up to date"} ·
            license changed: {String(changeReport.licenseChanged)}
          </div>
          <div className="text-[11px]">+ {changeReport.added?.length ?? 0} added · − {changeReport.removed?.length ?? 0} removed (not applied)</div>
        </Card>
      )}

      {loading && <Loading rows={4} />}

      <div className="grid gap-3 lg:grid-cols-2">
        {filtered.map((s) => (
          <Card key={s.fullName} className="p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-medium text-sm truncate">
                  <GitBranch className="h-3.5 w-3.5 shrink-0" /> {s.fullName}
                </div>
                <a href={s.url} target="_blank" rel="noreferrer" className="text-[11px] text-muted-foreground hover:underline truncate block">{s.url}</a>
              </div>
              <Badge variant="outline" className={`text-[9px] tracking-widest ${STATUS_TONE[s.status] ?? ""}`}>{s.status}</Badge>
            </div>

            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] mt-3">
              <div><span className="text-muted-foreground">Branch:</span> {s.defaultBranch ?? "—"}</div>
              <div><span className="text-muted-foreground">License:</span> {s.license ?? "—"}{s.licenseStatus ? ` · ${s.licenseStatus.status}` : ""}</div>
              <div className="truncate"><span className="text-muted-foreground">Latest:</span> {s.latestCommit ? s.latestCommit.slice(0, 10) : "—"}</div>
              <div className="truncate"><span className="text-muted-foreground">Synced:</span> {s.lastSyncedCommit ? s.lastSyncedCommit.slice(0, 10) : "—"}</div>
              <div><span className="text-muted-foreground">Discovered:</span> {s.counts.discovered}</div>
              <div><span className="text-muted-foreground">Imported:</span> {s.counts.imported}</div>
              <div><span className="text-muted-foreground">Security:</span> {s.security?.status ?? "—"}</div>
              <div><span className="text-muted-foreground">Last sync:</span> {fmt.ago(s.lastSyncAt)}</div>
            </div>

            {s.updateAvailable && <Badge variant="outline" className="mt-2 text-[9px] border-amber-500/40 text-amber-600 dark:text-amber-300">UPDATE AVAILABLE</Badge>}
            {s.lastError && <div className="text-[11px] text-rose-500 mt-2">{s.lastError}</div>}

            {s.categories && (
              <div className="mt-3">
                <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Resource categories</div>
                <div className="flex flex-wrap gap-1">
                  {categories.filter((c) => s.categories?.[c]?.count).map((c) => {
                    const on = s.policy.selectedCategories.includes(c);
                    return (
                      <button
                        key={c}
                        onClick={() => post("policy", {
                          fullName: s.fullName,
                          categories: on ? s.policy.selectedCategories.filter((x) => x !== c) : [...s.policy.selectedCategories, c],
                          allowSync: s.policy.allowSync,
                        })}
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] ${on ? "border-primary/50 bg-primary/10 text-primary" : "border-border text-muted-foreground"}`}
                        title={s.categories?.[c]?.samples?.join(", ")}
                      >
                        {on && <Check className="inline h-2.5 w-2.5 mr-0.5" />}{c.replace(/_/g, " ")} · {s.categories?.[c]?.count ?? 0}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5 mt-3">
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => post("discover", { fullName: s.fullName })}>
                <ShieldCheck className="h-3.5 w-3.5 mr-1" /> Discover
              </Button>
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => post("preview", { fullName: s.fullName, categories: s.policy.selectedCategories.length ? s.policy.selectedCategories : undefined })}>
                <Eye className="h-3.5 w-3.5 mr-1" /> Preview
              </Button>
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => post("policy", { fullName: s.fullName, categories: s.policy.selectedCategories, allowSync: !s.policy.allowSync })}>
                {s.policy.allowSync ? "Sync policy: ON" : "Sync policy: OFF"}
              </Button>
              <Button size="sm" disabled={busy !== null || !s.policy.allowSync || s.licenseStatus?.status !== "ALLOWED"} onClick={() => post("sync", { fullName: s.fullName })}>
                <RefreshCw className={busy?.endsWith(s.fullName) ? "h-3.5 w-3.5 mr-1 animate-spin" : "h-3.5 w-3.5 mr-1"} /> Sync
              </Button>
              <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => post("update_check", { fullName: s.fullName })}>View Changes</Button>
              <Button size="sm" variant="outline" disabled={busy !== null || s.snapshots === 0} onClick={() => post("rollback", { fullName: s.fullName })}>
                <RotateCcw className="h-3.5 w-3.5 mr-1" /> Rollback
              </Button>
              <Button size="sm" variant="outline" disabled={busy !== null || s.disconnected} onClick={() => post("disconnect", { fullName: s.fullName })}>
                <Unplug className="h-3.5 w-3.5 mr-1" /> Disconnect
              </Button>
            </div>
          </Card>
        ))}
      </div>

      {!loading && !filtered.length && <div className="text-sm text-muted-foreground mt-4">No sources match the filter.</div>}

      {data?.runs?.length ? (
        <div className="mt-6">
          <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground mb-2">Recent synchronization log</div>
          <div className="space-y-1 text-[11px] font-mono">
            {data.runs.slice(0, 15).map((r: any) => (
              <div key={r.id} className={r.ok ? "text-muted-foreground" : "text-rose-500"}>
                {new Date(r.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} · {r.fullName} · {r.action} · {r.detail}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
