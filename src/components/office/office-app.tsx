"use client";

/**
 * PROJECT ALPHA — THE AI INVESTMENT OFFICE (owner-facing shell).
 *
 * Four primary surfaces only: the Office, Live Activity, Noticeboard and
 * Telegram. The CEO is reachable through a chat panel. Department tooling
 * opens from office hotspots. All employee states and conversations come from
 * the real backend via SSE (fallback: polling).
 */
import * as React from "react";
import { motion, AnimatePresence, MotionConfig } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, EASE_OUT } from "@/components/alpha/shared";
import { cn } from "@/lib/utils";
import { OfficeScene } from "./scene";
import { EmployeePanel } from "./employee-panel";
import { ActivityFeed, MeetingTranscript } from "./activity";
import { NoticeboardView } from "./noticeboard-view";
import { TelegramView } from "./telegram-view";
import { CeoChat } from "./ceo-chat";
import { ConversationRail } from "./conversation-rail";
import { DepartmentsDirectory, DepartmentRoom } from "./departments";
import {
  ROSTER, STATE_META, DEPARTMENTS, type DeptKey,
} from "@/lib/office/roster";
import {
  Sun, Moon, ShieldAlert, Building2, Activity, ClipboardList, Send,
  MessagesSquare, Map as MapIcon, Settings2, CandlestickChart, TerminalSquare,
} from "lucide-react";
import { Settings } from "@/components/alpha/system";
import { AlphaApp } from "@/components/alpha/alpha-app";
import { MarketLab } from "@/components/market-lab/market-lab";
import { CapitalManagement } from "@/components/capital/capital-management";
import { Wallet } from "lucide-react";

type Tab = "office" | "marketlab" | "capital" | "activity" | "noticeboard" | "telegram" | "settings";
const TABS: { key: Tab; label: string; icon: any }[] = [
  { key: "office", label: "The Office", icon: Building2 },
  { key: "marketlab", label: "Market Lab", icon: CandlestickChart },
  { key: "capital", label: "Capital", icon: Wallet },
  { key: "activity", label: "Live Activity", icon: Activity },
  { key: "noticeboard", label: "Noticeboard", icon: ClipboardList },
  { key: "telegram", label: "Telegram", icon: Send },
  { key: "settings", label: "Settings", icon: Settings2 },
];

const ROOM_VIEW: Partial<Record<string, string>> = {
  MARKET_INTEL: "monitor",
  MARKET_INTELLIGENCE: "monitor",
  TECH_RESEARCH: "scanner",
  QUANT_RESEARCH: "models",
  FNO_RESEARCH: "fno",
  RISK_MGMT: "risk",
  COMMITTEE_FLOOR: "committee",
  PORTFOLIO: "committee",
  OPERATIONS: "workflows",
  EXEC: "workflows",
  SKILLS_LAB: "skills",
  COFFEE: "leaderboard",
  RECEPTION: "overview",
};

function useOfficeState() {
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
    let debounce: any = null;
    let es: EventSource | null = null;
    let poll: any = null;
    let retry: any = null;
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

function LiveClock() {
  const [now, setNow] = React.useState("--:--:--");
  React.useEffect(() => {
    const tick = () => setNow(new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour12: false }));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="num hidden items-center gap-1.5 rounded-md border bg-card/60 px-2 py-1 text-[10px] text-muted-foreground sm:inline-flex tabular-nums">
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute h-full w-full animate-alpha-ping rounded-full bg-primary opacity-60" />
        <span className="relative h-1.5 w-1.5 rounded-full bg-primary" />
      </span>
      {now} IST
    </span>
  );
}

function ThemeToggle() {
  const [dark, setDark] = React.useState(true);
  React.useEffect(() => { queueMicrotask(() => setDark(document.documentElement.classList.contains("dark"))); }, []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("alpha-theme", next ? "dark" : "light"); } catch {}
  };
  return (
    <Button variant="ghost" size="icon" onClick={toggle} aria-label="Toggle theme" className="h-8 w-8">
      <motion.span key={dark ? "sun" : "moon"} initial={{ rotate: -100, opacity: 0, scale: 0.55 }} animate={{ rotate: 0, opacity: 1, scale: 1 }} transition={{ duration: 0.35, ease: EASE_OUT }} className="flex">
        {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </motion.span>
    </Button>
  );
}

