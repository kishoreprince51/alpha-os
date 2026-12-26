"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/components/alpha/shared";

type Tab = "health" | "collections" | "books" | "documents" | "search" | "jobs" | "activity" | "communication" | "trading" | "uploads" | "storage" | "permissions";

const COLLECTIONS = [
  "STRATEGY_RESEARCH", "INDICATOR_RESEARCH", "QUANTDINGER", "GITHUB_REPOSITORY", "MARKET_RESEARCH",
  "BACKTEST_VALIDATION", "ML_EXPERIMENT", "AGENT_OPERATIONAL", "CONSTITUTIONAL_GOVERNANCE",
  "HISTORICAL_DECISION", "OPTIONS_DERIVATIVES", "RISK_PORTFOLIO", "FAILED_EXPERIMENTS",
  "VALIDATED_KNOWLEDGE", "FORMULA_REFERENCE",
];
const DEPARTMENTS = ["GENERAL", "EXEC", "RESEARCH", "QUANT_RESEARCH", "TRADING", "RISK_MGMT", "STRATEGY", "MARKET_INTEL", "KNOWLEDGE", "DOCUMENTATION", "DATA_ENG", "COMPLIANCE"];
const AGENT_ROLES = ["CEO", "RESEARCH_AGENT", "TRADING_AGENT", "RISK_AGENT", "STRATEGY_AGENT", "DOCUMENTATION_AGENT", "MARKET_INTELLIGENCE_AGENT", "INDICATOR_AGENT", "BACKTESTING_AGENT", "VALIDATION_AGENT", "ML_INTELLIGENCE_AGENT"];
const UPLOAD_ACCEPT = ".pdf,.docx,.xlsx,.csv,.md,.markdown,.txt,.html,.htm";

function stateTone(state: string | undefined) {
  const s = String(state ?? "").toUpperCase();
  if (s === "ONLINE" || s === "READY" || s === "INDEXED" || s === "COMPLETED" || s === "STORED" || s === "PUBLISHED") return "text-emerald-500";
  if (s === "OFFLINE" || s === "INDEX_ERROR" || s === "FAILED" || s === "FAILED" || s === "UNAVAILABLE") return "text-red-500";
  if (s === "DEGRADED" || s === "MODEL_UNAVAILABLE" || s === "PARTIAL" || s === "INDEXING" || s === "RUNNING" || s === "DUPLICATE") return "text-amber-500";
  return "text-muted-foreground";
}

function StateBadge({ state }: { state: string | undefined }) {
  return <Badge variant="outline" className={stateTone(state)}>{String(state ?? "UNKNOWN").toUpperCase()}</Badge>;
}

