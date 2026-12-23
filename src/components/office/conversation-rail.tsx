"use client";

/**
 * LIVE CONVERSATION RAIL — the persistent right-hand panel of the office view.
 * Everything shown is a real saved backend event: full committee messages with
 * phase/verdict/evidence, agent tasks, noticeboard posts and telegram
 * deliveries. Typing indicators appear only while an LLM call is actually in
 * flight; the current meeting speaker is highlighted; names are clickable.
 */
import * as React from "react";
import { motion, AnimatePresence } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { api, EASE_OUT } from "@/components/alpha/shared";
import { cn } from "@/lib/utils";
import { ROSTER_BY_ROLE, STATE_META, type ActivityItem } from "@/lib/office/roster";

const PHASE_TONE: Record<string, string> = {
  ANALYSIS: "border-sky-500/40 text-sky-400",
  DEBATE: "border-violet-500/40 text-violet-400",
  RISK: "border-amber-500/40 text-amber-400",
  AUDIT: "border-fuchsia-500/40 text-fuchsia-400",
  DECISION: "border-emerald-500/40 text-emerald-400",
};
const KIND_ICON: Record<string, string> = { TASK: "◆", POST: "▣", TELEGRAM: "➤", MEETING: "◉" };

function istTime(ts: string) {
  return new Date(ts).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
}

function MessageRow({ it, live, onPickAgent, onOpenMeeting }: {
  it: ActivityItem; live: boolean; onPickAgent: (r: string) => void; onOpenMeeting: (id: string) => void;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const accent = it.agentRole ? ROSTER_BY_ROLE[it.agentRole]?.accent : undefined;
  const long = it.text.length > 240;
  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: EASE_OUT }}
      className={cn(
        "rounded-lg border bg-card/55 px-2.5 py-1.5",
        live ? "border-primary/35" : "border-border/60",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <button
          className="flex items-center gap-1 text-[11px] font-semibold text-foreground/90 hover:underline"
          onClick={() => it.agentRole && onPickAgent(it.agentRole)}
        >
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: accent ?? "#94a3b8" }} />
          {it.agentName ?? "System"}
        </button>
        {it.phase && <Badge variant="outline" className={cn("h-4 px-1 text-[8px]", PHASE_TONE[it.phase] ?? "")}>{it.phase}</Badge>}
        {it.verdict && (
          <Badge variant="outline" className={cn("h-4 px-1 text-[8px]",
            ["BULLISH", "SUPPORT", "ALLOWED"].includes(it.verdict) ? "border-emerald-500/40 text-emerald-500" :
            ["BEARISH", "CHALLENGE", "VETO", "BLOCKED"].includes(it.verdict) ? "border-red-500/40 text-red-400" : "")}>
            {it.verdict}
          </Badge>
        )}
        {it.roundNo ? <span className="text-[8px] text-muted-foreground">r{it.roundNo}</span> : null}
        <span className="num ml-auto text-[9px] text-muted-foreground">{istTime(it.ts)} IST</span>
      </div>
      <p className={cn("mt-0.5 whitespace-pre-wrap text-[11.5px] leading-relaxed text-foreground/85", !expanded && long && "line-clamp-4")}>
        {it.text}
      </p>
      <div className="mt-1 flex items-center gap-2">
        {long && (
          <button className="text-[9px] font-medium text-primary/70 hover:underline" onClick={() => setExpanded((v) => !v)}>
            {expanded ? "show less" : "show more"}
          </button>
        )}
        {it.evidence != null && typeof it.evidence === "object" && Object.keys(it.evidence as object).length > 0 && (
          <details className="text-[9px] text-muted-foreground">
            <summary className="cursor-pointer list-none text-primary/60 hover:underline">evidence</summary>
            <pre className="mt-1 max-h-40 max-w-full overflow-auto rounded bg-muted/60 p-1.5 text-[8.5px] leading-tight">
              {JSON.stringify(it.evidence, null, 1).slice(0, 900)}
            </pre>
          </details>
        )}
        {it.sessionId && (
          <button className="ml-auto text-[9px] font-medium text-primary/60 hover:underline" onClick={() => onOpenMeeting(it.sessionId!)}>
            transcript ↗
          </button>
        )}
      </div>
    </motion.div>
  );
}

