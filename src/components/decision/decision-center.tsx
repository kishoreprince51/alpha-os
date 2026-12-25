"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/components/alpha/shared";

export function DecisionCenter() {
  const [status, setStatus] = React.useState<any>(null);
  const [metrics, setMetrics] = React.useState<any>(null);
  const [history, setHistory] = React.useState<any[]>([]);

  const load = React.useCallback(async () => {
    try {
      const [s, m, h] = await Promise.all([
        api("/api/decision/status"),
        api("/api/decision/metrics"),
        api("/api/decision/history"),
      ]);
      setStatus(s);
      setMetrics(m);
      setHistory(h.records ?? []);
    } catch { /* ignore */ }
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void load(); }); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  const testDecision = async () => {
    try { await api("/api/decision/evaluate", { method: "POST", body: JSON.stringify({ decision_type: "test", question: "ADIE health test", context: {} }) }); await load(); } catch { /* ignore */ }
  };

  const stateColor = (s: string) => s === "READY" || s === "RUNNING" ? "text-emerald-500" : s === "NOT_INSTALLED" ? "text-slate-400" : "text-rose-500";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Decision Intelligence <span className="text-muted-foreground">· ADIE</span></h1>
          <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
            Alpha Decision Intelligence Engine. Local-only. Jev removed as operational dependency. Rizzo Flow via configured endpoint.
          </p>
        </div>
        <Button onClick={testDecision}>Test Decision</Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Service Status</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-xs">
            <div className="flex items-center gap-2">
              <Badge variant="outline" className={stateColor(status?.health?.state)}>{status?.health?.state ?? "—"}</Badge>
              <span>{status?.health?.message ?? ""}</span>
            </div>
            <div>Model: {status?.health?.model ?? "—"}</div>
            <div>Version: {status?.health?.version ?? "—"}</div>
            <div>Storage path: {status?.health?.storagePath || "(not set)"}</div>
            <div>Enabled: {status?.config?.enabled ? "yes" : "no"}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Metrics</CardTitle></CardHeader>
          <CardContent className="space-y-1 text-xs">
            <div>Total decisions: {metrics?.total ?? 0}</div>
            <div>Abstentions: {metrics?.abstain ?? 0} ({((metrics?.abstainRate ?? 0) * 100).toFixed(0)}%)</div>
            <div>Validated: {metrics?.validated ?? 0}</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Decision History</CardTitle></CardHeader>
        <CardContent className="space-y-2 max-h-80 overflow-y-auto">
          {history.length === 0 && <p className="text-xs text-muted-foreground">No decisions yet.</p>}
          {history.map((h: any) => (
            <div key={h.id} className="rounded-md border p-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium">{h.decisionType}</span>
                <Badge variant="outline" className={h.decision === "ABSTAIN" ? "text-rose-500" : "text-emerald-500"}>{h.decision}</Badge>
              </div>
              <div className="mt-1 text-[10px] text-muted-foreground">{new Date(h.createdAt).toLocaleString()} · {h.modelName} · conf {(h.confidenceScore * 100).toFixed(0)}%</div>
              {h.reasoningSummary && <div className="mt-1 text-[10px]">{h.reasoningSummary.slice(0, 160)}</div>}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
