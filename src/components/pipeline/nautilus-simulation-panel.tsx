"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/components/alpha/shared";

type Health = {
  engine_available: boolean;
  python_version: string | null;
  nautilus_version: string | null;
  active_job_count: number;
  completed_job_count: number;
  failed_job_count: number;
  invalid_result_count: number;
  rejected_job_count: number;
  cancelled_job_count: number;
  avg_duration_ms: number | null;
  disk_usage_mb: number | null;
};

const stateTone = (s: string) =>
  s === "COMPLETED" ? "text-emerald-500" : s === "FAILED" || s === "REJECTED" || s === "INVALID_RESULT" ? "text-rose-500" : "text-amber-500";

/** NautilusTrader experiment section inside the Strategy Validation Pipeline UI.
 *  SIMULATION — NOT LIVE TRADING. No live execution controls exist here. */
export function NautilusSimulationPanel() {
  const [health, setHealth] = React.useState<Health | null>(null);
  const [comparison, setComparison] = React.useState<any>(null);
  const [jobId, setJobId] = React.useState("ui-sim-001");
  const [capital, setCapital] = React.useState("100000");
  const [busy, setBusy] = React.useState(false);
  const [response, setResponse] = React.useState<any>(null);
  const [error, setError] = React.useState<string | null>(null);

  const loadHealth = React.useCallback(async () => {
    try {
      const res = await api("/api/simulation/nautilus");
      setHealth(res.health ?? null);
      setComparison(res.comparison ?? null);
    } catch {
      setHealth(null);
    }
  }, []);

  React.useEffect(() => { queueMicrotask(() => { void loadHealth(); }) }, [loadHealth]);

  const runSimulation = async () => {
    setBusy(true);
    setError(null);
    setResponse(null);
    try {
      const res = await api("/api/simulation/nautilus", {
        method: "POST",
        body: JSON.stringify({ action: "submit", preset: "TEST_ONLY_SMA_CROSS", jobId, initialCapital: Number(capital) }),
      });
      setResponse(res);
      await loadHealth();
    } catch (e: any) {
      setError(String(e?.message ?? e));
      await loadHealth();
    }
    setBusy(false);
  };

  const result = response?.result;
  const validation = response?.validation;
  const status = response?.state ?? (error ? "FAILED" : null);

  return (
    <Card className="border-dashed">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm">NautilusTrader experiment</CardTitle>
          <Badge variant="outline" className="border-amber-500/60 font-mono text-[10px] text-amber-500">
            SIMULATION — NOT LIVE TRADING
          </Badge>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Isolated simulation engine (WSL2 Python, no broker access). Results are independently verified by Alpha OS before they appear here.
          A positive result never promotes a strategy; progression stays with the existing pipeline.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <div className="rounded-md border p-2">
            <div className="text-[10px] text-muted-foreground">Engine status</div>
            <div className={health?.engine_available ? "text-emerald-500" : "text-rose-500"}>
              {health ? (health.engine_available ? "Available" : "Unavailable") : "Checking…"}
            </div>
          </div>
          <div className="rounded-md border p-2">
            <div className="text-[10px] text-muted-foreground">Python / Nautilus</div>
            <div className="font-mono text-[11px]">
              {health?.python_version ?? "—"} / {health?.nautilus_version ?? "—"}
            </div>
          </div>
          <div className="rounded-md border p-2">
            <div className="text-[10px] text-muted-foreground">Jobs (done / failed / invalid)</div>
            <div className="font-mono text-[11px]">
              {health ? `${health.completed_job_count} / ${health.failed_job_count} / ${health.invalid_result_count}` : "—"}
            </div>
          </div>
          <div className="rounded-md border p-2">
            <div className="text-[10px] text-muted-foreground">Avg duration / disk</div>
            <div className="font-mono text-[11px]">
              {health?.avg_duration_ms != null ? `${health.avg_duration_ms} ms` : "—"} / {health?.disk_usage_mb != null ? `${health.disk_usage_mb} MB` : "—"}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">Job ID</span>
            <input
              value={jobId}
              onChange={(e) => setJobId(e.target.value)}
              className="h-8 w-44 rounded-md border bg-background px-2 font-mono text-xs"
              pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,79}"
            />
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">Simulation capital (INR, max 100000)</span>
            <input
              value={capital}
              onChange={(e) => setCapital(e.target.value)}
              inputMode="numeric"
              className="h-8 w-36 rounded-md border bg-background px-2 font-mono text-xs"
            />
          </label>
          <Button size="sm" onClick={runSimulation} disabled={busy || !health?.engine_available}>
            {busy ? "Running simulation…" : "Run TEST_ONLY simulation"}
          </Button>
          <span className="text-[10px] text-muted-foreground">Dataset: synthetic TEST_ONLY fixture · EQUITY · SMA 20/50 · 1D</span>
        </div>

        {error && <p className="text-xs text-rose-500">{error}</p>}

        {status && (
          <div className="space-y-2 rounded-md border p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">Job {response?.jobId ?? jobId}</span>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className={stateTone(status)}>{status}</Badge>
                {validation && (
                  <Badge variant="outline" className={validation.valid ? "text-emerald-500" : "text-rose-500"}>
                    {validation.valid ? "Result verified" : "Result rejected"}
                  </Badge>
                )}
              </div>
            </div>
            {result ? (
              <>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-4">
                  {[
                    ["Engine", `${result.engine?.name} ${result.engine?.version}`],
                    ["Strategy", `${result.strategy_id} v${result.strategy_version}`],
                    ["Dataset", `${result.dataset?.instrument} · ${result.dataset?.classification}`],
                    ["Source", result.dataset?.source],
                    ["Period", `${result.dataset?.start} → ${result.dataset?.end}`],
                    ["Initial capital", `₹${Number(result.initial_capital).toLocaleString("en-IN")}`],
                    ["Net P&L", `₹${Number(result.net_pnl).toLocaleString("en-IN")}`],
                    ["Drawdown", `₹${Number(result.max_drawdown).toLocaleString("en-IN")} (${result.max_drawdown_pct}%)`],
                    ["Fees", `₹${Number(result.total_fees).toLocaleString("en-IN")}`],
                    ["Trades / orders", `${result.trade_count} / ${result.order_count}`],
                    ["Run ID", String(result.run_id).slice(0, 8)],
                    ["Config hash", String(result.config_hash).slice(0, 8)],
                  ].map(([k, v]) => (
                    <div key={String(k)}>
                      <dt className="text-[10px] text-muted-foreground">{k}</dt>
                      <dd className="truncate font-mono text-[11px]" title={String(v)}>{String(v ?? "—")}</dd>
                    </div>
                  ))}
                </dl>
                {Array.isArray(validation?.warnings) && validation.warnings.length > 0 && (
                  <p className="text-[11px] text-amber-500">Data-quality warnings: {validation.warnings.join("; ")}</p>
                )}
                {Array.isArray(validation?.errors) && validation.errors.length > 0 && (
                  <p className="text-[11px] text-rose-500">Validation failures: {validation.errors.slice(0, 5).join("; ")}</p>
                )}
                <p className="text-[10px] text-muted-foreground">
                  Stage recommendation: simulation {response?.stageDecision?.passed ? "passed its own checks" : "did not pass"} — {response?.stageDecision?.progression ?? "awaiting existing pipeline review"}.
                </p>
              </>
            ) : (
              <p className="text-[11px] text-rose-500">
                {(response?.errors ?? [error ?? "Simulation did not produce a validated result"]).join("; ")}
              </p>
            )}
          </div>
        )}

        {comparison && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold">Existing Alpha engine vs NautilusTrader</h3>
              <span className="text-[10px] text-muted-foreground">same TEST_ONLY dataset · differences documented, not forced</span>
            </div>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-[11px]">
                <thead className="bg-muted/40 text-left text-[10px] text-muted-foreground">
                  <tr>
                    <th className="px-2 py-1.5">Metric</th>
                    <th className="px-2 py-1.5">Alpha OS</th>
                    <th className="px-2 py-1.5">NautilusTrader</th>
                    <th className="px-2 py-1.5">Why they differ</th>
                  </tr>
                </thead>
                <tbody>
                  {(comparison.comparison?.rows ?? []).map((row: any) => (
                    <tr key={row.metric} className="border-t align-top">
                      <td className="px-2 py-1.5 font-medium">{row.metric}</td>
                      <td className="px-2 py-1.5 font-mono">{String(row.alpha ?? "—")}</td>
                      <td className="px-2 py-1.5 font-mono">{String(row.nautilus ?? "—")}</td>
                      <td className="px-2 py-1.5 text-muted-foreground">{row.explanation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