export function OfficeApp() {
  const { state, err, live, refresh } = useOfficeState();
  const [tab, setTab] = React.useState<Tab>("office");
  const [agentRole, setAgentRole] = React.useState<string | null>(null);
  const [agentOpen, setAgentOpen] = React.useState(false);
  const [ceoOpen, setCeoOpen] = React.useState(false);
  const [room, setRoom] = React.useState<string | null>(null);
  const [directory, setDirectory] = React.useState(false);
  const [meetingId, setMeetingId] = React.useState<string | null>(null);
  const [workstation, setWorkstation] = React.useState(false);
  // periodic re-render source — re-evaluates snapshot staleness for the offline banner
  const [, forceTick] = React.useState(0);
  React.useEffect(() => {
    const t = setInterval(() => forceTick((n) => n + 1), 20_000);
    return () => clearInterval(t);
  }, []);

  const pickAgent = (role: string) => { setAgentRole(role); setAgentOpen(true); };
  const openMeeting = (sessionId: string) => { setMeetingId(sessionId); setTab("activity"); };
  const pickRoom = (r: string) => {
    if (r === "NOTICEBOARD") { setTab("noticeboard"); return; }
    if (r === "CONFERENCE") { setTab("activity"); return; }
    if (r === "CEO") { setCeoOpen(true); return; }
    const v = ROOM_VIEW[r];
    if (v) { setRoom(v); setDirectory(false); }
  };
  const sendToCommittee = (symbol: string) => { setRoom("committee"); };

  if (workstation) {
    return <AlphaApp onBackToOffice={() => setWorkstation(false)} />;
  }

  const agents: any[] = state?.agents ?? [];
  const activeMeeting = state?.activeMeeting ?? null;
  const phase = state?.phase ?? "—";
  const kill = state?.health?.killSwitch ?? false;
  const stale = !live || (state?.now ? Date.now() - new Date(state.now).getTime() > 150_000 : false);

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-screen flex-col bg-background">
        {/* ── top bar ── */}
        <header className="glass sticky top-0 z-40 border-b">
          <div className="mx-auto flex h-14 max-w-[1500px] items-center gap-2.5 px-3 sm:px-5">
            <motion.button
              className="flex min-w-0 items-center gap-2.5 text-left"
              onClick={() => { setTab("office"); setRoom(null); }}
              initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.45, ease: EASE_OUT }}
            >
              <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-gradient-to-br from-amber-400/25 via-orange-500/15 to-amber-600/20 font-bold text-amber-500 glow-primary">
                α
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-semibold leading-tight tracking-tight">PROJECT ALPHA</div>
                <div className="text-[10px] leading-tight tracking-wide text-muted-foreground">AI INVESTMENT RESEARCH OFFICE · NSE / BSE</div>
              </div>
            </motion.button>

            <div className="ml-auto flex items-center gap-1.5">
              <span className="hidden items-center gap-1.5 rounded-md border bg-card/60 px-2 py-1 text-[10px] text-muted-foreground md:inline-flex">
                <span className={cn("h-1.5 w-1.5 rounded-full",
                  phase === "OPEN" ? "bg-emerald-400" : phase === "PRE_MARKET" || phase === "POST_MARKET" ? "bg-amber-400" : "bg-slate-400")} />
                <span className="uppercase tracking-wider">{phase.replace("_", "-")}</span>
              </span>
              <span className="hidden items-center gap-1.5 rounded-md border bg-card/60 px-2 py-1 text-[10px] text-muted-foreground lg:inline-flex">
                <span className="uppercase tracking-wider">Data</span>
                <span className="num text-foreground/80">MOCK · LABELLED</span>
              </span>
              <LiveClock />
              {kill && (
                <Badge variant="outline" className="animate-pulse border-rose-500/60 bg-rose-500/15 text-[9px] font-bold tracking-widest text-rose-600 dark:text-rose-300">
                  <ShieldAlert className="mr-1 h-3 w-3" /> KILL SWITCH
                </Badge>
              )}
              <Button size="sm" variant="outline" className="h-8 gap-1.5 border-primary/40 text-primary" onClick={() => setWorkstation(true)}>
                <TerminalSquare className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Workstation</span>
              </Button>
              <Button size="sm" className="h-8 gap-1.5 bg-amber-500/90 text-black hover:bg-amber-500" onClick={() => setCeoOpen(true)}>
                <MessagesSquare className="h-3.5 w-3.5" /> Ask CEO
              </Button>
              <ThemeToggle />
            </div>
          </div>

          {/* primary tabs */}
          <div role="tablist" aria-label="Primary sections" className="mx-auto flex max-w-[1500px] items-center gap-1 overflow-x-auto px-3 pb-2 sm:px-5">
            {TABS.map((t) => (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key && !room}
                aria-current={tab === t.key && !room ? "page" : undefined}
                onClick={() => { setTab(t.key); setRoom(null); }}
                className={cn(
                  "relative flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[12px] font-medium transition-colors sm:px-3.5",
                  tab === t.key && !room ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab === t.key && !room && (
                  <motion.span layoutId="office-tab-pill" className="absolute inset-0 rounded-full border border-primary/25 bg-primary/[0.12]" transition={{ type: "spring", stiffness: 380, damping: 32 }} />
                )}
                <t.icon className="relative z-10 h-3.5 w-3.5" />
                <span className="relative z-10 hidden sm:inline">{t.label}</span>
                {t.key === "activity" && activeMeeting && (
                  <span className="relative z-10 flex h-1.5 w-1.5">
                    <span className="absolute h-full w-full animate-alpha-ping rounded-full bg-emerald-400 opacity-70" />
                    <span className="relative h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  </span>
                )}
              </button>
            ))}
            <button
              onClick={() => setDirectory((d) => !d)}
              aria-label="Departments directory"
              className={cn(
                "ml-auto flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px]",
                directory ? "border-primary/40 text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <MapIcon className="h-3.5 w-3.5" /> <span className="hidden md:inline">Departments</span>
            </button>
          </div>
        </header>

        {/* ── main ── */}
        <main className="relative flex-1 bg-grid">
          <div className="hero-glow pointer-events-none absolute inset-x-0 top-0 h-72" />
          <div className="relative mx-auto max-w-[1500px] p-3 pb-24 sm:p-5">

            {err && (
              <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">
                Lost connection to the office — retrying. {err}
              </div>
            )}

            {/* Departments directory (drop-down surface) */}
            <AnimatePresence>
              {directory && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.3, ease: EASE_OUT }}
                  className="mb-5 overflow-hidden rounded-xl border bg-card/60 p-4 backdrop-blur"
                >
                  <h3 className="mb-3 text-sm font-semibold">Company directory — every working room</h3>
                  <DepartmentsDirectory onOpen={(v) => { setRoom(v); setDirectory(false); }} />
                </motion.div>
              )}
            </AnimatePresence>

            {/* Department room overlay (replaces tab content until back) */}
            {room ? (
              <DepartmentRoom view={room} onBack={() => setRoom(null)} onSendToCommittee={sendToCommittee} />
            ) : (
              <AnimatePresence mode="wait">
                <motion.div
                  key={tab}
                  initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.32, ease: EASE_OUT }}
                >
                  {tab === "office" && (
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

                  {tab === "marketlab" && (
                    <MarketLab onOpenRoom={(v) => { setTab("office"); setRoom(v); }} />
                  )}

                  {tab === "capital" && (
                    <CapitalManagement />
                  )}

                  {tab === "activity" && (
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
                                  <Badge variant="outline" className={cn("ml-auto text-[8px]",
                                    m.decision === "BUY" ? "border-emerald-500/40 text-emerald-500" :
                                    m.decision === "SELL" ? "border-red-500/40 text-red-400" : "border-amber-500/40 text-amber-500")}>
                                    {m.decision}
                                  </Badge>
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

                  {tab === "noticeboard" && (
                    <NoticeboardView onOpenRecommendations={() => setRoom("recommendations")} />
                  )}
                  {tab === "telegram" && <TelegramView />}
                  {tab === "settings" && <Settings />}
                </motion.div>
              </AnimatePresence>
            )}
          </div>
        </main>

        {/* ── CEO chat overlay ── */}
        <AnimatePresence>
          {ceoOpen && (
            <div className="fixed inset-0 z-50 flex items-end justify-end bg-black/30 p-3 backdrop-blur-[2px] sm:p-6" onClick={() => setCeoOpen(false)}>
              <div onClick={(e) => e.stopPropagation()}>
                <CeoChat onClose={() => setCeoOpen(false)} />
              </div>
            </div>
          )}
        </AnimatePresence>

        {/* ── employee panel ── */}
        <EmployeePanel
          role={agentRole} open={agentOpen} onClose={() => setAgentOpen(false)}
          onOpenMeeting={openMeeting}
          onViewDept={(d: DeptKey) => { const v = ROOM_VIEW[d]; if (v) { setAgentOpen(false); setRoom(v); } }}
        />

        {/* ── footer ── */}
        <footer className="mt-auto border-t bg-card/40">
          <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-2 px-4 py-3 text-[10px] text-muted-foreground sm:px-6">
            <span>Project Alpha v2.0 — autonomous AI investment research office · research &amp; paper trading only · <b>not investment advice</b> · live trading disabled in code</span>
            <span>Data labelled SIMULATED / UNOFFICIAL · deterministic risk engine · append-only audit trail</span>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}

function OfficeLegend({ phase, scheduler, counts }: { phase: string; scheduler: any; counts: any }) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10px] text-muted-foreground">
      <span className="font-semibold uppercase tracking-widest">Today</span>
      <span className="num">{counts?.meetingsToday ?? 0} meetings</span>
      <span className="num">{counts?.recommendationsToday ?? 0} recommendations</span>
      <span className="num">{counts?.postsToday ?? 0} notices</span>
      {scheduler?.committeeRunsToday != null && <span className="num">auto-meetings used: {scheduler.committeeRunsToday}/3</span>}
      <span className="ml-auto hidden sm:inline">States, positions and conversations come from the real backend — nothing is simulated for show.</span>
    </div>
  );
}
