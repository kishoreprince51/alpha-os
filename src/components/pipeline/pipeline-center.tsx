"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/components/alpha/shared";
import { NautilusSimulationPanel } from "@/components/pipeline/nautilus-simulation-panel";
import { StrategyValidationDashboard } from "@/components/validation/strategy-validation-dashboard";

export function PipelineCenter() {
  const [runs, setRuns] = React.useState<any[]>([]);
  const [evidence, setEvidence] = React.useState<any[]>([]);
  const [registries, setRegistries] = React.useState<any>({ strategies: [], indicators: [] });
  const [running, setRunning] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const [r, e, reg] = await Promise.all([
        api("/api/pipeline/runs"),
        api("/api/pipeline/evidence"),
        api("/api/pipeline/registries"),
      ]);
      setRuns(r.runs ?? []);
      setEvidence(e.records ?? []);
      setRegistries(reg ?? { strategies: [], indicators: [] });
    } catch { /* ignore */ }
  }, []);

  React.useEffect(() => { queueMicrotask(() => { void load(); }); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]);

  const runPipeline = async () => {
    setRunning(true);
    try { await api("/api/pipeline/runs", { method: "POST", body: JSON.stringify({ trigger: "MANUAL" }) }); await load(); }
    catch { /* ignore */ }
    setRunning(false);
  };

  const stateColor = (s: string) => s === "COMPLETED" || s === "VERIFIED" || s === "APPROVED" ? "text-emerald-500" : s === "FAILED" || s === "REJECTED" ? "text-rose-500" : "text-amber-500";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Pipeline Center <span className="text-muted-foreground">· Research to Deployment</span></h1>
          <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
            Durable, event-driven research pipeline. Every status comes from real backend records.
          </p>
        </div>
        <Button onClick={runPipeline} disabled={running}>{running ? "Running…" : "Run Pipeline"}</Button>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Pipeline Runs</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-80 overflow-y-auto">
            {runs.length === 0 && <p className="text-xs text-muted-foreground">No runs yet.</p>}
            {runs.map((r) => (
              <div key={r.id} className="rounded-md border p-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono">{r.id.slice(0, 8)}</span>
                  <Badge variant="outline" className={stateColor(r.status)}>{r.status}</Badge>
                </div>
                <div className="mt-1 text-[10px] text-muted-foreground">{new Date(r.createdAt).toLocaleString()} · {r.trigger}</div>
                <div className="mt-1 space-y-1">
                  {(r.stages ?? []).map((s: any) => (
                    <div key={s.id} className="flex items-center justify-between text-[10px]">
                      <span>{s.name}</span>
                      <span className={stateColor(s.status)}>{s.status}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Evidence Records</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-80 overflow-y-auto">
            {evidence.length === 0 && <p className="text-xs text-muted-foreground">No evidence yet.</p>}
            {evidence.map((e) => (
              <div key={e.id} className="rounded-md border p-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-medium">{e.claim}</span>
                  <Badge variant="outline" className={stateColor(e.state)}>{e.state}</Badge>
                </div>
                <div className="mt-1 text-[10px] text-muted-foreground">{e.sourceType} · {e.source}</div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Strategy Registry</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-60 overflow-y-auto">
            {(registries.strategies ?? []).length === 0 && <p className="text-xs text-muted-foreground">No strategies.</p>}
            {(registries.strategies ?? []).map((s: any) => (
              <div key={s.id} className="rounded-md border p-2 text-xs flex items-center justify-between">
                <span>{s.code} · {s.name} v{s.version}</span>
                <Badge variant="outline" className={stateColor(s.status)}>{s.status}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Indicator Registry</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-60 overflow-y-auto">
            {(registries.indicators ?? []).length === 0 && <p className="text-xs text-muted-foreground">No indicators.</p>}
            {(registries.indicators ?? []).map((i: any) => (
              <div key={i.id} className="rounded-md border p-2 text-xs flex items-center justify-between">
                <span>{i.code} · {i.name} v{i.version}</span>
                <Badge variant="outline" className={stateColor(i.status)}>{i.status}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <NautilusSimulationPanel />
      <StrategyValidationDashboard />
    </div>
  );
}
