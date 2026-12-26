"use client";

/**
 * AI Office workspace — the virtual research office inside the unified shell.
 *
 * Views handled here: "office" (virtual office + conversation rail),
 * "activity" (live activity + replayable meetings), "noticeboard", "telegram".
 *
 * All agent state, activity, meetings and notices come from the existing
 * backend (/api/office/state with /api/office/stream SSE + polling fallback).
 * Nothing is fabricated for show.
 */
import * as React from "react";
import { api } from "./shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { OfficeScene } from "@/components/office/scene";
import { EmployeePanel } from "@/components/office/employee-panel";
import { ActivityFeed, MeetingTranscript } from "@/components/office/activity";
import { NoticeboardView } from "@/components/office/noticeboard-view";
import { TelegramView } from "@/components/office/telegram-view";
import { CeoChat } from "@/components/office/ceo-chat";
import { ConversationRail } from "@/components/office/conversation-rail";
import type { DeptKey } from "@/lib/office/roster";
import { Activity, MessagesSquare, ShieldAlert } from "lucide-react";

/** Mapping from old office "room" keys to workspace view keys. */
const ROOM_VIEW: Record<string, string> = {
  MARKET_INTEL: "monitor",
  MARKET_INTELLIGENCE: "monitor",
  TECH_RESEARCH: "scanner",
  QUANT_RESEARCH: "models",
  FNO_RESEARCH: "fno",
  RISK_MGMT: "risk",
  COMMITTEE_FLOOR: "committee",
  PORTFOLIO: "committee",
  OPERATIONS: "operations",
  EXEC: "operations",
  SKILLS_LAB: "skills",
  COFFEE: "leaderboard",
  RECEPTION: "overview",
};

/** Same SSE + polling contract as the former Office shell. */
export function useOfficeState() {
  const [state, setState] = React.useState<any>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [live, setLive] = React.useState(false);
  const refresh = React.useCallback(() => {
    api("/api/office/state")
      .then((d: any) => { setState(d); setErr(null); })
      .catch((e) => setErr(String(e.message ?? e)));
  }, []);

  React.useEffect(() => {
    refresh();
    let debounce: ReturnType<typeof setTimeout> | null = null;
    let es: EventSource | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let closed = false;

    const startPolling = () => {
      if (!poll) poll = setInterval(refresh, 12_000);
    };
    const stopPolling = () => {
      if (poll) { clearInterval(poll); poll = null; }
    };
    const connect = () => {
      if (closed) return;
      try {
        es = new EventSource("/api/office/stream");
        es.onopen = () => { setLive(true); stopPolling(); };
        es.onmessage = () => {
          setLive(true);
          if (debounce) clearTimeout(debounce);
          debounce = setTimeout(refresh, 900);
        };
        es.onerror = () => {
          setLive(false);
          es?.close();
          es = null;
          startPolling();
          if (!retry) retry = setTimeout(() => { retry = null; connect(); }, 8_000);
        };
      } catch {
        startPolling();
      }
    };
    connect();

    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      closed = true;
      es?.close();
      stopPolling();
      if (retry) clearTimeout(retry);
      if (debounce) clearTimeout(debounce);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  return { state, err, live, refresh };
}

function OfficeLegend({ phase, scheduler, counts }: { phase: string; scheduler: any; counts: any }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10px] text-muted-foreground">
      <span className="font-semibold uppercase tracking-widest">Today</span>
      <span className="num">{counts?.meetingsToday ?? 0} meetings</span>
      <span className="num">{counts?.recommendationsToday ?? 0} recommendations</span>
      <span className="num">{counts?.postsToday ?? 0} notices</span>
      {scheduler?.committeeRunsToday != null && <span className="num">auto-meetings used: {scheduler.committeeRunsToday}/3</span>}
      <span className="ml-auto hidden sm:inline">{phase ? `Phase ${phase.replace("_", "-")} · ` : ""}States, positions and conversations come from the real backend — nothing is simulated for show.</span>
    </div>
  );
}

