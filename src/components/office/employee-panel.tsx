"use client";

/**
 * Employee panel — click an employee to see who they are, their CURRENT real
 * task, their latest messages and recent task history. Everything shown is
 * queried from the database at open time.
 */
import * as React from "react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/components/alpha/shared";
import { ROSTER_BY_ROLE, STATE_META, DEPARTMENTS, type DeptKey } from "@/lib/office/roster";

export function EmployeePanel({
  role, open, onClose, onOpenMeeting, onViewDept,
}: {
  role: string | null;
  open: boolean;
  onClose: () => void;
  onOpenMeeting: (sessionId: string) => void;
  onViewDept: (dept: DeptKey) => void;
}) {
  const [detail, setDetail] = React.useState<any>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const entry = role ? ROSTER_BY_ROLE[role] : null;

  React.useEffect(() => {
    if (!open || !role) return;
    queueMicrotask(() => { setDetail(null); setErr(null); });
    api(`/api/office/agent/${role}`)
      .then((d: any) => setDetail(d))
      .catch((e) => setErr(String(e.message ?? e)));
  }, [open, role]);

  if (!entry) return null;
  const state = detail ? STATE_META[(detail as any).state] ?? STATE_META.IDLE : null;
  // live state comes from the office feed via detail.task/messages inference
  const liveState = detail?.tasks?.[0]?.status === "RUNNING" ? STATE_META.ANALYSING : null;

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border text-lg font-bold"
              style={{ background: `${entry.accent}22`, borderColor: `${entry.accent}55`, color: entry.accent }}>
              {entry.name[0]}
            </div>
            <div>
              <SheetTitle className="text-left">{entry.name}</SheetTitle>
              <SheetDescription className="text-left">{entry.title}</SheetDescription>
            </div>
          </div>
        </SheetHeader>

        {err && <p className="mt-4 text-sm text-red-500">{err}</p>}
        {!detail && !err && <p className="mt-4 text-sm text-muted-foreground">Loading employee file…</p>}

        {detail && (
          <div className="mt-4 space-y-5 text-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline" className="text-[10px]">{DEPARTMENTS[entry.dept as DeptKey].label}</Badge>
              {detail.profile?.weight != null && (
                <Badge variant="outline" className="text-[10px]">Committee weight {detail.profile.weight}</Badge>
              )}
              {detail.stats?.hitRate != null && (
                <Badge variant="outline" className="text-[10px]">
                  Prediction hit-rate {(detail.stats.hitRate * 100).toFixed(0)}% ({detail.stats.resolvedPredictions} resolved)
                </Badge>
              )}
            </div>

            {detail.profile?.description && (
              <p className="text-muted-foreground">{detail.profile.description}</p>
            )}

            {/* current / recent tasks */}
            <section>
              <h4 className="mb-2 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Tasks</h4>
              {detail.tasks?.length ? (
                <ul className="space-y-1.5">
                  {detail.tasks.slice(0, 6).map((t: any) => (
                    <li key={t.id} className="flex items-start gap-2 rounded-md border bg-card/50 px-2.5 py-1.5">
                      <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${t.status === "RUNNING" ? "bg-amber-400" : t.status === "FAILED" ? "bg-red-500" : "bg-emerald-500"}`} />
                      <div className="min-w-0">
                        <p className="truncate text-[13px]">{t.title}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {t.kind} · {t.status} · {new Date(t.startedAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })} IST
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">No tasks recorded yet — this employee has not been delegated work since the office opened.</p>
              )}
            </section>

            {/* latest real messages */}
            <section>
              <h4 className="mb-2 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Latest statements (meetings)</h4>
              {detail.messages?.length ? (
                <ul className="space-y-2">
                  {detail.messages.slice(0, 6).map((m: any, i: number) => (
                    <li key={i} className="rounded-md border bg-card/50 px-2.5 py-2">
                      <button className="w-full text-left" onClick={() => m.sessionId && onOpenMeeting(m.sessionId)}>
                        <div className="mb-1 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                          <Badge variant="outline" className="h-4 px-1 text-[8px]">{m.phase}</Badge>
                          {m.verdict && <Badge variant="outline" className="h-4 px-1 text-[8px]">{m.verdict}</Badge>}
                          <span className="num">{new Date(m.ts).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                          <span className="ml-auto text-primary/70 hover:underline">view meeting →</span>
                        </div>
                        <p className="line-clamp-4 text-[12px] leading-relaxed text-foreground/85">{m.content}</p>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">Has not spoken in a recorded meeting yet.</p>
              )}
            </section>

            <Button variant="outline" size="sm" className="w-full" onClick={() => onViewDept(entry.dept)}>
              Open {DEPARTMENTS[entry.dept as DeptKey].label} department
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