function SystemRow({ it }: { it: ActivityItem }) {
  const tgStatus: Record<string, string> = {
    SENT: "delivered via Telegram",
    FAILED: "delivery failed",
    SKIPPED_QUIET: "quiet hours — skipped",
    NOT_CONFIGURED: "not configured — delivery skipped",
  };
  const text = it.kind === "TELEGRAM" ? `${it.title.replace(/^Telegram\s*/, "")}: ${tgStatus[it.status ?? ""] ?? it.status}` : it.text;
  return (
    <div className="flex items-baseline gap-2 rounded-md px-1.5 py-1 text-[10px] text-muted-foreground">
      <span className="num shrink-0">{istTime(it.ts)}</span>
      <span className="shrink-0 text-primary/70">{KIND_ICON[it.kind] ?? "•"}</span>
      <span className="truncate">
        {it.agentName && <b className="font-semibold text-foreground/70">{it.agentName}</b>}
        {it.agentName ? " — " : ""}{text.slice(0, 110)}{(text.length ?? 0) > 110 ? "…" : ""}
      </span>
    </div>
  );
}

export function ConversationRail({
  state, live, onPickAgent, onOpenMeeting, className,
}: {
  state: any;
  live: boolean;
  onPickAgent: (role: string) => void;
  onOpenMeeting: (sessionId: string) => void;
  className?: string;
}) {
  const [tab, setTab] = React.useState<"conversation" | "team">("conversation");
  const [follow, setFollow] = React.useState(true);
  const scrollRef = React.useRef<HTMLDivElement>(null);

  const items: ActivityItem[] = React.useMemo(
    () => (state?.recentActivity ?? []).slice().reverse(), // oldest → newest, feed downward
    [state],
  );
  const typing: Array<{ role: string }> = state?.typing ?? [];
  const activeMeeting = state?.activeMeeting ?? null;
  const speakerRole: string | null = activeMeeting?.speakerRole ?? null;
  const agents: any[] = state?.agents ?? [];

  // auto-follow the newest messages unless the owner scrolled up
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 60);
  };
  React.useEffect(() => {
    if (follow && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [items.length, typing.length, follow]);

  return (
    <aside className={cn("flex min-h-0 flex-col rounded-xl border bg-card/50 backdrop-blur", className)}>
      {/* live meeting card */}
      {activeMeeting ? (
        <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}
          className="m-2 mb-0 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.06] p-2.5">
          <div className="flex items-center gap-1.5">
            <span className="relative flex h-2 w-2">
              <span className="absolute h-full w-full animate-alpha-ping rounded-full bg-emerald-400 opacity-70" />
              <span className="relative h-2 w-2 rounded-full bg-emerald-400" />
            </span>
            <h3 className="truncate text-[12px] font-semibold">{activeMeeting.title}</h3>
          </div>
          <p className="mt-0.5 text-[10px] text-muted-foreground">
            {activeMeeting.participants?.length ?? 0} in the room · since {istTime(activeMeeting.startedAt)} IST
            {speakerRole ? ` · ${ROSTER_BY_ROLE[speakerRole]?.name ?? speakerRole} speaking` : ""}
            {activeMeeting.triggeredBy === "CEO" ? " · convened autonomously" : ""}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {(activeMeeting.participants ?? []).map((r: string) => (
              <span key={r} className={cn(
                "flex items-center gap-1 rounded-full border px-1.5 py-px text-[9px] font-medium",
                r === speakerRole ? "border-cyan-400/50 bg-cyan-400/10 text-cyan-300" : "border-border/60 text-muted-foreground",
              )}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: ROSTER_BY_ROLE[r]?.accent ?? "#94a3b8" }} />
                {ROSTER_BY_ROLE[r]?.name ?? r}
              </span>
            ))}
          </div>
          <button onClick={() => onOpenMeeting(activeMeeting.id)}
            className="mt-2 w-full rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/20">
            Watch live transcript →
          </button>
        </motion.div>
      ) : (
        <div className="m-2 mb-0 rounded-lg border bg-card/60 p-2.5">
          <h3 className="text-[12px] font-semibold">No meeting in progress</h3>
          <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
            The CEO convenes briefings, opportunity reviews and debates autonomously — watch this panel or the noticeboard.
          </p>
        </div>
      )}

      {/* tabs */}
      <div className="flex items-center gap-1 px-2 pb-1.5 pt-2">
        {(["conversation", "team"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={cn(
              "relative rounded-full px-2.5 py-1 text-[11px] font-medium capitalize transition-colors",
              tab === t ? "text-primary" : "text-muted-foreground hover:text-foreground",
            )}>
            {tab === t && <motion.span layoutId="rail-tab" className="absolute inset-0 rounded-full border border-primary/25 bg-primary/[0.12]" transition={{ type: "spring", stiffness: 380, damping: 32 }} />}
            <span className="relative">{t === "conversation" ? "Conversation" : "Team"}</span>
          </button>
        ))}
        <span className={cn("ml-auto flex items-center gap-1 text-[9px]", live ? "text-emerald-400" : "text-amber-500")}>
          <span className={cn("h-1.5 w-1.5 rounded-full", live ? "bg-emerald-400" : "bg-amber-400")} />
          {live ? "live" : "polling"}
        </span>
      </div>

      {tab === "conversation" ? (
        <>
          <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-2 pb-2">
            {items.length === 0 && (
              <p className="px-1 py-6 text-center text-[11px] leading-relaxed text-muted-foreground">
                The office is quiet — nothing recorded yet. The CEO publishes briefings and convenes meetings automatically.
              </p>
            )}
            <AnimatePresence initial={false}>
              {items.map((it, i) => (
                it.kind === "MESSAGE"
                  ? <MessageRow key={it.id ?? `${it.ts}-${i}`} it={it} live={!!activeMeeting && it.sessionId === activeMeeting?.id && it.agentRole === speakerRole} onPickAgent={onPickAgent} onOpenMeeting={onOpenMeeting} />
                  : <SystemRow key={`${it.ts}-${i}-${it.title}`} it={it} />
              ))}
            </AnimatePresence>
            {/* typing — only while an LLM call is actually in flight */}
            <AnimatePresence>
              {typing.length > 0 && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  className="flex items-center gap-2 rounded-lg border border-primary/25 bg-primary/[0.05] px-2.5 py-1.5">
                  <span className="flex items-center gap-1">
                    {[0, 1, 2].map((d) => (
                      <span key={d} className="ov-dot" style={{ background: ROSTER_BY_ROLE[typing[0].role]?.accent ?? "#38bdf8", animationDelay: `${d * 0.14}s` }} />
                    ))}
                  </span>
                  <span className="text-[10.5px] text-muted-foreground">
                    {typing.map((t) => ROSTER_BY_ROLE[t.role]?.name ?? t.role).join(", ")} {typing.length > 1 ? "are" : "is"} generating…
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          {!follow && (
            <button onClick={() => { setFollow(true); if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; }}
              className="mx-auto mb-2 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-[10px] font-medium text-primary">
              jump to latest ↓
            </button>
          )}
        </>
      ) : (
        <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
          {agents.map((a) => {
            const meta = STATE_META[a.state] ?? STATE_META.IDLE;
            return (
              <button key={a.role} onClick={() => onPickAgent(a.role)}
                className="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-accent/50">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: meta.color, boxShadow: `0 0 6px ${meta.color}` }} />
                <span className="w-14 shrink-0 truncate text-[11.5px] font-medium">{a.name}</span>
                <span className="truncate text-[9.5px] text-muted-foreground">{a.task?.title ?? a.title}</span>
                <span className="ml-auto shrink-0 text-[8.5px] font-semibold uppercase tracking-wide" style={{ color: meta.color }}>
                  {meta.label.toLowerCase()}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </aside>
  );
}