function fmtBytes(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function KnowledgeCenter() {
  const [tab, setTab] = React.useState<Tab>("health");
  const [status, setStatus] = React.useState<any>(null);
  const [health, setHealth] = React.useState<any>(null);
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
  const [backups, setBackups] = React.useState<any[]>([]);
  const [searchQ, setSearchQ] = React.useState("");
  const [searchResults, setSearchResults] = React.useState<any[]>([]);
  const [searchMeta, setSearchMeta] = React.useState<any>(null);
  const [searchMode, setSearchMode] = React.useState("hybrid");
  const [agentRole, setAgentRole] = React.useState("");
  const [filterDept, setFilterDept] = React.useState("");
  const [similarityThreshold, setSimilarityThreshold] = React.useState("0");
  const [rerank, setRerank] = React.useState(true);
  const [ingesting, setIngesting] = React.useState(false);
  const [uploading, setUploading] = React.useState(false);
  const [uploadCollection, setUploadCollection] = React.useState("STRATEGY_RESEARCH");
  const [uploadDept, setUploadDept] = React.useState("GENERAL");
  const [uploadScope, setUploadScope] = React.useState("OFFICE");
  const [uploadResults, setUploadResults] = React.useState<any[]>([]);
  const [docDetail, setDocDetail] = React.useState<any>(null);
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const [s, c, h] = await Promise.all([
        api("/api/knowledge/status"), api("/api/knowledge/collections"), api("/api/knowledge/health"),
      ]);
      setStatus(s?.data ?? s);
      setCollections((c?.data ?? c) ?? []);
      setHealth(h?.data ?? h ?? null);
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
    try { const p: any = await api("/api/knowledge/permissions"); setPerms(Array.isArray(p) ? p : (Array.isArray(p?.data) ? p.data : (p?.rows ?? []))); } catch { /* ignore */ }
  }, []);
  const loadBooks = React.useCallback(async () => {
    try { const b: any = await api("/api/knowledge/books"); setBooks(b?.books ?? b?.data?.books ?? []); setBookStats(b?.stats ?? b?.data?.stats ?? null); } catch { /* ignore */ }
  }, []);
  const loadComm = React.useCallback(async () => {
    try { const a: any = await api("/api/communication/activity?limit=50"); setCommActivity(a?.rows ?? a?.data?.rows ?? []); const s: any = await api("/api/communication/stats"); setCommStats(s?.data ?? s); } catch { /* ignore */ }
  }, []);
  const loadTrading = React.useCallback(async () => {
    try {
      const g: any = await api("/api/knowledge/gaps"); setGaps(g?.rows ?? g?.data?.rows ?? []);
      const e: any = await api("/api/knowledge/experiments"); setExperiments(e?.rows ?? e?.data?.rows ?? []);
      const f: any = await api("/api/knowledge/findings"); setFindings(f?.rows ?? f?.data?.rows ?? []);
      const s: any = await api("/api/knowledge/trading-stats"); setTradingStats(s?.data ?? s);
    } catch { /* ignore */ }
  }, []);
  const loadUploads = React.useCallback(async () => {
    try { const u: any = await api("/api/knowledge/upload"); setUploads(u?.rows ?? u?.data?.rows ?? []); } catch { /* ignore */ }
  }, []);
  const loadBackups = React.useCallback(async () => {
    try { const b: any = await api("/api/knowledge/backup"); setBackups(b?.backups ?? b?.data?.backups ?? []); } catch { /* ignore */ }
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
      if (tab === "uploads") { loadUploads(); loadJobs(); }
      if (tab === "health") loadBackups();
    });
  }, [tab, loadDocuments, loadJobs, loadActivity, loadStorage, loadPerms, loadBooks, loadComm, loadTrading, loadUploads, loadBackups]);

  const runSearch = async () => {
    try {
      const res = await api("/api/knowledge/search", {
        method: "POST",
        body: JSON.stringify({
          q: searchQ, mode: searchMode, agentRole: agentRole || undefined, topK: 15,
          department: filterDept || undefined, rerank,
          similarityThreshold: Number(similarityThreshold) > 0 ? Number(similarityThreshold) : undefined,
        }),
      });
      setSearchResults(res?.data?.results ?? res?.results ?? []);
      setSearchMeta(res?.data?.meta ?? res?.meta ?? null);
    } catch (e: any) { setMessage(`Search failed: ${String(e?.message ?? e)}`); }
  };

  const viewDocument = async (id: string) => {
    try {
      const res: any = await api(`/api/knowledge/documents?id=${encodeURIComponent(id)}`);
      setDocDetail(res?.document ?? res?.data?.document ?? null);
      setTab("documents");
    } catch (e: any) { setMessage(`Could not load document: ${String(e?.message ?? e)}`); }
  };

  const documentAction = async (action: string, payload: Record<string, any>, label: string) => {
    setBusyAction(label);
    try {
      const res = await api("/api/knowledge/documents", { method: "POST", body: JSON.stringify({ action, ...payload }) });
      setMessage(`${label}: ${res?.ok === false ? (res?.error ?? res?.data?.error ?? "failed") : "ok"}`);
      await Promise.all([load(), loadDocuments(), loadJobs()]);
    } catch (e: any) { setMessage(`${label} failed: ${String(e?.message ?? e)}`); }
    setBusyAction(null);
  };

  const ingestSample = async () => {
    setIngesting(true);
    try {
      await api("/api/knowledge/ingest", {
        method: "POST",
        body: JSON.stringify({
          collection: "AGENT_OPERATIONAL",
          title: "KIS operational note",
          content: "Knowledge Intelligence System operational knowledge. Retrieved evidence must cite sources. Vector search runs on the local backend by default.",
          sourceType: "INTERNAL", validationStatus: "UNVERIFIED",
        }),
      });
      await load();
      await loadDocuments();
    } catch { /* ignore */ }
    setIngesting(false);
  };

  const uploadFiles = async (files: File[]) => {
    if (!files.length) return;
    setUploading(true);
    const results: any[] = [];
    for (const f of files) {
      try {
        const fd = new FormData();
        fd.append("file", f);
        fd.append("collection", uploadCollection);
        fd.append("department", uploadDept);
        fd.append("accessScope", uploadScope);
        const res = await fetch("/api/knowledge/upload", { method: "POST", body: fd });
        const json = await res.json().catch(() => null);
        results.push({ filename: f.name, ok: res.ok && json?.ok === true, statusCode: res.status, ...(json ?? {}) });
      } catch (e: any) {
        results.push({ filename: f.name, ok: false, error: String(e?.message ?? e) });
      }
    }
    setUploadResults(results);
    setUploading(false);
    await Promise.all([load(), loadUploads(), loadJobs(), loadDocuments()]);
  };

  const runBackup = async () => {
    setBusyAction("backup");
    try {
      const res: any = await api("/api/knowledge/backup", { method: "POST", body: JSON.stringify({ action: "backup" }) });
      setMessage(res?.ok === false ? `Backup failed: ${res?.error ?? "failed"}` : `Backup created: ${res?.filePath ?? res?.data?.filePath ?? "ok"} (${res?.documents ?? res?.data?.documents ?? 0} docs, ${res?.vectors ?? res?.data?.vectors ?? 0} vectors)`);
      await loadBackups();
    } catch (e: any) { setMessage(`Backup failed: ${String(e?.message ?? e)}`); }
    setBusyAction(null);
  };

  const runRestore = async (filePath: string) => {
    setBusyAction("restore");
    try {
      const res: any = await api("/api/knowledge/backup", { method: "POST", body: JSON.stringify({ action: "restore", filePath }) });
      setMessage(res?.ok === false ? `Restore failed: ${res?.error ?? "failed"}` : `Restored ${res?.documents ?? res?.data?.documents ?? 0} documents, ${res?.vectors ?? res?.data?.vectors ?? 0} vectors`);
      await load();
    } catch (e: any) { setMessage(`Restore failed: ${String(e?.message ?? e)}`); }
    setBusyAction(null);
  };

  const retryJob = async (jobId: string) => {
    setBusyAction(`retry-${jobId}`);
    try {
      const res: any = await api("/api/knowledge/documents", { method: "POST", body: JSON.stringify({ action: "retry_job", jobId }) });
      setMessage(res?.ok === false ? `Retry failed: ${res?.error ?? "failed"}` : "Job retried");
      await Promise.all([loadJobs(), loadDocuments(), load()]);
    } catch (e: any) { setMessage(`Retry failed: ${String(e?.message ?? e)}`); }
    setBusyAction(null);
  };

  const tabs: { key: Tab; label: string }[] = [
    { key: "health", label: "Vector Health" },
    { key: "collections", label: "Collections" },
    { key: "uploads", label: "Upload Knowledge" },
    { key: "documents", label: "Documents" },
    { key: "search", label: "Search" },
    { key: "jobs", label: "Ingestion Jobs" },
    { key: "activity", label: "Retrieval Activity" },
    { key: "storage", label: "Storage" },
    { key: "permissions", label: "Permissions" },
    { key: "books", label: "Book Catalog" },
    { key: "communication", label: "Communication Intel" },
    { key: "trading", label: "Trading RAG" },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Knowledge Center <span className="text-muted-foreground">· Vector RAG</span></h1>
          <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
            Local-first vector database and semantic retrieval. Persistent SQLite vectors + FTS5 keyword index (Qdrant optional), local embeddings, permission-aware hybrid search with source citations. Transactional trading data never enters vector storage.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={ingestSample} disabled={ingesting}>{ingesting ? "Ingesting…" : "Ingest Sample"}</Button>
          <Button variant="outline" onClick={load}>Refresh</Button>
        </div>
      </div>

      {message && (
        <div className="rounded-md border px-3 py-2 text-xs">
          {message}
          <button className="ml-2 text-muted-foreground underline" onClick={() => setMessage(null)}>dismiss</button>
        </div>
      )}

      <div className="flex flex-wrap gap-1 border-b pb-2">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${tab === t.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "health" && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Vector Database</CardTitle></CardHeader>
              <CardContent className="space-y-1 text-xs">
                <div className="flex items-center justify-between"><span>Overall</span><StateBadge state={health?.state} /></div>
                <div className="flex items-center justify-between"><span>Backend</span><Badge variant="outline">{String(health?.backend ?? health?.vector?.provider ?? "UNKNOWN").toUpperCase()}</Badge></div>
                <div className="flex items-center justify-between"><span>Status</span><StateBadge state={health?.vector?.state} /></div>
                <div>Collection: {health?.vector?.collection ?? "—"}</div>
                <div>Dimensions: {health?.vector?.dimensions ?? "—"}</div>
                <div>Vectors: {health?.vector?.pointCount ?? 0}</div>
                <div>Index version: {health?.vector?.indexVersion ?? "—"}</div>
                <div>Embedding model: {health?.vector?.embeddingModel ?? "—"}</div>
                {health?.vector?.lastError && <div className="text-red-500 break-words">{health.vector.lastError}</div>}
                <div className="text-muted-foreground break-words">{health?.vector?.message}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Embedding Model</CardTitle></CardHeader>
              <CardContent className="space-y-1 text-xs">
                <div className="flex items-center justify-between"><span>Status</span><StateBadge state={health?.embedding?.state} /></div>
                <div>Provider: {health?.embedding?.provider ?? "—"}</div>
                <div>Model: {health?.embedding?.model ?? "—"}</div>
                <div>Version: {health?.embedding?.version ?? "—"}</div>
                <div>Dimension: {health?.embedding?.dimension ?? "—"}</div>
                <div>Fingerprint: <span className="font-mono break-all">{health?.embedding?.fingerprint ?? "—"}</span></div>
                <div className="text-muted-foreground break-words">{health?.embedding?.message}</div>
                <div className="pt-1">
                  <Button size="sm" variant="outline" disabled={busyAction === "reindex-all"} onClick={() => documentAction("reindex_all", { onlyStaleModel: true }, "Re-index stale embeddings")}>
                    {busyAction === "reindex-all" ? "Re-indexing…" : "Re-index stale models"}
                  </Button>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm">Keyword Index &amp; Storage</CardTitle></CardHeader>
              <CardContent className="space-y-1 text-xs">
                <div className="flex items-center justify-between"><span>FTS5 keyword index</span><StateBadge state={health?.keyword?.ok ? (health.keyword.inSync ? "ONLINE" : "DEGRADED") : "INDEX_ERROR"} /></div>
                <div>Keyword rows: {health?.keyword?.rows ?? "—"} · chunks: {health?.keyword?.chunks ?? "—"}</div>
                <div>Documents: {health?.documents ?? 0} · Chunks: {health?.chunks ?? 0}</div>
                <div>Index status: {Object.entries(health?.indexStatus || {}).map(([k, v]) => `${k}:${v}`).join(", ") || "—"}</div>
                <div>Failed jobs: {health?.ingestion?.failedJobs ?? 0} · recovered: {health?.ingestion?.recoveredOnCheck ?? 0}</div>
                <div>DB size: {fmtBytes(health?.storage?.dbFileBytes ?? storage?.dbFileBytes)}</div>
                <div>Approx indexed bytes: {fmtBytes(health?.storage?.approxBytes)}</div>
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Backup &amp; Restore</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={runBackup} disabled={busyAction === "backup"}>{busyAction === "backup" ? "Backing up…" : "Create Backup"}</Button>
                <span className="text-muted-foreground">Writes documents, chunks, vectors and collection metadata to a local JSON file.</span>
              </div>
              {backups.length === 0 && <p className="text-muted-foreground">No backups yet.</p>}
              {backups.map((b) => (
                <div key={b.path} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2">
                  <div>
                    <div className="font-mono">{b.name}</div>
                    <div className="text-muted-foreground">{b.createdAt} · {fmtBytes(b.size)}</div>
                  </div>
                  <Button size="sm" variant="outline" disabled={busyAction === "restore"} onClick={() => runRestore(b.path)}>Restore</Button>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "collections" && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(Array.isArray(collections) ? collections : []).map((c: any) => (
            <Card key={c.collection}>
              <CardContent className="p-3">
                <div className="text-[10px] text-muted-foreground">{c.collection}</div>
                <div className="text-sm font-semibold">{c.label}</div>
                <div className="mt-2 text-xs text-muted-foreground">
                  Documents: {c.documents} · Chunks: {c.chunks} · Vectors: {c.vectors ?? 0}
                </div>
              </CardContent>
            </Card>
          ))}
          <Card>
            <CardContent className="p-3 text-xs space-y-1">
              <div>Total documents: {status?.documents ?? 0}</div>
              <div>Total chunks: {status?.chunks ?? 0}</div>
              <div>Vector records: {status?.vectorRecords ?? 0}</div>
              <div>Failed jobs: {status?.failedJobs ?? 0}</div>
              <div className="flex items-center gap-1">Embedding: <StateBadge state={status?.embedding?.state} /> <span>{status?.embedding?.model ?? "none"} (dim {status?.embedding?.dimension ?? "—"})</span></div>
              <div className="flex items-center gap-1">Vector DB: <StateBadge state={status?.vector?.state} /> <span>{status?.vector?.provider ?? "—"} / {status?.vector?.collection ?? "none"}</span></div>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "uploads" && (
        <div className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Upload &amp; Ingest Documents</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="text-muted-foreground">Collection</span>
                  <select value={uploadCollection} onChange={(e) => setUploadCollection(e.target.value)} className="w-full rounded-md border bg-background px-2 py-1 text-xs">
                    {COLLECTIONS.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Department</span>
                  <select value={uploadDept} onChange={(e) => setUploadDept(e.target.value)} className="w-full rounded-md border bg-background px-2 py-1 text-xs">
                    {DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Access scope</span>
                  <select value={uploadScope} onChange={(e) => setUploadScope(e.target.value)} className="w-full rounded-md border bg-background px-2 py-1 text-xs">
                    <option value="OFFICE">Whole office</option>
                    <option value="DEPARTMENT">Department only</option>
                    <option value="OWNER">Owner only</option>
                  </select>
                </label>
              </div>
              <div className="space-y-1">
                <span className="text-muted-foreground">Supported: PDF, DOCX, XLSX, CSV, MD, TXT, HTML (max 50 MB each)</span>
                <input type="file" multiple accept={UPLOAD_ACCEPT} disabled={uploading}
                  onChange={(e) => { void uploadFiles(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
              </div>
              {uploading && <div className="text-amber-500">Uploading, extracting, chunking, embedding and indexing…</div>}
              {uploadResults.length > 0 && (
                <div className="space-y-2">
                  {uploadResults.map((r, i) => (
                    <div key={i} className="rounded-md border p-2 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{r.filename}</span>
                        <StateBadge state={r.ok ? (r.data?.status ?? "STORED") : (r.data?.status ?? r.code ?? "FAILED")} />
                      </div>
                      {r.ok ? (
                        <div className="text-muted-foreground">
                          {r.data?.documentId ? <span className="font-mono">doc {String(r.data.documentId).slice(0, 12)}</span> : null} · format {r.data?.extraction?.format ?? "—"} · pages {r.data?.extraction?.pages ?? "—"} · chunks {r.data?.chunks ?? 0} · vectors {r.data?.vectors ?? 0} · keywords {r.data?.keywords ?? 0}
                        </div>
                      ) : (
                        <div className="text-red-500">{r.code ?? "EXTRACTION_FAILED"}: {r.error}</div>
                      )}
                      {r.data?.documentId && (
                        <Button size="sm" variant="outline" onClick={() => { setTab("documents"); void loadDocuments(); void viewDocument(r.data.documentId); }}>Open document</Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Upload Jobs ({uploads.length})</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-[420px] overflow-y-auto">
              {uploads.length === 0 && <p className="text-xs text-muted-foreground">No uploads.</p>}
              {uploads.map((u: any) => (
                <div key={u.id} className="rounded-md border p-2 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{u.filename}</span>
                    <StateBadge state={u.status} />
                  </div>
                  <div className="text-muted-foreground">{u.uploadId} · {u.fileType} · {fmtBytes(u.fileSize)} · compliance: {u.complianceStatus}</div>
                  <div className="text-muted-foreground">docs: {u.generatedDocCount} · processing job: {u.processingJobId ?? "—"}</div>
                  {u.error && <div className="text-red-500 break-words">{u.error}</div>}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "documents" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busyAction === "reindex-all"} onClick={() => documentAction("reindex_all", { onlyStaleModel: true }, "Re-index stale embeddings")}>Re-index stale models</Button>
            <Button size="sm" variant="outline" disabled={busyAction === "reindex-all"} onClick={() => documentAction("reindex_all", {}, "Re-index all documents")}>Re-index all</Button>
          </div>
          {docDetail && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center justify-between gap-2">
                  <span>Source preview: {docDetail.title}</span>
                  <Button size="sm" variant="outline" onClick={() => setDocDetail(null)}>Close</Button>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="text-muted-foreground">
                  {docDetail.collection} · dept {docDetail.department} · scope {docDetail.accessScope} · v{docDetail.version} · {docDetail.validationStatus} · {docDetail.trustLevel}
                </div>
                <div className="text-muted-foreground">
                  Source: {docDetail.sourceFile ?? docDetail.sourceUrl ?? "—"} · pages {docDetail.pageCount} · chunks {docDetail.chunks?.length ?? 0} · embedding {docDetail.embeddingModel || "none"}@v{docDetail.embeddingVersion || "—"} (dim {docDetail.embeddingDim})
                </div>
                <div className="max-h-64 overflow-y-auto space-y-2">
                  {(docDetail.chunks ?? []).map((c: any) => (
                    <div key={c.id} className="rounded-md border p-2">
                      <div className="text-muted-foreground">
                        chunk#{c.chunkNo}{c.pageNo != null ? ` · page ${c.pageNo}` : ""}{c.section ? ` · ${c.section}` : ""} · tokens ~{c.tokenCount} · hash <span className="font-mono">{String(c.contentHash).slice(0, 12)}</span>
                      </div>
                      <div className="whitespace-pre-wrap">{c.content}</div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Indexed Documents</CardTitle></CardHeader>
            <CardContent className="space-y-2 max-h-[520px] overflow-y-auto">
              {documents.length === 0 && <p className="text-xs text-muted-foreground">No documents indexed.</p>}
              {documents.map((d: any) => (
                <div key={d.id} className="rounded-md border p-2 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{d.title}</span>
                    <div className="flex items-center gap-1">
                      <StateBadge state={d.indexStatus} />
                      <Badge variant="outline" className={d.validationStatus === "VERIFIED" ? "text-emerald-500" : "text-amber-500"}>{d.validationStatus}</Badge>
                    </div>
                  </div>
                  <div className="text-muted-foreground">
                    {d.collection} · v{d.version} · {d.chunkCount} chunks · dept {d.department} · scope {d.accessScope} · {d.trustLevel}
                  </div>
                  <div className="text-muted-foreground">
                    source: {d.sourceFile ?? d.sourceUrl ?? "—"} · pages {d.pageCount} · embedding {d.embeddingModel || "none"}@v{d.embeddingVersion || "—"} (dim {d.embeddingDim}) · keyword {String(d.keywordIndexed)}
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button size="sm" variant="outline" onClick={() => viewDocument(d.id)}>Preview source</Button>
                    <Button size="sm" variant="outline" disabled={busyAction === `reindex-${d.id}`} onClick={() => documentAction("reindex", { id: d.id, title: d.title }, `Re-index "${d.title.slice(0, 24)}"`)}>Re-index</Button>
                    <Button size="sm" variant="outline" className="text-red-500" disabled={busyAction === `delete-${d.id}`} onClick={() => documentAction("delete", { id: d.id, title: d.title }, `Delete "${d.title.slice(0, 24)}"`)}>Delete</Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === "search" && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Input value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Ask a natural-language question…" className="max-w-md" />
            <select value={searchMode} onChange={(e) => setSearchMode(e.target.value)} className="rounded-md border bg-background px-2 py-1 text-xs">
              <option value="hybrid">Hybrid (semantic + keyword)</option>
              <option value="keyword">Keyword (BM25)</option>
              <option value="semantic">Semantic (vector)</option>
            </select>
            <select value={agentRole} onChange={(e) => setAgentRole(e.target.value)} className="rounded-md border bg-background px-2 py-1 text-xs">
              <option value="">Owner view (all permitted)</option>
              {AGENT_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <select value={filterDept} onChange={(e) => setFilterDept(e.target.value)} className="rounded-md border bg-background px-2 py-1 text-xs">
              <option value="">Any department</option>
              {DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <Input value={similarityThreshold} onChange={(e) => setSimilarityThreshold(e.target.value)} placeholder="Min similarity (0-1)" className="max-w-[140px]" />
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" checked={rerank} onChange={(e) => setRerank(e.target.checked)} /> Rerank
            </label>
            <Button onClick={runSearch}>Search</Button>
          </div>
          {searchMeta && (
            <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
              <span>principal: {searchMeta.principal}</span>
              <span>backend: {searchMeta.vectorProvider}</span>
              <span>embedding: {searchMeta.embeddingModel || "—"}</span>
              <span>semantic: {String(searchMeta.semanticUsed)} · keyword: {String(searchMeta.keywordUsed)} · rerank: {String(searchMeta.rerankUsed)}</span>
              <span>denied by permission: {searchMeta.deniedByPermission}</span>
              <span>{searchMeta.latencyMs} ms</span>
              {(searchMeta.warnings ?? []).map((w: string, i: number) => <Badge key={i} variant="outline" className="text-amber-500">{w}</Badge>)}
            </div>
          )}
          <div className="space-y-2">
            {searchResults.length === 0 && <p className="text-xs text-muted-foreground">No results.</p>}
            {searchResults.map((r: any, i: number) => (
              <Card key={i}>
                <CardContent className="p-3 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{r.title}</span>
                    <div className="flex items-center gap-1">
                      <Badge variant="outline">score {r.score}</Badge>
                      <Badge variant="outline">sem {r.semanticScore} · kw {r.keywordScore}</Badge>
                      <Button size="sm" variant="outline" onClick={() => viewDocument(r.documentId)}>Open source</Button>
                    </div>
                  </div>
                  <div className="text-muted-foreground">{r.citation}</div>
                  <div className="text-muted-foreground">
                    {r.collection} · dept {r.department} · scope {r.accessScope} · {r.trustLevel}{r.pageNo != null ? ` · page ${r.pageNo}` : ""} · chunk #{r.chunkNo}{r.sourceFile ? ` · file ${r.sourceFile}` : ""}
                  </div>
                  <div className="line-clamp-3 whitespace-pre-wrap">{r.content}</div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {tab === "jobs" && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Ingestion Jobs</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-[520px] overflow-y-auto">
            {jobs.length === 0 && <p className="text-xs text-muted-foreground">No jobs.</p>}
            {jobs.map((j: any) => (
              <div key={j.id} className="rounded-md border p-2 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-mono">{j.id.slice(0, 8)} · {j.collection}{j.sourceFile ? ` · ${j.sourceFile}` : ""}</div>
                  <StateBadge state={j.status} />
                </div>
                <div className="text-muted-foreground">stage {j.stage} · progress {j.progress ?? 0}% · attempts {j.attempts ?? 1} · in {j.recordsIn} stored {j.recordsStored} dup {j.duplicates} failed {j.failed}</div>
                <div className="h-1.5 w-full overflow-hidden rounded bg-muted">
                  <div className={`h-full ${j.status === "FAILED" ? "bg-red-500" : j.status === "COMPLETED" ? "bg-emerald-500" : "bg-amber-500"}`} style={{ width: `${Math.max(0, Math.min(100, j.progress ?? 0))}%` }} />
                </div>
                {j.error && <div className="text-rose-500 break-words">{j.error}</div>}
                {j.documentId && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => viewDocument(j.documentId)}>Open document</Button>
                    {j.status === "FAILED" && <Button size="sm" variant="outline" disabled={busyAction === `retry-${j.id}`} onClick={() => retryJob(j.id)}>Retry (re-index)</Button>}
                  </div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {tab === "activity" && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Agent Retrieval Activity</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-[520px] overflow-y-auto">
            {activity.length === 0 && <p className="text-xs text-muted-foreground">No retrieval activity yet.</p>}
            {activity.map((a: any) => {
              let citationCount = 0;
              try { citationCount = JSON.parse(a.citationsJson || "[]").length; } catch { /* ignore */ }
              let warnings: string[] = [];
              try { warnings = JSON.parse(a.warningsJson || "[]"); } catch { /* ignore */ }
              return (
                <div key={a.id} className="rounded-md border p-2 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{a.agentRole} · {a.mode}</span>
                    <span className="text-muted-foreground">{a.resultCount} results · top {a.topScore} · {citationCount} citations · {a.latencyMs ?? 0} ms</span>
                  </div>
                  <div className="text-muted-foreground break-words">{a.query}</div>
                  {warnings.length > 0 && <div className="text-amber-500">{warnings.join(" | ")}</div>}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {tab === "storage" && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Storage &amp; Resources</CardTitle></CardHeader>
          <CardContent className="text-xs space-y-1">
            {storage ? (
              <>
                <div>Documents: {storage.documents} · Chunks: {storage.chunks} · Vectors: {storage.vectors ?? 0}</div>
                <div>Document chars: {storage.documentChars} · Chunk chars: {storage.chunkChars}</div>
                <div>Embedding chars: {storage.embeddingChars} · Vector chars: {storage.vectorChars ?? 0}</div>
                <div>Approx indexed bytes: {fmtBytes(storage.approxBytes)}</div>
                <div>SQLite database file: {fmtBytes(storage.dbFileBytes)}</div>
                <div>Keyword index: {storage.keyword?.rows ?? "—"} rows · in sync: {String(storage.keyword?.inSync)}</div>
              </>
            ) : <p className="text-muted-foreground">Loading…</p>}
          </CardContent>
        </Card>
      )}

      {tab === "permissions" && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Knowledge Permissions (collection access per agent)</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-[520px] overflow-y-auto">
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

      {tab === "books" && (
        <div className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Initial Trading Book Catalog</CardTitle></CardHeader>
            <CardContent className="text-xs space-y-1">
              {bookStats ? (
                <>
                  <div>Total books: {bookStats.total} · Indexed: {bookStats.indexed}</div>
                  <div>By status: {Object.entries(bookStats.byStatus || {}).map(([k, v]) => `${k}:${v}`).join(", ")}</div>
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

      {tab === "communication" && (
        <div className="space-y-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Communication Intelligence Stats</CardTitle></CardHeader>
            <CardContent className="text-xs space-y-1">
              {commStats ? (
                <>
                  <div>Total retrievals: {commStats.total} · Cache hits: {commStats.cacheHits} · Avg latency: {commStats.avgLatencyMs}ms</div>
                  <div>By agent: {Object.entries(commStats.byAgent || {}).map(([k, v]) => `${k}:${v}`).join(", ")}</div>
                  <div>By category: {Object.entries(commStats.byCategory || {}).map(([k, v]) => `${k}:${v}`).join(", ")}</div>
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
                  <div>Layers: {Object.entries(tradingStats.layers || {}).map(([k, v]) => `${k}:${v}`).join(", ")}</div>
                  <div>Evidence: {Object.entries(tradingStats.evidence || {}).map(([k, v]) => `${k}:${v}`).join(", ")}</div>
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
    </div>
  );
}
