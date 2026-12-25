"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, fmt, Loading, NoticeBox, SectionTitle } from "./shared";
import { RefreshCw, Shield, Database, Activity, AlertTriangle, Download, Upload, Lock, Server, BarChart3, MessageSquare, Cpu, GitBranch } from "lucide-react";

const TABS = [
  { key: "overview", label: "Overview", icon: Activity },
  { key: "integrity", label: "Financial Integrity", icon: Shield },
  { key: "marketdata", label: "Market Data Quality", icon: Database },
  { key: "incidents", label: "Incidents", icon: AlertTriangle },
  { key: "evaluation", label: "AI Evaluation", icon: BarChart3 },
  { key: "export", label: "Data Export/Import", icon: Download },
  { key: "feedback", label: "Product Feedback", icon: MessageSquare },
  { key: "cost", label: "Cost & Resources", icon: Cpu },
  { key: "release", label: "Release History", icon: GitBranch },
];

export function OperationsCenter() {
  const [tab, setTab] = React.useState("overview");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Integrity state
  const [integrityData, setIntegrityData] = React.useState<any>(null);
  const [integrityLoading, setIntegrityLoading] = React.useState(false);

  // Market data quality state
  const [mdqData, setMdqData] = React.useState<any>(null);
  const [mdqLoading, setMdqLoading] = React.useState(false);

  // Incidents state
  const [incidentsData, setIncidentsData] = React.useState<any>(null);
  const [incidentsLoading, setIncidentsLoading] = React.useState(false);

  // Evaluation state
  const [evalData, setEvalData] = React.useState<any>(null);
  const [evalLoading, setEvalLoading] = React.useState(false);

  // Export state
  const [exportEntity, setExportEntity] = React.useState("trades");
  const [exportFormat, setExportFormat] = React.useState("json");
  const [exportLoading, setExportLoading] = React.useState(false);
  const [exportResult, setExportResult] = React.useState<any>(null);

  // Feedback state
  const [feedbackData, setFeedbackData] = React.useState<any>(null);
  const [feedbackLoading, setFeedbackLoading] = React.useState(false);
  const [feedbackTitle, setFeedbackTitle] = React.useState("");
  const [feedbackDesc, setFeedbackDesc] = React.useState("");
  const [feedbackCategory, setFeedbackCategory] = React.useState("BUG");
  const [feedbackPriority, setFeedbackPriority] = React.useState("MEDIUM");

  // Cost state
  const [costData, setCostData] = React.useState<any>(null);
  const [costLoading, setCostLoading] = React.useState(false);

  // Release state
  const [releaseData, setReleaseData] = React.useState<any>(null);
  const [releaseLoading, setReleaseLoading] = React.useState(false);

  const loadIntegrity = React.useCallback(async () => {
    setIntegrityLoading(true);
    try {
      const d = await api("/api/ops/integrity");
      setIntegrityData(d);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setIntegrityLoading(false);
    }
  }, []);

  const loadMdq = React.useCallback(async () => {
    setMdqLoading(true);
    try {
      const d = await api("/api/ops/market-data-quality");
      setMdqData(d);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setMdqLoading(false);
    }
  }, []);

  const loadIncidents = React.useCallback(async () => {
    setIncidentsLoading(true);
    try {
      const d = await api("/api/ops/incidents");
      setIncidentsData(d);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setIncidentsLoading(false);
    }
  }, []);

  const loadEval = React.useCallback(async () => {
    setEvalLoading(true);
    try {
      const d = await api("/api/ops/evaluation");
      setEvalData(d);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setEvalLoading(false);
    }
  }, []);

  const loadFeedback = React.useCallback(async () => {
    setFeedbackLoading(true);
    try {
      const d = await api("/api/ops/feedback");
      setFeedbackData(d);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setFeedbackLoading(false);
    }
  }, []);

  const loadCost = React.useCallback(async () => {
    setCostLoading(true);
    try {
      const d = await api("/api/ops/cost");
      setCostData(d);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setCostLoading(false);
    }
  }, []);

  const loadRelease = React.useCallback(async () => {
    setReleaseLoading(true);
    try {
      const d = await api("/api/ops/release");
      setReleaseData(d);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setReleaseLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      if (tab === "integrity" && !integrityData) void loadIntegrity();
      if (tab === "marketdata" && !mdqData) void loadMdq();
      if (tab === "incidents" && !incidentsData) void loadIncidents();
      if (tab === "evaluation" && !evalData) void loadEval();
      if (tab === "feedback" && !feedbackData) void loadFeedback();
      if (tab === "cost" && !costData) void loadCost();
      if (tab === "release" && !releaseData) void loadRelease();
    }, 0);
    return () => clearTimeout(timer);
  }, [tab, integrityData, mdqData, incidentsData, evalData, loadIntegrity, loadMdq, loadIncidents, loadEval]);

  const handleExport = async () => {
    setExportLoading(true);
    setExportResult(null);
    try {
      const d = await api(`/api/ops/export?entity=${exportEntity}&format=${exportFormat}`);
      setExportResult(d);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setExportLoading(false);
    }
  };

  const submitFeedback = async () => {
    if (!feedbackTitle.trim()) return;
    try {
      await api("/api/ops/feedback", { method: "POST", body: JSON.stringify({ action: "submit", title: feedbackTitle, description: feedbackDesc, category: feedbackCategory, priority: feedbackPriority }) });
      setFeedbackTitle("");
      setFeedbackDesc("");
      void loadFeedback();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    }
  };

  const statusColor = (status: string) => {
    if (status === "PASS" || status === "UP") return "text-emerald-600 dark:text-emerald-400";
    if (status === "FAIL" || status === "DOWN") return "text-rose-600 dark:text-rose-400";
    if (status === "WARN" || status === "DEGRADED") return "text-amber-600 dark:text-amber-400";
    return "text-muted-foreground";
  };

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Operations Center"
        eyebrow="PHASE 8 · CONTINUOUS OPERATIONS"
        subtitle="Financial integrity monitoring, market-data quality, incident tracking, AI evaluation, and data portability. All metrics come from actual backend checks."
        right={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="text-[10px] font-bold tracking-widest border-violet-400/50 bg-violet-400/10 text-violet-600 dark:text-violet-300">
              PHASE 8
            </Badge>
          </div>
        }
      />

      {error && <NoticeBox kind="warn"><b>{error}</b></NoticeBox>}

      {/* Tab bar */}
      <div className="flex flex-wrap gap-1 rounded-lg border p-1">
        {TABS.map((t) => (
          <Button
            key={t.key}
            size="sm"
            variant={tab === t.key ? "default" : "ghost"}
            className="h-8 text-xs gap-1.5"
            onClick={() => setTab(t.key)}
          >
            <t.icon className="h-3.5 w-3.5" />
            {t.label}
          </Button>
        ))}
      </div>

      {/* Overview tab */}
      {tab === "overview" && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Financial Integrity</CardTitle></CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground">Duplicate transactions, ledger completeness, balance reconciliation, position validity, capital limits, charge completeness.</p>
              <Button size="sm" variant="outline" className="mt-3 h-8 text-xs" onClick={() => { setTab("integrity"); void loadIntegrity(); }}>
                Run Checks
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Market Data Quality</CardTitle></CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground">Stale prices, invalid OHLC, duplicate bars, data gaps, source labeling, future timestamps, OHLC consistency.</p>
              <Button size="sm" variant="outline" className="mt-3 h-8 text-xs" onClick={() => { setTab("marketdata"); void loadMdq(); }}>
                Run Checks
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Incident Center</CardTitle></CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground">Security, financial, market-data, backup, outage, agent, scheduler, and resource incidents from audit trail.</p>
              <Button size="sm" variant="outline" className="mt-3 h-8 text-xs" onClick={() => { setTab("incidents"); void loadIncidents(); }}>
                View Incidents
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">AI Evaluation</CardTitle></CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground">Agent performance metrics, benchmark results, task success rates, failure rates from learning module.</p>
              <Button size="sm" variant="outline" className="mt-3 h-8 text-xs" onClick={() => { setTab("evaluation"); void loadEval(); }}>
                View Results
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Data Export/Import</CardTitle></CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground">Export trades, ledger, positions, strategies, scanner definitions, backtest runs, reports, audit log, watchlist, agent tasks. CSV with formula-injection protection.</p>
              <Button size="sm" variant="outline" className="mt-3 h-8 text-xs" onClick={() => setTab("export")}>
                Export Data
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">System Health</CardTitle></CardHeader>
            <CardContent>
              <p className="text-xs text-muted-foreground">Full health check with database, Prisma, FTS, knowledge, LLM, CEO, Telegram, scheduler, market data, engine, risk components.</p>
              <Button size="sm" variant="outline" className="mt-3 h-8 text-xs" onClick={() => window.open("/api/health", "_blank")}>
                Open Health API
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Integrity tab */}
      {tab === "integrity" && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between">
              Financial Integrity Checks
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={loadIntegrity} disabled={integrityLoading}>
                <RefreshCw className={`h-3.5 w-3.5 mr-1 ${integrityLoading ? "animate-spin" : ""}`} />
                {integrityLoading ? "Running..." : "Re-run"}
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {integrityLoading && !integrityData && <Loading rows={4} />}
            {integrityData && (
              <>
                <div className="text-xs text-muted-foreground mb-3">
                  {integrityData.summary} · checked {fmt.time(integrityData.checkedAt)}
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Check</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Detail</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(integrityData.checks ?? []).map((c: any, i: number) => (
                      <TableRow key={i}>
                        <TableCell className="text-xs font-medium">{c.name}</TableCell>
                        <TableCell>
                          <span className={`text-xs font-bold ${statusColor(c.status)}`}>{c.status}</span>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{c.detail}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Market data quality tab */}
      {tab === "marketdata" && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between">
              Market Data Quality Checks
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={loadMdq} disabled={mdqLoading}>
                <RefreshCw className={`h-3.5 w-3.5 mr-1 ${mdqLoading ? "animate-spin" : ""}`} />
                {mdqLoading ? "Running..." : "Re-run"}
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {mdqLoading && !mdqData && <Loading rows={4} />}
            {mdqData && (
              <>
                <div className="text-xs text-muted-foreground mb-3">
                  {mdqData.summary} · checked {fmt.time(mdqData.checkedAt)}
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Check</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Detail</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(mdqData.checks ?? []).map((c: any, i: number) => (
                      <TableRow key={i}>
                        <TableCell className="text-xs font-medium">{c.name}</TableCell>
                        <TableCell>
                          <span className={`text-xs font-bold ${statusColor(c.status)}`}>{c.status}</span>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{c.detail}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Incidents tab */}
      {tab === "incidents" && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between">
              Incident Center
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={loadIncidents} disabled={incidentsLoading}>
                <RefreshCw className={`h-3.5 w-3.5 mr-1 ${incidentsLoading ? "animate-spin" : ""}`} />
                {incidentsLoading ? "Loading..." : "Refresh"}
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {incidentsLoading && !incidentsData && <Loading rows={4} />}
            {incidentsData && (
              <>
                <div className="text-xs text-muted-foreground mb-3">
                  {incidentsData.total} incidents · {incidentsData.summary?.open ?? 0} open · {incidentsData.summary?.critical ?? 0} critical · {incidentsData.summary?.high ?? 0} high
                </div>
                {(incidentsData.incidents ?? []).length === 0 ? (
                  <div className="text-xs text-muted-foreground py-4">No incidents recorded in audit trail.</div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Time</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead>Severity</TableHead>
                        <TableHead>Title</TableHead>
                        <TableHead>Detail</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(incidentsData.incidents ?? []).slice(0, 50).map((inc: any) => (
                        <TableRow key={inc.id}>
                          <TableCell className="text-[11px] text-muted-foreground whitespace-nowrap">{fmt.time(inc.createdAt)}</TableCell>
                          <TableCell className="text-xs">{inc.category}</TableCell>
                          <TableCell>
                            <span className={`text-xs font-bold ${statusColor(inc.severity === "CRITICAL" || inc.severity === "HIGH" ? "FAIL" : inc.severity === "MEDIUM" ? "WARN" : "PASS")}`}>
                              {inc.severity}
                            </span>
                          </TableCell>
                          <TableCell className="text-xs font-medium">{inc.title}</TableCell>
                          <TableCell className="text-xs text-muted-foreground max-w-[300px] truncate">{inc.description}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Evaluation tab */}
      {tab === "evaluation" && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between">
              AI Evaluation Results
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={loadEval} disabled={evalLoading}>
                <RefreshCw className={`h-3.5 w-3.5 mr-1 ${evalLoading ? "animate-spin" : ""}`} />
                {evalLoading ? "Loading..." : "Refresh"}
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {evalLoading && !evalData && <Loading rows={4} />}
            {evalData && (
              <>
                <div className="text-xs text-muted-foreground mb-3">
                  {evalData.summary?.totalEvaluations ?? 0} evaluations · {evalData.summary?.totalAgents ?? 0} agents · {evalData.summary?.totalTasks ?? 0} tasks
                </div>
                {(evalData.agentPerformance ?? []).length > 0 && (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Agent</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                        <TableHead className="text-right">Completed</TableHead>
                        <TableHead className="text-right">Failed</TableHead>
                        <TableHead className="text-right">Success Rate</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {evalData.agentPerformance.map((a: any) => (
                        <TableRow key={a.agentId}>
                          <TableCell className="text-xs font-medium">{a.agentId}</TableCell>
                          <TableCell className="text-right tabular-nums text-xs">{a.total}</TableCell>
                          <TableCell className="text-right tabular-nums text-xs text-emerald-600">{a.completed}</TableCell>
                          <TableCell className="text-right tabular-nums text-xs text-rose-600">{a.failed}</TableCell>
                          <TableCell className="text-right tabular-nums text-xs">{(a.successRate * 100).toFixed(1)}%</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
                {(evalData.evaluations ?? []).length > 0 && (
                  <div className="mt-4">
                    <div className="text-xs font-semibold mb-2">Model Evaluations</div>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Agent</TableHead>
                          <TableHead>Benchmark</TableHead>
                          <TableHead className="text-right">Score</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Run At</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(evalData.evaluations ?? []).slice(0, 20).map((e: any) => (
                          <TableRow key={e.id}>
                            <TableCell className="text-xs">{e.agentId}</TableCell>
                            <TableCell className="text-xs">{e.benchmarkName} v{e.benchmarkVersion}</TableCell>
                            <TableCell className="text-right tabular-nums text-xs">{(e.overallScore * 100).toFixed(1)}%</TableCell>
                            <TableCell>
                              <span className={`text-xs font-bold ${e.passed ? "text-emerald-600" : "text-rose-600"}`}>
                                {e.passed ? "PASS" : "FAIL"}
                              </span>
                            </TableCell>
                            <TableCell className="text-[11px] text-muted-foreground">{fmt.time(e.runAt)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
                {(evalData.agentPerformance ?? []).length === 0 && (evalData.evaluations ?? []).length === 0 && (
                  <div className="text-xs text-muted-foreground py-4">No evaluation data available yet. Run benchmarks to generate results.</div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Feedback tab */}
      {tab === "feedback" && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Product Feedback</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <div className="text-[10px] text-muted-foreground mb-1">Title</div>
                <input value={feedbackTitle} onChange={(e) => setFeedbackTitle(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm" placeholder="Feedback title" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="text-[10px] text-muted-foreground mb-1">Category</div>
                  <select value={feedbackCategory} onChange={(e) => setFeedbackCategory(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                    {"BUG,FEATURE,AI_OUTPUT,FINANCIAL,WORKFLOW,PERFORMANCE,OTHER".split(",").map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground mb-1">Priority</div>
                  <select value={feedbackPriority} onChange={(e) => setFeedbackPriority(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                    {"CRITICAL,HIGH,MEDIUM,LOW".split(",").map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted-foreground mb-1">Description</div>
              <textarea value={feedbackDesc} onChange={(e) => setFeedbackDesc(e.target.value)} className="w-full rounded-md border bg-background px-2 py-1 text-sm min-h-[60px]" placeholder="Describe the issue or suggestion..." />
            </div>
            <Button onClick={submitFeedback} disabled={!feedbackTitle.trim()}>Submit Feedback</Button>

            {feedbackLoading && !feedbackData && <Loading rows={4} />}
            {feedbackData && (
              <>
                <div className="text-xs text-muted-foreground">{feedbackData.total} items · {feedbackData.summary?.new ?? 0} new · {feedbackData.summary?.inProgress ?? 0} in progress · {feedbackData.summary?.resolved ?? 0} resolved</div>
                {(feedbackData.items ?? []).length > 0 && (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Title</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead>Priority</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(feedbackData.items ?? []).slice(0, 30).map((f: any) => (
                        <TableRow key={f.id}>
                          <TableCell className="text-xs font-medium">{f.title}</TableCell>
                          <TableCell className="text-xs">{f.category}</TableCell>
                          <TableCell className="text-xs">{f.priority}</TableCell>
                          <TableCell className="text-xs">{f.status}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Cost tab */}
      {tab === "cost" && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between">
              Cost & Resource Monitor
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={loadCost} disabled={costLoading}>
                <RefreshCw className={`h-3.5 w-3.5 mr-1 ${costLoading ? "animate-spin" : ""}`} />
                {costLoading ? "Loading..." : "Refresh"}
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {costLoading && !costData && <Loading rows={4} />}
            {costData && (
              <>
                <div className="text-xs text-muted-foreground mb-3">{costData.summary} · {costData.checkedAt ? fmt.time(costData.checkedAt) : ""}</div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Metric</TableHead>
                      <TableHead>Value</TableHead>
                      <TableHead>Unit</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(costData.metrics ?? []).map((m: any, i: number) => (
                      <TableRow key={i}>
                        <TableCell className="text-xs font-medium">{m.name}</TableCell>
                        <TableCell className="text-xs tabular-nums">{m.value}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{m.unit}</TableCell>
                        <TableCell>
                          <span className={`text-xs font-bold ${m.status === "OK" ? "text-emerald-600" : m.status === "WARN" ? "text-amber-600" : m.status === "CRITICAL" ? "text-rose-600" : "text-muted-foreground"}`}>
                            {m.status}
                          </span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <div className="mt-3 text-xs text-muted-foreground">
                  Cost policy: No mandatory paid AI or market data. Local Ollama preferred. Unknown costs reported as unknown.
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Release tab */}
      {tab === "release" && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center justify-between">
              Release & Version History
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={loadRelease} disabled={releaseLoading}>
                <RefreshCw className={`h-3.5 w-3.5 mr-1 ${releaseLoading ? "animate-spin" : ""}`} />
                {releaseLoading ? "Loading..." : "Refresh"}
              </Button>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {releaseLoading && !releaseData && <Loading rows={4} />}
            {releaseData && (
              <>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 mb-4">
                  {Object.entries(releaseData.version ?? {}).map(([k, v]) => (
                    <div key={k} className="rounded border p-2">
                      <div className="text-[10px] text-muted-foreground uppercase">{k}</div>
                      <div className="text-xs font-medium">{String(v)}</div>
                    </div>
                  ))}
                </div>
                <div className="text-xs text-muted-foreground mb-2">System: Node {releaseData.system?.nodeVersion} · {releaseData.system?.platform} · uptime {releaseData.system?.uptime}s</div>
                {(releaseData.releaseHistory ?? []).length > 0 && (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Time</TableHead>
                        <TableHead>Action</TableHead>
                        <TableHead>Summary</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(releaseData.releaseHistory ?? []).map((r: any) => (
                        <TableRow key={r.id}>
                          <TableCell className="text-[11px] text-muted-foreground">{fmt.time(r.ts)}</TableCell>
                          <TableCell className="text-xs">{r.action}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{r.summary}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
                {(releaseData.knownIssues ?? []).length > 0 && (
                  <div className="mt-3">
                    <div className="text-xs font-semibold mb-1">Known Issues</div>
                    <ul className="text-xs text-muted-foreground list-disc pl-4">
                      {(releaseData.knownIssues ?? []).map((issue: string, i: number) => <li key={i}>{issue}</li>)}
                    </ul>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Export tab */}
      {tab === "export" && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Data Export / Import</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-end gap-2">
              <div>
                <div className="text-[10px] text-muted-foreground mb-1">Entity</div>
                <select
                  value={exportEntity}
                  onChange={(e) => setExportEntity(e.target.value)}
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                >
                  {["trades", "ledger", "positions", "strategies", "scanner_definitions", "backtest_runs", "research_reports", "knowledge_documents", "audit_log", "watchlist", "agent_tasks"].map((e) => (
                    <option key={e} value={e}>{e.replace(/_/g, " ")}</option>
                  ))}
                </select>
              </div>
              <div>
                <div className="text-[10px] text-muted-foreground mb-1">Format</div>
                <select
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value)}
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                >
                  <option value="json">JSON</option>
                  <option value="csv">CSV (formula-safe)</option>
                </select>
              </div>
              <Button onClick={handleExport} disabled={exportLoading}>
                <Download className="h-3.5 w-3.5 mr-1" />
                {exportLoading ? "Exporting..." : "Export"}
              </Button>
            </div>

            {exportResult && (
              <div className="rounded-lg border p-3">
                <div className="text-xs text-muted-foreground mb-2">
                  Exported {exportResult.manifest?.recordCount ?? 0} records · {exportResult.manifest?.entity} · {exportResult.manifest?.format} · checksum {exportResult.manifest?.checksum}
                </div>
                {exportFormat === "json" && (
                  <pre className="max-h-64 overflow-auto text-[10px] font-mono bg-muted/30 p-2 rounded">
                    {JSON.stringify(exportResult.data?.slice(0, 5) ?? [], null, 2)}
                    {(exportResult.data?.length ?? 0) > 5 && `\n... and ${exportResult.data.length - 5} more records`}
                  </pre>
                )}
              </div>
            )}

            <NoticeBox>
              <b>Data portability:</b> Exports include schema version and checksum for integrity verification. CSV exports include formula-injection protection. Imports are validated in dry-run mode before writing. All exports require owner authentication.
            </NoticeBox>
          </CardContent>
        </Card>
      )}
    </div>
  );
}