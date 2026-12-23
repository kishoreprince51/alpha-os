"use client";

/**
 * WORKFLOWS ROOM (Operations) — the durable task queue, made visible.
 * Every autonomous action the company takes is a checkpointed workflow;
 * this room shows the live queue, per-workflow step audit and the
 * dead-letter inbox with explicit requeue.
 */
import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, EASE_OUT } from "@/components/alpha/shared";
import { motion } from "motion/react";

type WfRow = {
  id: string; kind: string; status: string; idemKey: string | null; trigger: string;
  currentStep: string | null; stepsDone: number; stepsTotal: number; attempt: number;
  error: string | null; createdAt: string; finishedAt: string | null;
};
type Detail = {
  workflow: { id: string; kind: string; status: string; attempt: number; maxResumes: number; error: string | null; createdAt: string };
  steps: Array<{ seq: number; name: string; status: string; attempt: number; maxAttempts: number; error: string | null; finishedAt: string | null }>;
  events: Array<{ ts: string; type: string; detail: string }>;
};

const STATUS_COLOR: Record<string, string> = {
  PENDING: "text-slate-400", RUNNING: "text-amber-400", COMPLETED: "text-emerald-400",
  FAILED: "text-red-400", CANCELLED: "text-slate-500", DEAD_LETTERED: "text-red-500",
};

export function Workflows() {
  const [rows, setRows] = React.useState<WfRow[] | null>(null);
  const [stats, setStats] = React.useState<any>(null);
  const [dead, setDead] = React.useState<any[]>([]);
  const [open, setOpen] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<Detail | null>(null);
  const [busy, setBusy] = React.useState(false);

  const refresh = React.useCallback(() => {
    api("/api/workflows?limit=40").then((d: any) => {
      setRows(d.workflows); setStats(d.stats); setDead(d.deadLetters ?? []);
    }).catch(() => setRows([]));
  }, []);
  React.useEffect(() => {
    refresh();
    const t = setInterval(refresh, 8000);
    return () => clearInterval(t);
  }, [refresh]);

  React.useEffect(() => {
    if (!open) { queueMicrotask(() => setDetail(null)); return; }
    api(`/api/workflows/${open}`).then((d: any) => setDetail(d)).catch(() => setDetail(null));
  }, [open, rows?.length]);

  async function requeue(id: string) {
    setBusy(true);
    try {
      await api(`/api/workflows/${id}/retry`, { method: "POST" });
      refresh();
    } catch (e: any) { alert(`Requeue failed: ${e.message}`); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-3">
      {stats && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {[
            ["Pending", stats.pending], ["Running", stats.running],
            ["Failed (24h)", stats.failedToday], ["Dead letters", stats.deadLetters],
          ].map(([l, v]) => (
            <div key={String(l)} className="rounded-lg border bg-card/60 px-3 py-2">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{l}</div>
              <div className="text-lg font-semibold">{String(v)}</div>
            </div>
          ))}
          <div className="rounded-lg border bg-card/60 px-3 py-2">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Last completed</div>
            <div className="text-xs mt-1">{stats.lastCompletedAt ? new Date(stats.lastCompletedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }) : "—"}</div>
          </div>
        </div>
      )}

      <div className="rounded-lg border bg-card/60 overflow-hidden">
        <div className="border-b bg-muted/30 px-3 py-2 text-xs font-semibold">Workflow queue (durable, checkpointed, idempotent)</div>
        <div className="max-h-72 overflow-y-auto">
          {(rows ?? []).map((w) => (
            <div key={w.id} className="border-b last:border-0">
              <button onClick={() => setOpen(open === w.id ? null : w.id)}
                className="w-full px-3 py-2 flex items-center gap-2 text-left hover:bg-muted/20">
                <span className={`text-[10px] font-bold w-24 shrink-0 ${STATUS_COLOR[w.status] ?? ""}`}>{w.status}</span>
                <span className="text-xs font-mono w-40 shrink-0 truncate">{w.kind}</span>
                <span className="text-[10px] text-muted-foreground flex-1 truncate">
                  {w.currentStep ? `→ ${w.currentStep}` : w.idemKey ?? ""}
                </span>
                <span className="text-[10px] text-muted-foreground">{w.stepsDone}/{w.stepsTotal} steps</span>
              </button>
              {open === w.id && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}
                  transition={{ duration: 0.25, ease: EASE_OUT }} className="bg-black/20 px-4 py-3 space-y-2">
                  {detail ? (
                    <>
                      <div className="text-[10px] text-muted-foreground">
                        id {detail.workflow.id} · trigger/attempt/resumes {detail.workflow.attempt}/{detail.workflow.maxResumes}
                        {detail.workflow.error && <span className="text-red-400"> · {detail.workflow.error}</span>}
                      </div>
                      <div className="space-y-1">
                        {detail.steps.map((s) => (
                          <div key={s.seq} className="flex items-center gap-2 text-[11px]">
                            <span className={`w-20 font-mono ${STATUS_COLOR[s.status] ?? ""}`}>{s.status}</span>
                            <span className="w-32 font-medium">{s.name}</span>
                            <span className="text-muted-foreground">try {s.attempt}/{s.maxAttempts}{s.error ? ` · ${s.error.slice(0, 80)}` : ""}</span>
                          </div>
                        ))}
                      </div>
                      <div className="border-t pt-2 max-h-40 overflow-y-auto space-y-0.5">
                        {detail.events.slice(-12).reverse().map((e, i) => (
                          <div key={i} className="text-[10px] text-muted-foreground">
                            <span className="font-mono text-slate-500">{new Date(e.ts).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })}</span>{" "}
                            <span className="font-semibold">{e.type}</span> {e.detail.slice(0, 100)}
                          </div>
                        ))}
                      </div>
                      {["FAILED", "DEAD_LETTERED"].includes(detail.workflow.status) && (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => requeue(detail.workflow.id)}>
                          Requeue (audited recovery)
                        </Button>
                      )}
                    </>
                  ) : <div className="text-xs text-muted-foreground">Loading audit trail…</div>}
                </motion.div>
              )}
            </div>
          ))}
          {rows && rows.length === 0 && <div className="px-3 py-6 text-center text-xs text-muted-foreground">No workflows yet — the office has not acted since Stage 3.</div>}
        </div>
      </div>

      <div className="rounded-lg border bg-card/60 overflow-hidden">
        <div className="border-b bg-muted/30 px-3 py-2 text-xs font-semibold">Dead-letter inbox (exhausted retries — never silently discarded)</div>
        {dead.length === 0 ? (
          <div className="px-3 py-4 text-xs text-muted-foreground">Empty. All workflows completed within their retry budgets.</div>
        ) : dead.map((d) => (
          <div key={d.id} className="border-b last:border-0 px-3 py-2 flex items-start gap-2">
            <Badge variant="outline" className="text-[9px] text-red-400 shrink-0">{d.kind}</Badge>
            <div className="flex-1 min-w-0">
              <div className="text-[11px] truncate">{d.reason}</div>
              <div className="text-[10px] text-muted-foreground">{new Date(d.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}{d.resolution ? ` · ${d.resolution}` : ""}</div>
            </div>
            {!d.resolution && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => requeue(d.refId)}>Requeue</Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
