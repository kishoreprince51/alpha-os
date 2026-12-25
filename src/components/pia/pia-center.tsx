"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/components/alpha/shared";

export function PiaCenter() {
  const [status, setStatus] = React.useState<any>(null);
  const [coordinating, setCoordinating] = React.useState(false);

  const load = React.useCallback(async () => {
    try { setStatus(await api("/api/pia/status")); } catch { /* ignore */ }
  }, []);
  React.useEffect(() => { queueMicrotask(() => { void load(); }); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  const coordinate = async () => {
    setCoordinating(true);
    try { await api("/api/pia/coordinate", { method: "POST" }); await load(); } catch { /* ignore */ }
    setCoordinating(false);
  };

  const k = status?.kpis;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Pipeline Intelligence Agent <span className="text-muted-foreground">· PIA</span></h1>
          <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
            Central operational intelligence for Alpha OS pipelines. Reports to Boss. Governed by Ollie. Uses real backend data.
          </p>
        </div>
        <Button onClick={coordinate} disabled={coordinating}>{coordinating ? "Coordinating…" : "Coordinate Pipeline"}</Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Pipeline completion", value: k ? `${(k.pipeline.completionRate * 100).toFixed(0)}%` : "—" },
          { label: "Pipeline failure rate", value: k ? `${(k.pipeline.failureRate * 100).toFixed(0)}%` : "—" },
          { label: "Evidence verified", value: k ? `${(k.evidence.verificationRate * 100).toFixed(0)}%` : "—" },
          { label: "Suggestions implemented", value: k ? `${k.suggestions.implemented}/${k.suggestions.total}` : "—" },
        ].map((c) => (
          <Card key={c.label}><CardContent className="p-3"><div className="text-[10px] text-muted-foreground">{c.label}</div><div className="text-lg font-bold">{c.value}</div></CardContent></Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Recent Pipeline Runs</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-60 overflow-y-auto">
            {(status?.recentRuns ?? []).length === 0 && <p className="text-xs text-muted-foreground">No runs yet.</p>}
            {(status?.recentRuns ?? []).map((r: any) => (
              <div key={r.id} className="rounded-md border p-2 text-xs flex items-center justify-between">
                <span className="font-mono">{r.id.slice(0, 8)}</span>
                <Badge variant="outline" className={r.status === "COMPLETED" ? "text-emerald-500" : r.status === "FAILED" ? "text-rose-500" : "text-amber-500"}>{r.status}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Recent Suggestions</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-60 overflow-y-auto">
            {(status?.recentSuggestions ?? []).length === 0 && <p className="text-xs text-muted-foreground">No suggestions yet.</p>}
            {(status?.recentSuggestions ?? []).map((s: any) => (
              <div key={s.id} className="rounded-md border p-2 text-xs flex items-center justify-between">
                <span>{s.title}</span>
                <Badge variant="outline" className={s.status === "APPROVED" || s.status === "IMPLEMENTED" ? "text-emerald-500" : "text-amber-500"}>{s.status}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Registries</CardTitle></CardHeader>
        <CardContent className="text-xs space-y-1">
          <div>Strategies: {k?.registries.strategies ?? 0} (approved {k?.registries.approvedStrategies ?? 0})</div>
          <div>Indicators: {k?.registries.indicators ?? 0}</div>
          <div>Evidence verified: {k?.evidence.verified ?? 0}/{k?.evidence.total ?? 0}</div>
        </CardContent>
      </Card>
    </div>
  );
}
