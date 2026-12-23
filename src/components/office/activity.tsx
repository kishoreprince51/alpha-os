"use client";

/**
 * LIVE ACTIVITY — the office conversation timeline. Every entry is a real
 * saved event: committee messages (with evidence), agent tasks, noticeboard
 * posts and telegram deliveries. Meetings can be replayed in full.
 */
import * as React from "react";
import { motion, AnimatePresence } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { api, EASE_OUT } from "@/components/alpha/shared";
import { cn } from "@/lib/utils";
import type { ActivityItem } from "@/lib/office/roster";

const KIND_ICON: Record<string, string> = {
  MESSAGE: "❝", TASK: "◆", POST: "▣", TELEGRAM: "➤", MEETING: "◉",
};
const KIND_LABEL: Record<string, string> = {
  MESSAGE: "Meeting message", TASK: "Agent task", POST: "Noticeboard", TELEGRAM: "Telegram", MEETING: "Meeting",
};

function timeAgo(ts: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(ts).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export function ActivityFeed({
  items, onOpenMeeting, dense = false,
}: {
  items: ActivityItem[];
  onOpenMeeting?: (sessionId: string) => void;
  dense?: boolean;
}) {
  if (!items.length) {
    return (
      <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        The office is quiet — no recorded activity yet. The CEO publishes briefings and
        meetings automatically on the schedule; nothing is shown here that did not actually happen.
      </div>
    );
  }
  return (
    <div className="relative space-y-2.5">
      <div className="absolute bottom-2 left-[7px] top-2 w-px bg-border/70" />
      <AnimatePresence initial={false}>
        {items.slice(0, dense ? 14 : 40).map((it, i) => (
          <motion.div
            key={it.id ?? `${it.ts}-${i}-${it.title}`}
            layout
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3, ease: EASE_OUT }}
            className="relative pl-7"
          >
            <span className="absolute left-0 top-1.5 flex h-3.5 w-3.5 items-center justify-center rounded-full border bg-card text-[8px]">
              {KIND_ICON[it.kind] ?? "•"}
            </span>
            <div className={cn(
              "rounded-lg border bg-card/55 px-3 py-2 backdrop-blur-sm",
              it.kind === "MESSAGE" && "border-primary/25",
            )}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground">
                {it.agentName && <span className="font-semibold text-foreground/85">{it.agentName}</span>}
                <span className="uppercase tracking-wider">{KIND_LABEL[it.kind] ?? it.kind}</span>
                {it.phase && <Badge variant="outline" className="h-4 px-1 text-[8px]">{it.phase}</Badge>}
                {it.verdict && <Badge variant="outline" className="h-4 px-1 text-[8px]">{it.verdict}</Badge>}
                <span className="num ml-auto">{new Date(it.ts).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })} IST · {timeAgo(it.ts)}</span>
              </div>
              <MessageText text={it.text} />
              {it.sessionId && onOpenMeeting && (
                <button className="mt-1 text-[10px] font-medium text-primary/80 hover:underline" onClick={() => onOpenMeeting(it.sessionId!)}>
                  Open full meeting transcript →
                </button>
              )}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/** Full message text with a tidy "show more" for long research notes. */
function MessageText({ text }: { text: string }) {
  const [open, setOpen] = React.useState(false);
  const long = text.length > 300;
  return (
    <div>
      <p className={cn("mt-0.5 whitespace-pre-wrap text-[12px] leading-relaxed text-foreground/85", !open && long && "line-clamp-4")}>
        {text}
      </p>
      {long && (
        <button className="mt-0.5 text-[10px] font-medium text-primary/70 hover:underline" onClick={() => setOpen((v) => !v)}>
          {open ? "show less" : "show more"}
        </button>
      )}
    </div>
  );
}

/** Full meeting replay — transcript with phases, verdicts and evidence. */
export function MeetingTranscript({ sessionId, onBack }: { sessionId: string; onBack?: () => void }) {
  const [data, setData] = React.useState<any>(null);
  const [err, setErr] = React.useState<string | null>(null);

  React.useEffect(() => {
    queueMicrotask(() => { setData(null); setErr(null); });
    api(`/api/committee/${sessionId}`)
      .then((d: any) => setData(d.session ?? d))
      .catch((e) => setErr(String(e.message ?? e)));
  }, [sessionId]);

  if (err) return <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400">{err}</div>;
  if (!data) return <div className="p-4 text-sm text-muted-foreground">Loading transcript…</div>;

  const messages = data.messages ?? [];
  const phases = ["ANALYSIS", "DEBATE", "RISK", "AUDIT", "DECISION"];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {onBack && (
          <button onClick={onBack} className="rounded-md border px-2 py-1 text-xs hover:bg-accent">← All meetings</button>
        )}
        <h3 className="text-sm font-semibold">{data.title ?? data.symbol ?? "Committee meeting"}</h3>
        <Badge variant="outline" className="text-[9px]">{data.meetingType ?? "REVIEW"}</Badge>
        <Badge variant="outline" className="text-[9px]">{data.mode}</Badge>
        {data.decision && (
          <Badge className={cn("text-[9px] font-bold",
            data.decision === "BUY" ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/40" :
            data.decision === "SELL" ? "bg-red-500/15 text-red-400 border-red-500/40" :
            "bg-amber-500/15 text-amber-400 border-amber-500/40")}>
            {data.decision}
          </Badge>
        )}
        <span className="num ml-auto text-[10px] text-muted-foreground">
          {new Date(data.startedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} IST
          {data.durationMs ? ` · ${(data.durationMs / 1000).toFixed(0)}s` : ""}
          {data.triggeredBy === "CEO" ? " · convened autonomously" : ""}
        </span>
      </div>

      {data.status === "RUNNING" && (
        <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-primary">
          <span className="relative flex h-2 w-2">
            <span className="absolute h-full w-full animate-alpha-ping rounded-full bg-primary opacity-60" />
            <span className="relative h-2 w-2 rounded-full bg-primary" />
          </span>
          Meeting in progress — transcript streams live below.
        </div>
      )}

      {phases.map((phase) => {
        const msgs = messages.filter((m: any) => m.phase === phase);
        if (!msgs.length) return null;
        return (
          <div key={phase}>
            <div className="mb-1.5 mt-3 text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground/70">{phase}</div>
            <div className="space-y-1.5">
              {msgs.map((m: any) => (
                <div key={m.id} className="rounded-lg border bg-card/55 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-semibold" style={{ color: m.agentRole === "MASTER_MANAGER" ? "#f59e0b" : undefined }}>{m.agentName}</span>
                    {m.verdict && (
                      <Badge variant="outline" className={cn("h-4 px-1 text-[8px]",
                        ["BULLISH", "SUPPORT", "ALLOWED"].includes(m.verdict) ? "border-emerald-500/40 text-emerald-500" :
                        ["BEARISH", "CHALLENGE", "VETO", "BLOCKED"].includes(m.verdict) ? "border-red-500/40 text-red-400" : "")}>
                        {m.verdict}
                      </Badge>
                    )}
                    {m.confidence != null && <span className="num text-[9px] text-muted-foreground">conf {m.confidence.toFixed(2)}</span>}
                    {m.roundNo > 0 && <Badge variant="outline" className="h-4 px-1 text-[8px]">round {m.roundNo}</Badge>}
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-foreground/85">{m.content}</p>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