export function AiOfficeWorkspace({
  view,
  onGo,
}: {
  view: string;
  onGo: (viewKey: string) => void;
}) {
  const { state, err, live, refresh } = useOfficeState();
  const [agentRole, setAgentRole] = React.useState<string | null>(null);
  const [agentOpen, setAgentOpen] = React.useState(false);
  const [ceoOpen, setCeoOpen] = React.useState(false);
  const [meetingId, setMeetingId] = React.useState<string | null>(null);
  const [, forceTick] = React.useState(0);

  React.useEffect(() => {
    const t = setInterval(() => forceTick((n) => n + 1), 20_000);
    return () => clearInterval(t);
  }, []);

  const pickAgent = (role: string) => { setAgentRole(role); setAgentOpen(true); };
  const openMeeting = (sessionId: string) => { setMeetingId(sessionId); onGo("activity"); };
  const pickRoom = (r: string) => {
    if (r === "NOTICEBOARD") { onGo("noticeboard"); return; }
    if (r === "CONFERENCE") { onGo("activity"); return; }
    if (r === "CEO") { setCeoOpen(true); return; }
    const v = ROOM_VIEW[r];
    if (v) onGo(v);
  };

  const agents: any[] = state?.agents ?? [];
  const activeMeeting = state?.activeMeeting ?? null;
  const phase = state?.phase ?? "";
  const kill = state?.health?.killSwitch ?? false;
  const stale = !live || (state?.now ? Date.now() - new Date(state.now).getTime() > 150_000 : false);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary/80">AI OFFICE</div>
          <h1 className="text-xl font-semibold tracking-tight">
            {view === "office" && "The Office"}
            {view === "activity" && "Live Activity"}
            {view === "noticeboard" && "Noticeboard"}
            {view === "telegram" && "Telegram Notifications"}
          </h1>
          <p className="mt-1 max-w-3xl text-[12px] text-muted-foreground leading-relaxed">
            {view === "office" && "Virtual research company floor — click an agent or a room. Every state comes from the real backend."}
            {view === "activity" && "Real recorded activity and replayable meeting transcripts."}
            {view === "noticeboard" && "Published company notices and research posts."}
            {view === "telegram" && "Existing Telegram integration status and controls."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {phase && (
            <Badge variant="outline" className="text-[9px] tracking-widest text-muted-foreground">
              <span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${
                phase === "OPEN" ? "bg-emerald-400" : phase === "PRE_MARKET" || phase === "POST_MARKET" ? "bg-amber-400" : "bg-slate-400"
              }`} />{phase.replace("_", "-")}
            </Badge>
          )}
          <Badge variant="outline" className={`text-[9px] tracking-widest ${live ? "border-emerald-500/40 text-emerald-600 dark:text-emerald-300" : "text-muted-foreground"}`}>
            {live ? "SSE LIVE" : "POLLING"}
          </Badge>
          {kill && (
            <Badge variant="outline" className="animate-pulse border-rose-500/60 bg-rose-500/15 text-[9px] font-bold tracking-widest text-rose-600 dark:text-rose-300">
              <ShieldAlert className="mr-1 h-3 w-3" /> KILL SWITCH
            </Badge>
          )}
          <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={refresh}>Refresh</Button>
          <Button size="sm" className="h-8 gap-1.5 bg-amber-500/90 text-black hover:bg-amber-500" onClick={() => setCeoOpen(true)}>
            <MessagesSquare className="h-3.5 w-3.5" /> Ask CEO
          </Button>
        </div>
      </div>

      {err && (
        <div role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">
          Lost connection to the office — retrying. {err}
        </div>
      )}

      {view === "office" && (
        <div className="grid min-h-[560px] grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0">
            <OfficeScene
              agents={agents}
              activeMeeting={activeMeeting}
              ticker={state?.ticker ?? []}
              typing={state?.typing ?? []}
              stale={stale}
              onAgentPick={pickAgent}
              onRoomPick={pickRoom}
            />
            <OfficeLegend phase={phase} scheduler={state?.scheduler} counts={state?.counts} />
          </div>
          <ConversationRail
            state={state}
            live={live}
            onPickAgent={pickAgent}
            onOpenMeeting={openMeeting}
            className="h-[420px] xl:h-auto"
          />
        </div>
      )}

      {view === "activity" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_380px]">
          <div className="min-w-0 space-y-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Activity className="h-4 w-4 text-primary" /> Office conversation timeline
              <span className="text-[10px] font-normal text-muted-foreground">real messages · real tasks · replayable meetings</span>
            </h2>
            {meetingId ? (
              <MeetingTranscript sessionId={meetingId} onBack={() => setMeetingId(null)} />
            ) : (
              <ActivityFeed items={state?.recentActivity ?? []} onOpenMeeting={openMeeting} />
            )}
          </div>
          <div className="space-y-4">
            <h3 className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Meetings</h3>
            {(state?.meetings ?? []).length === 0 && (
              <p className="text-xs text-muted-foreground">No meetings yet. The CEO convenes them automatically when research warrants one.</p>
            )}
            <div className="space-y-2">
              {(state?.meetings ?? []).map((m: any) => (
                <button key={m.id} onClick={() => setMeetingId(m.id)}
                  className="card-lift w-full rounded-lg border bg-card/60 px-3 py-2 text-left">
                  <div className="flex items-center gap-1.5">
                    {m.status === "RUNNING" && (
                      <span className="relative flex h-2 w-2">
                        <span className="absolute h-full w-full animate-alpha-ping rounded-full bg-emerald-400 opacity-70" />
                        <span className="relative h-2 w-2 rounded-full bg-emerald-400" />
                      </span>
                    )}
                    <span className="truncate text-[13px] font-medium">{m.title ?? m.symbol ?? "Meeting"}</span>
                    {m.decision && (
                      <Badge variant="outline" className={`ml-auto text-[8px] ${
                        m.decision === "BUY" ? "border-emerald-500/40 text-emerald-500" :
                        m.decision === "SELL" ? "border-red-500/40 text-red-400" : "border-amber-500/40 text-amber-500"
                      }`}>{m.decision}</Badge>
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-[10px] text-muted-foreground">
                    <span className="num">{new Date(m.startedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} IST</span>
                    <span>· {m.mode}</span>
                    {m.triggeredBy === "CEO" && <span>· autonomous</span>}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {view === "noticeboard" && (
        <NoticeboardView onOpenRecommendations={() => onGo("recommendations")} />
      )}
      {view === "telegram" && <TelegramView />}

      {/* CEO chat overlay */}
      {ceoOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-end bg-black/30 p-3 backdrop-blur-[2px] sm:p-6" onClick={() => setCeoOpen(false)}>
          <div onClick={(e) => e.stopPropagation()}>
            <CeoChat onClose={() => setCeoOpen(false)} />
          </div>
        </div>
      )}

      {/* employee panel */}
      <EmployeePanel
        role={agentRole}
        open={agentOpen}
        onClose={() => setAgentOpen(false)}
        onOpenMeeting={openMeeting}
        onViewDept={(d: DeptKey) => {
          const v = ROOM_VIEW[d];
          if (v) { setAgentOpen(false); onGo(v); }
        }}
      />
    </div>
  );
}
