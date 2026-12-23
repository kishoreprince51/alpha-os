"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/components/alpha/shared";

type Tab = "documents" | "collections" | "books" | "jobs" | "search" | "activity" | "communication" | "trading" | "uploads" | "storage" | "permissions";

export function KnowledgeCenter() {
  const [tab, setTab] = React.useState<Tab>("collections");
  const [status, setStatus] = React.useState<any>(null);
  const [collections, setCollections] = React.useState<any[]>([]);
  const [documents, setDocuments] = React.useState<any[]>([]);
  const [jobs, setJobs] = React.useState<any[]>([]);
  const [activity, setActivity] = React.useState<any[]>([]);
  const [storage, setStorage] = React.useState<any>(null);
  const [perms, setPerms] = React.useState<any[]>([]);
  const [books, setBooks] = React.useState<any[]>([]);
  const [bookStats, setBookStats] = React.useState<any>(null);
  const [commActivity, setCommActivity] = React.useState<any[]>([]);
  const [commStats, setCommStats] = React.useState<any>(null);
  const [gaps, setGaps] = React.useState<any[]>([]);
  const [experiments, setExperiments] = React.useState<any[]>([]);
  const [findings, setFindings] = React.useState<any[]>([]);
  const [tradingStats, setTradingStats] = React.useState<any>(null);
  const [uploads, setUploads] = React.useState<any[]>([]);
  const [searchQ, setSearchQ] = React.useState("");
  const [searchResults, setSearchResults] = React.useState<any[]>([]);
  const [searchMode, setSearchMode] = React.useState("hybrid");
  const [agentRole, setAgentRole] = React.useState("");
  const [ingesting, setIngesting] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const [s, c] = await Promise.all([api("/api/knowledge/status"), api("/api/knowledge/collections")]);
      setStatus(s?.data ?? s);
      setCollections((c?.data ?? c) ?? []);
    } catch { /* ignore */ }
  }, []);

  const loadDocuments = React.useCallback(async () => {
    try { const d = await api("/api/knowledge/documents"); setDocuments(d?.data?.documents ?? d?.documents ?? []); } catch { /* ignore */ }
  }, []);
  const loadJobs = React.useCallback(async () => {
    try { const j = await api("/api/knowledge/jobs"); setJobs(j?.data?.jobs ?? j?.jobs ?? []); } catch { /* ignore */ }
  }, []);
  const loadActivity = React.useCallback(async () => {
    try { const a = await api("/api/knowledge/retrieval-activity"); setActivity(a?.data?.rows ?? a?.rows ?? []); } catch { /* ignore */ }
  }, []);
  const loadStorage = React.useCallback(async () => {
    try { const s = await api("/api/knowledge/storage"); setStorage(s?.data ?? s); } catch { /* ignore */ }
  }, []);
  const loadPerms = React.useCallback(async () => {
    try { const p = await api("/api/knowledge/permissions"); setPerms(Array.isArray(p?.data) ? p.data : (p?.data?.rows ?? [])); } catch { /* ignore */ }
  }, []);
  const loadBooks = React.useCallback(async () => {
    try { const b = await api("/api/knowledge/books"); setBooks(b?.data?.books ?? []); setBookStats(b?.data?.stats ?? null); } catch { /* ignore */ }
  }, []);
  const loadComm = React.useCallback(async () => {
    try { const a = await api("/api/communication/activity?limit=50"); setCommActivity(a?.data?.rows ?? []); const s = await api("/api/communication/stats"); setCommStats(s?.data ?? null); } catch { /* ignore */ }
  }, []);
  const loadTrading = React.useCallback(async () => {
    try {
      const g = await api("/api/knowledge/gaps"); setGaps(g?.data?.rows ?? []);
      const e = await api("/api/knowledge/experiments"); setExperiments(e?.data?.rows ?? []);
      const f = await api("/api/knowledge/findings"); setFindings(f?.data?.rows ?? []);
      const s = await api("/api/knowledge/trading-stats"); setTradingStats(s?.data ?? null);
    } catch { /* ignore */ }
  }, []);
  const loadUploads = React.useCallback(async () => {
    try { const u = await api("/api/knowledge/upload"); setUploads(u?.data?.rows ?? []); } catch { /* ignore */ }
  }, []);

  React.useEffect(() => {
    queueMicrotask(() => { void load(); });
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);

  React.useEffect(() => {
    queueMicrotask(() => {
      if (tab === "documents") loadDocuments();
      if (tab === "jobs") loadJobs();
      if (tab === "activity") loadActivity();
      if (tab === "storage") loadStorage();
      if (tab === "permissions") loadPerms();
      if (tab === "books") loadBooks();
      if (tab === "communication") loadComm();
      if (tab === "trading") loadTrading();
      if (tab === "uploads") loadUploads();
    });
  }, [tab, loadDocuments, loadJobs, loadActivity, loadStorage, loadPerms, loadBooks, loadComm, loadTrading, loadUploads]);

  const runSearch = async () => {
    try {
      const res = await api("/api/knowledge/search", {
        method: "POST",
        body: JSON.stringify({ q: searchQ, mode: searchMode, agentRole: agentRole || undefined, topK: 15 }),
      });
      setSearchResults(res?.data?.results ?? res?.results ?? []);
    } catch { /* ignore */ }
  };

  const ingestSample = async () => {
    setIngesting(true);
    try {
      await api("/api/knowledge/ingest", {
        method: "POST",
        body: JSON.stringify({
          collection: "AGENT_OPERATIONAL",
          title: "KIS operational note",
          content: "Knowledge Intelligence System operational knowledge. Retrieved evidence must cite sources. Vector search is optional.",
          sourceType: "INTERNAL",
          validationStatus: "UNVERIFIED",
        }),
      });
      await load();
      await loadDocuments();
    } catch { /* ignore */ }
    setIngesting(false);
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: "collections", label: "Collections" },
    { key: "books", label: "Book Catalog" },
    { key: "documents", label: "Documents" },
    { key: "search", label: "Search" },
    { key: "jobs", label: "Ingestion Jobs" },
    { key: "activity", label: "Retrieval Activity" },
    { key: "communication", label: "Communication Intel" },
    { key: "trading", label: "Trading RAG" },
    { key: "uploads", label: "Upload Knowledge" },
    { key: "storage", label: "Storage" },
    { key: "permissions", label: "Permissions" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Knowledge Center <span className="text-muted-foreground">· KIS</span></h1>
          <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
            Local-first knowledge retrieval. Source-aware, permission-controlled, optional vector search. Transactional trading data never enters vector storage.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={ingestSample} disabled={ingesting}>{ingesting ? "Ingesting…" : "Ingest Sample"}</Button>
          <Button variant="outline" onClick={load}>Refresh</Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 border-b pb-2">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${tab === t.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "collections" && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(Array.isArray(collections) ? collections : []).map((c: any) => (
            <Card key={c.collection}>
              <CardContent className="p-3">
                <div className="text-[10px] text-muted-foreground">{c.collection}</div>
                <div className="text-sm font-semibold">{c.label}</div>
                <div className="mt-2 text-xs text-muted-foreground">
                  Documents: {c.documents} · Chunks: {c.chunks}
                </div>
              </CardContent>
            </Card>
          ))}
          <Card>
            <CardContent className="p-3 text-xs space-y-1">
              <div>Total documents: {status?.documents ?? 0}</div>
              <div>Total chunks: {status?.chunks ?? 0}</div>
              <div>Failed jobs: {status?.failedJobs ?? 0}</div>
              <div>Embedding: {status?.embedding?.state ?? "—"} ({status?.embedding?.model ?? "none"})</div>
              <div>Vector DB: {status?.vector?.state ?? "—"} ({status?.vector?.collection ?? "none"})</div>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "books" && (
        <div className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Initial Trading Book Catalog</CardTitle></CardHeader>
            <CardContent className="text-xs space-y-1">
              {bookStats ? (
                <>
                  <div>Total books: {bookStats.total} · Indexed: {bookStats.indexed}</div>
                  <div>By status: {Object.entries(bookStats.byStatus || {}).map(([k,v]) => `${k}:${v}`).join(", ")}</div>
                </>
              ) : <p className="text-muted-foreground">Loading…</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Catalog Entries</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-[500px] overflow-y-auto">
              {books.length === 0 && <p className="text-xs text-muted-foreground">No books.</p>}
              {books.map((b: any) => (
                <div key={b.id} className="rounded-md border p-2 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{b.title}</span>
                    <Badge variant="outline" className={b.acquisitionStatus === "INDEXED" || b.acquisitionStatus === "APPROVED_FOR_KNOWLEDGE_USE" ? "text-emerald-500" : "text-amber-500"}>{b.acquisitionStatus}</Badge>
                  </div>
                  <div className="text-muted-foreground">{b.author} {b.edition ? `· ${b.edition}` : ""}</div>
                  <div className="text-muted-foreground">{b.subjectCategory} · {b.collection} · extracted: {b.extractionStatus} · indexed chapters: {b.indexedChapterCount}</div>
                  {b.isbn && <div className="text-muted-foreground">ISBN: {b.isbn}</div>}
                  {b.publisherUrl && <div className="text-muted-foreground truncate">{b.publisherUrl}</div>}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "documents" && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Indexed Documents</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-[500px] overflow-y-auto">
            {documents.length === 0 && <p className="text-xs text-muted-foreground">No documents indexed.</p>}
            {documents.map((d: any) => (
              <div key={d.id} className="rounded-md border p-2 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{d.title}</span>
                  <Badge variant="outline" className={d.validationStatus === "VERIFIED" ? "text-emerald-500" : "text-amber-500"}>{d.validationStatus}</Badge>
                </div>
                <div className="text-muted-foreground">{d.collection} · v{d.version} · {d.chunkCount} chunks · {d.trustLevel}</div>
                {d.sourceUrl && <div className="text-muted-foreground truncate">{d.sourceUrl}</div>}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {tab === "search" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Input value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Search knowledge…" className="max-w-md" />
            <select value={searchMode} onChange={(e) => setSearchMode(e.target.value)} className="rounded-md border bg-background px-2 py-1 text-xs">
              <option value="hybrid">Hybrid</option>
              <option value="keyword">Keyword</option>
              <option value="semantic">Semantic</option>
            </select>
            <Input value={agentRole} onChange={(e) => setAgentRole(e.target.value)} placeholder="Agent role (optional)" className="max-w-[180px]" />
            <Button onClick={runSearch}>Search</Button>
          </div>
          <div className="space-y-2">
            {searchResults.length === 0 && <p className="text-xs text-muted-foreground">No results.</p>}
            {searchResults.map((r: any, i: number) => (
              <Card key={i}>
                <CardContent className="p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{r.title}</span>
                    <Badge variant="outline">score {r.score}</Badge>
                  </div>
                  <div className="text-muted-foreground">{r.citation}</div>
                  <div className="line-clamp-3">{r.content}</div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {tab === "jobs" && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Ingestion Jobs</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-[500px] overflow-y-auto">
            {jobs.length === 0 && <p className="text-xs text-muted-foreground">No jobs.</p>}
            {jobs.map((j: any) => (
              <div key={j.id} className="rounded-md border p-2 text-xs flex items-center justify-between">
                <div>
                  <div className="font-mono">{j.id.slice(0, 8)} · {j.collection}</div>
                  <div className="text-muted-foreground">stage {j.stage} · in {j.recordsIn} stored {j.recordsStored} dup {j.duplicates} failed {j.failed}</div>
                  {j.error && <div className="text-rose-500">{j.error}</div>}
                </div>
                <Badge variant="outline" className={j.status === "COMPLETED" ? "text-emerald-500" : j.status === "FAILED" ? "text-rose-500" : "text-amber-500"}>{j.status}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {tab === "activity" && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Agent Retrieval Activity</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-[500px] overflow-y-auto">
            {activity.length === 0 && <p className="text-xs text-muted-foreground">No retrieval activity yet.</p>}
            {activity.map((a: any) => (
              <div key={a.id} className="rounded-md border p-2 text-xs flex items-center justify-between">
                <div>
                  <div className="font-semibold">{a.agentRole}</div>
                  <div className="text-muted-foreground truncate max-w-md">{a.query}</div>
                </div>
                <div className="text-muted-foreground">{a.resultCount} results · top {a.topScore}</div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {tab === "communication" && (
        <div className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Communication Intelligence Stats</CardTitle></CardHeader>
            <CardContent className="text-xs space-y-1">
              {commStats ? (
                <>
                  <div>Total retrievals: {commStats.total} · Cache hits: {commStats.cacheHits} · Avg latency: {commStats.avgLatencyMs}ms</div>
                  <div>By agent: {Object.entries(commStats.byAgent || {}).map(([k,v]) => `${k}:${v}`).join(", ")}</div>
                  <div>By category: {Object.entries(commStats.byCategory || {}).map(([k,v]) => `${k}:${v}`).join(", ")}</div>
                </>
              ) : <p className="text-muted-foreground">Loading…</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Recent Communication Retrievals</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-[500px] overflow-y-auto">
              {commActivity.length === 0 && <p className="text-xs text-muted-foreground">No activity.</p>}
              {commActivity.map((a: any) => (
                <div key={a.id} className="rounded-md border p-2 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{a.agentRole}</span>
                    <Badge variant="outline">{a.queryCategory}</Badge>
                  </div>
                  <div className="text-muted-foreground truncate">{a.ownerMessage}</div>
                  <div className="text-muted-foreground">retrieved: {a.retrievedCount} · evidence: {a.verificationStatus} · {a.latencyMs}ms · cache: {String(a.cacheHit)} · used: {String(a.usedInResponse)}</div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "trading" && (
        <div className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Trading Knowledge Stats</CardTitle></CardHeader>
            <CardContent className="text-xs space-y-1">
              {tradingStats ? (
                <>
                  <div>Layers: {Object.entries(tradingStats.layers || {}).map(([k,v]) => `${k}:${v}`).join(", ")}</div>
                  <div>Evidence: {Object.entries(tradingStats.evidence || {}).map(([k,v]) => `${k}:${v}`).join(", ")}</div>
                  <div>Open gaps: {tradingStats.openGaps} · Experiments: {tradingStats.experiments} · Findings: {tradingStats.findings} · Failed: {tradingStats.failedExperiments}</div>
                </>
              ) : <p className="text-muted-foreground">Loading…</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Knowledge Gaps</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-[300px] overflow-y-auto">
              {gaps.length === 0 && <p className="text-xs text-muted-foreground">No gaps.</p>}
              {gaps.map((g: any) => (
                <div key={g.id} className="rounded-md border p-2 text-xs">
                  <div className="flex items-center justify-between"><span className="font-semibold">{g.topic}</span><Badge variant="outline">{g.status}</Badge></div>
                  <div className="text-muted-foreground">{g.priority} · {g.identifiedBy}</div>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Research Experiments</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-[300px] overflow-y-auto">
              {experiments.length === 0 && <p className="text-xs text-muted-foreground">No experiments.</p>}
              {experiments.map((e: any) => (
                <div key={e.id} className="rounded-md border p-2 text-xs">
                  <div className="flex items-center justify-between"><span className="font-semibold">{e.title}</span><Badge variant="outline" className={e.status === "FAILED" || e.status === "REJECTED" ? "text-red-500" : ""}>{e.status}</Badge></div>
                  <div className="text-muted-foreground">{e.strategyName ?? "—"} · {e.evidenceLabel}</div>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Validated Findings</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-[300px] overflow-y-auto">
              {findings.length === 0 && <p className="text-xs text-muted-foreground">No findings.</p>}
              {findings.map((f: any) => (
                <div key={f.id} className="rounded-md border p-2 text-xs">
                  <div className="flex items-center justify-between"><span className="font-semibold">{f.title}</span><Badge variant="outline">{f.status}</Badge></div>
                  <div className="text-muted-foreground">{f.evidenceLabel} · {f.sourceLayer}</div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "uploads" && (
        <div className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Upload Knowledge (Temporary Source)</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              <input type="file" multiple accept=".epub,.pdf,.jpg,.jpeg,.png,.md,.html,.htm,.txt" onChange={async (e) => {
                const files = Array.from(e.target.files ?? []);
                for (const f of files) {
                  const fd = new FormData(); fd.append("file", f);
                  await fetch("/api/knowledge/upload", { method: "POST", body: fd });
                }
                loadUploads();
              }} />
              <p className="text-xs text-muted-foreground">Files are temporary processing inputs. Originals are deleted after publication.</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Upload Jobs ({uploads.length})</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-[500px] overflow-y-auto">
              {uploads.length === 0 && <p className="text-xs text-muted-foreground">No uploads.</p>}
              {uploads.map((u: any) => (
                <div key={u.id} className="rounded-md border p-2 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">{u.filename}</span>
                    <Badge variant="outline" className={u.status === "PUBLISHED" ? "text-emerald-500" : u.status === "REJECTED" || u.status === "FAILED" ? "text-red-500" : "text-amber-500"}>{u.status}</Badge>
                  </div>
                  <div className="text-muted-foreground">{u.uploadId} · {u.fileType} · {u.fileSize} bytes · compliance: {u.complianceStatus}</div>
                  <div className="text-muted-foreground">docs: {u.generatedDocCount} · deleted: {String(u.deletionConfirmed)}</div>
                  {u.error && <div className="text-red-500">{u.error}</div>}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "storage" && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Storage Usage</CardTitle></CardHeader>
          <CardContent className="text-xs space-y-1">
            {storage ? (
              <>
                <div>Documents: {storage.documents}</div>
                <div>Chunks: {storage.chunks}</div>
                <div>Document chars: {storage.documentChars}</div>
                <div>Chunk chars: {storage.chunkChars}</div>
                <div>Embedding chars: {storage.embeddingChars}</div>
                <div>Approx bytes: {storage.approxBytes}</div>
              </>
            ) : <p className="text-muted-foreground">Loading…</p>}
          </CardContent>
        </Card>
      )}

      {tab === "permissions" && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Knowledge Permissions</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-[500px] overflow-y-auto">
            {perms.length === 0 && <p className="text-xs text-muted-foreground">No permissions.</p>}
            {perms.map((p: any, i: number) => (
              <div key={i} className="rounded-md border p-2 text-xs flex items-center justify-between">
                <div>{p.agentRole} · {p.collection}</div>
                <Badge variant="outline" className={p.granted ? "text-emerald-500" : "text-rose-500"}>{p.granted ? "granted" : "denied"}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
