"use client";

import * as React from "react";
import { motion, MotionConfig } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { Overview } from "./overview";
import { MarketMonitor } from "./market-monitor";
import { Scanner } from "./scanner";
import { Committee } from "./committee";
import { Recommendations } from "./recommendations";
import { PaperTrading } from "./paper";
import { RiskManagement } from "./risk";
import { Leaderboard } from "./leaderboard";
import { Providers, AuditLog, EventCalendar, Settings } from "./system";
import { RegimeMonitor, ModelPerformance, FnoResearch, BacktestingLab, StrategyTournament } from "./intelligence";
import {
  SkillsCentre, TrainingCentre, GithubIntel, ApprovalCentre, BudgetManagement,
  DepartmentHQ, ManagerComms, DecisionLedgerView, IntradayDesk,
} from "./alpha3";
import {
  MdOverview, MdProviders, MdLiveMonitor, MdFnoMonitor, MdQualityCentre,
  MdHistoryCentre, MdConnections, MdAgentActivity,
} from "./market-data-office";
import { InvFinance, InvAssignments, InvReports } from "./investment-office";
import { TradingDesk } from "./trading-desk";
import { LearningIntelligence } from "./learning";
import { RepoSync } from "./repo-sync";
import { MarketLab } from "@/components/market-lab/market-lab";
import { CapitalManagement } from "@/components/capital/capital-management";
import { BossDashboard } from "@/components/boss/boss-dashboard";
import { ChiefTrading } from "@/components/chief/chief-trading";
import { CompanionCenter } from "@/components/companions/companion-center";
import { PipelineCenter } from "@/components/pipeline/pipeline-center";
import { SuggestionsCenter } from "@/components/suggestions/suggestions-center";
import { PiaCenter } from "@/components/pia/pia-center";
import { DecisionCenter } from "@/components/decision/decision-center";
import { KnowledgeCenter } from "@/components/knowledge/knowledge-center";
import { SkillCenter } from "@/components/skills/skill-center";
import { DiscoveryCenter } from "@/components/discovery/discovery-center";
import { api, EASE_OUT } from "./shared";
import {
  LayoutDashboard, Activity, ScanSearch, Gavel, MessagesSquare, ClipboardCheck,
  Wallet, ShieldCheck, Trophy, LineChart, CircleDot, Database, ScrollText,
  CalendarDays, Settings2, FlaskConical, Swords, Menu, X, ShieldAlert, Layers,
  Sun, Moon, Cpu, Sparkles, Radio, GitBranch, GraduationCap, Lock, Building2,
  BookOpenCheck, Timer, Plug, History, Users, IndianRupee, ClipboardList, FileText,
  BrainCircuit, CandlestickChart, Bot, Lightbulb, Brain,
} from "lucide-react";

const NAV = [
  { group: "COMPANY", items: [
    { key: "boss", label: "Boss Dashboard", icon: ShieldAlert },
    { key: "companions", label: "Companions", icon: Bot },
    { key: "pipeline", label: "Pipeline Center", icon: GitBranch },
    { key: "suggestions", label: "Suggestions Center", icon: Lightbulb },
    { key: "pia", label: "PIA Dashboard", icon: Brain },
    { key: "decision", label: "Decision Intelligence", icon: Cpu },
    { key: "knowledge", label: "Knowledge Center", icon: Database },
    { key: "skill-center", label: "Skill Center", icon: GraduationCap },
    { key: "discovery", label: "Discovery Center", icon: ScanSearch },
    { key: "overview", label: "Overview", icon: LayoutDashboard },
    { key: "departments", label: "Department HQ", icon: Building2 },
    { key: "managercomms", label: "CEO ↔ Managers", icon: MessagesSquare },
    { key: "ledger", label: "Decision Ledger", icon: BookOpenCheck },
  ]},
  { group: "CHIEF TRADING", items: [
    { key: "chief", label: "Chief Trading", icon: BrainCircuit },
  ]},
  { group: "INVESTMENT OFFICE", items: [
    { key: "inv-finance", label: "Owner Financials", icon: IndianRupee },
    { key: "inv-assignments", label: "Assignments", icon: ClipboardList },
    { key: "inv-reports", label: "Day-End Reports", icon: FileText },
  ]},
  { group: "RESEARCH", items: [
    { key: "marketlab", label: "Market Lab", icon: CandlestickChart },
    { key: "monitor", label: "Market Monitor", icon: Activity },
    { key: "scanner", label: "Stock Scanner", icon: ScanSearch },
    { key: "intraday", label: "Intraday Desk", icon: Timer },
    { key: "committee", label: "AI Committee", icon: Gavel },
    { key: "recommendations", label: "Recommendations", icon: ClipboardCheck },
    { key: "fno", label: "F&O Research", icon: Layers, scaffold: true },
    { key: "calendar", label: "Event Calendar", icon: CalendarDays },
  ]},
  { group: "SKILLS & AI", items: [
    { key: "skills", label: "Skills Centre", icon: Sparkles },
    { key: "training", label: "Training Centre", icon: GraduationCap },
    { key: "repo-sync", label: "Repository & Skills Sync", icon: GitBranch },
    { key: "github", label: "GitHub Intelligence", icon: GitBranch },
    { key: "models", label: "Model Performance", icon: LineChart },
  ]},
  { group: "EXECUTION", items: [
    { key: "capital", label: "Capital Management", icon: Wallet },
    { key: "budget", label: "Daily Budget", icon: Wallet },
    { key: "trading-desk", label: "Senior Trader Desk", icon: BrainCircuit },
    { key: "paper", label: "Paper Trading", icon: Wallet },
    { key: "risk", label: "Risk Management", icon: ShieldCheck },
    { key: "approvals", label: "Approval Centre", icon: Lock },
  ]},
  { group: "LEARNING", items: [
    { key: "learning", label: "Learning Intelligence", icon: BrainCircuit },
  ]},
  { group: "INTELLIGENCE", items: [
    { key: "leaderboard", label: "Agent Leaderboard", icon: Trophy },
    { key: "regime", label: "Regime Monitor", icon: CircleDot },
    { key: "lab", label: "Backtest Lab", icon: FlaskConical, scaffold: true },
    { key: "tournament", label: "Tournament", icon: Swords, scaffold: true },
  ]},
  { group: "MARKET DATA ENG", items: [
    { key: "mdat-overview", label: "MDE Overview", icon: Database },
    { key: "mdat-providers", label: "Provider Centre", icon: Plug },
    { key: "mdat-live", label: "Live Monitor", icon: Radio },
    { key: "mdat-fno", label: "F&O Monitor", icon: Layers },
    { key: "mdat-quality", label: "Data Quality", icon: ShieldCheck },
    { key: "mdat-history", label: "Historical Data", icon: History },
    { key: "mdat-connections", label: "API & Connections", icon: Plug },
    { key: "mdat-activity", label: "Agent Activity", icon: Users },
  ]},
  { group: "SYSTEM", items: [
    { key: "providers", label: "Data Providers", icon: Database },
    { key: "audit", label: "Compliance & Audit", icon: ScrollText },
    { key: "settings", label: "Settings", icon: Settings2 },
  ]},
];

const chipVar = {
  hidden: { opacity: 0, y: -10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.4, ease: EASE_OUT } },
} as const;

const navGroupVar = {
  hidden: { opacity: 0, x: -14 },
  show: { opacity: 1, x: 0, transition: { duration: 0.45, ease: EASE_OUT } },
} as const;

/* Live IST clock — terminal ambience */
function LiveClock() {
  const [now, setNow] = React.useState<string>("--:--:--");
  React.useEffect(() => {
    const tick = () =>
      setNow(new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour12: false }));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <motion.span variants={chipVar} className="num hidden lg:inline-flex items-center gap-1.5 rounded-md border bg-card/60 px-2 py-1 text-[10px] text-muted-foreground tabular-nums">
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inline-flex h-full w-full animate-alpha-ping rounded-full bg-primary opacity-60" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-primary" />
      </span>
      {now} IST
    </motion.span>
  );
}

/* System status chip */
function StatusChip({ label, value, ok = true }: { label: string; value: string; ok?: boolean }) {
  return (
    <motion.span variants={chipVar} className="hidden md:inline-flex items-center gap-1.5 rounded-md border bg-card/60 px-2 py-1 text-[10px] text-muted-foreground">
      <span className="relative flex h-1.5 w-1.5">
        {ok && <span className="absolute inline-flex h-full w-full animate-alpha-ping rounded-full bg-emerald-400 opacity-60" />}
        <span className={cn("relative inline-flex h-1.5 w-1.5 rounded-full", ok ? "bg-emerald-400" : "bg-rose-400")} />
      </span>
      <span className="uppercase tracking-wider">{label}</span>
      <span className="num text-foreground/80">{value}</span>
    </motion.span>
  );
}

function ThemeToggle() {
  const [dark, setDark] = React.useState(true);
  React.useEffect(() => {
    queueMicrotask(() => setDark(document.documentElement.classList.contains("dark")));
  }, []);
  const toggle = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("alpha-theme", next ? "dark" : "light");
    } catch {}
  };
  return (
    <motion.span variants={chipVar}>
      <Button variant="ghost" size="icon" onClick={toggle} aria-label="Toggle theme" className="h-8 w-8">
        <motion.span
          key={dark ? "sun" : "moon"}
          initial={{ rotate: -100, opacity: 0, scale: 0.55 }}
          animate={{ rotate: 0, opacity: 1, scale: 1 }}
          transition={{ duration: 0.35, ease: EASE_OUT }}
          className="flex"
        >
          {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </motion.span>
      </Button>
    </motion.span>
  );
}

export function AlphaApp({ onBackToOffice }: { onBackToOffice?: () => void }) {
  const [view, setView] = React.useState("overview");
  const [navOpen, setNavOpen] = React.useState(false);
  const [kill, setKill] = React.useState(false);
  const [health, setHealth] = React.useState<any>(null);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [committeeSymbol, setCommitteeSymbol] = React.useState<string | undefined>();
  const { toast } = useToast();

  const go = (v: string) => { setView(v); setNavOpen(false); };
  const bump = () => setRefreshKey((k) => k + 1);

  React.useEffect(() => {
    api("/api/health")
      .then((h: any) => {
        setHealth(h);
        setKill(!!h?.risk?.killSwitch);
      })
      .catch(() => {});
  }, [refreshKey]);

  const engineUp = !!health?.engine?.version;
  const llm = health?.llm;

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col bg-background">
        {/* Top bar — frosted glass */}
        <header className="glass sticky top-0 z-40 border-b">
          <div className="flex h-14 items-center gap-2.5 px-3 sm:px-5">
            <Button variant="ghost" size="icon" className="lg:hidden h-8 w-8" onClick={() => setNavOpen(!navOpen)} aria-label="Toggle navigation">
              {navOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
            {onBackToOffice && (
              <Button variant="outline" size="sm" className="h-8 gap-1.5 border-primary/40 text-primary" onClick={onBackToOffice}>
                <Building2 className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Office</span>
              </Button>
            )}
            <motion.button
              className="flex items-center gap-2.5 min-w-0 text-left"
              onClick={() => go("overview")}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.45, ease: EASE_OUT }}
            >
              <div className="relative h-8 w-8 shrink-0 rounded-lg bg-gradient-to-br from-emerald-400/25 via-emerald-500/15 to-teal-500/20 border border-emerald-400/30 flex items-center justify-center glow-primary">
                <Gavel className="h-4 w-4 text-emerald-500 dark:text-emerald-300" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-[13px] leading-tight tracking-tight">
                  PROJECT ALPHA
                  <span className="ml-1.5 inline-block h-1 w-1 rounded-full bg-primary align-middle" />
                </div>
                <div className="text-[10px] text-muted-foreground leading-tight tracking-wide">AI INVESTMENT COMMITTEE · NSE / BSE</div>
              </div>
            </motion.button>

            <motion.div
              className="ml-auto flex items-center gap-1.5"
              initial="hidden"
              animate="show"
              variants={{ hidden: {}, show: { transition: { staggerChildren: 0.055, delayChildren: 0.12 } } }}
            >
              <StatusChip label="ENGINE" value={health?.engine?.version ?? "down"} ok={engineUp} />
              <StatusChip label="LLM" value={(llm?.provider ?? "—").toUpperCase() + (llm?.breakerOpen ? " · BREAKER" : "")} ok={!!llm?.provider && !llm?.breakerOpen} />
              <StatusChip label="DATA" value="MOCK · SYNTHETIC" ok={true} />
              <LiveClock />
              <motion.span variants={chipVar}>
                <Badge variant="outline" className="text-[9px] font-bold tracking-widest hidden sm:inline-flex border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">
                  RESEARCH ONLY
                </Badge>
              </motion.span>
              {kill && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ type: "spring", stiffness: 320, damping: 22 }}
                >
                  <Badge variant="outline" className="text-[9px] font-bold tracking-widest border-rose-500/60 bg-rose-500/15 text-rose-600 dark:text-rose-300 animate-pulse">
                    <ShieldAlert className="h-3 w-3 mr-1" /> KILL SWITCH
                  </Badge>
                </motion.span>
              )}
              <ThemeToggle />
            </motion.div>
          </div>
        </header>

        <div className="flex flex-1">
          {/* Sidebar */}
          <aside className={cn(
            "fixed inset-y-0 left-0 z-30 w-64 border-r bg-sidebar pt-14 transition-transform duration-300 lg:sticky lg:top-14 lg:h-[calc(100vh-3.5rem)] lg:pt-0 lg:translate-x-0",
            navOpen ? "translate-x-0 shadow-2xl shadow-black/40" : "-translate-x-full",
          )}>
            <motion.nav
              className="h-full overflow-y-auto px-3 py-4 pb-20 space-y-5"
              initial="hidden"
              animate="show"
              variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05, delayChildren: 0.08 } } }}
            >
              {NAV.map((g) => (
                <motion.div key={g.group} variants={navGroupVar}>
                  <div className="px-2.5 mb-1.5 text-[9px] font-bold uppercase tracking-[0.18em] text-muted-foreground/60">{g.group}</div>
                  <div className="space-y-0.5">
                    {g.items.map((it) => (
                      <button
                        key={it.key}
                        onClick={() => go(it.key)}
                        className={cn(
                          "relative w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors duration-200 text-left group",
                          view === it.key
                            ? "text-primary font-medium"
                            : "hover:bg-accent/60 text-foreground/70",
                        )}
                      >
                        {view === it.key && (
                          <>
                            <motion.span
                              layoutId="alpha-nav-pill"
                              className="absolute inset-0 rounded-lg bg-primary/[0.12] border border-primary/25"
                              transition={{ type: "spring", stiffness: 380, damping: 32 }}
                            />
                            <motion.span
                              layoutId="alpha-nav-bar"
                              className="absolute -left-3 top-1/2 -translate-y-1/2 h-5 w-[3px] rounded-full bg-primary shadow-[0_0_12px_2px] shadow-primary/50"
                              transition={{ type: "spring", stiffness: 380, damping: 32 }}
                            />
                          </>
                        )}
                        <it.icon className={cn(
                          "relative z-10 h-4 w-4 shrink-0 transition-colors",
                          view === it.key ? "text-primary" : "text-muted-foreground/70 group-hover:text-foreground/80",
                        )} />
                        <span className="relative z-10 truncate">{it.label}</span>
                        {it.scaffold && <Badge variant="outline" className="relative z-10 ml-auto text-[8px] tracking-widest text-muted-foreground/70">ROADMAP</Badge>}
                      </button>
                    ))}
                  </div>
                </motion.div>
              ))}
              <motion.div
                variants={navGroupVar}
                className="mx-2.5 rounded-lg border border-dashed p-3 text-[10px] leading-relaxed text-muted-foreground/70"
              >
                <div className="flex items-center gap-1.5 mb-1.5 font-semibold tracking-wider text-muted-foreground">
                  <Radio className="h-3 w-3" /> STATUS
                </div>
                Virtual research company. Human-approved paper trading; live trading disabled in code. Not investment advice.
              </motion.div>
            </motion.nav>
          </aside>
          {navOpen && <div className="fixed inset-0 z-20 bg-black/60 backdrop-blur-sm lg:hidden" onClick={() => setNavOpen(false)} />}

          {/* Main — ambient glow + grid, spring view transitions */}
          <main className="relative flex-1 min-w-0 bg-grid">
            <div className="hero-glow pointer-events-none absolute inset-x-0 top-0 h-72" />
            <motion.div
              key={view}
              className="relative p-4 sm:p-6 max-w-[1600px]"
              initial={{ opacity: 0, y: 14, scale: 0.996 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.38, ease: EASE_OUT }}
            >
              {view === "overview" && <Overview go={go} />}
              {view === "inv-finance" && <InvFinance />}
              {view === "inv-assignments" && <InvAssignments />}
              {view === "inv-reports" && <InvReports />}
              {view === "departments" && <DepartmentHQ />}
              {view === "managercomms" && <ManagerComms />}
              {view === "ledger" && <DecisionLedgerView />}
              {view === "skills" && <SkillsCentre />}
              {view === "training" && <TrainingCentre />}
              {view === "repo-sync" && <RepoSync />}
              {view === "github" && <GithubIntel />}
              {view === "budget" && <BudgetManagement />}
              {view === "trading-desk" && <TradingDesk refreshKey={refreshKey} />}
              {view === "learning" && <LearningIntelligence refreshKey={refreshKey} />}
              {view === "approvals" && <ApprovalCentre />}
              {view === "intraday" && <IntradayDesk />}
              {view === "marketlab" && <MarketLab onOpenRoom={(v) => go(v)} />}
              {view === "capital" && <CapitalManagement />}
              {view === "boss" && <BossDashboard />}
              {view === "chief" && <ChiefTrading />}
              {view === "companions" && <CompanionCenter />}
              {view === "pipeline" && <PipelineCenter />}
              {view === "suggestions" && <SuggestionsCenter />}
              {view === "pia" && <PiaCenter />}
              {view === "decision" && <DecisionCenter />}
              {view === "knowledge" && <KnowledgeCenter />}
              {view === "skill-center" && <SkillCenter />}
              {view === "discovery" && <DiscoveryCenter />}
              {view === "monitor" && <MarketMonitor />}
              {view === "scanner" && <Scanner onSendToCommittee={(s) => { setCommitteeSymbol(s); go("committee"); }} />}
              {view === "committee" && <Committee initialSymbol={committeeSymbol} onDecided={bump} />}
              {view === "recommendations" && <Recommendations onChanged={bump} />}
              {view === "paper" && <PaperTrading refreshKey={refreshKey} />}
              {view === "risk" && <RiskManagement onKilled={bump} />}
              {view === "leaderboard" && <Leaderboard />}
              {view === "regime" && <RegimeMonitor />}
              {view === "models" && <ModelPerformance />}
              {view === "fno" && <FnoResearch />}
              {view === "lab" && <BacktestingLab />}
              {view === "tournament" && <StrategyTournament />}
              {view === "providers" && <Providers />}
              {view === "mdat-overview" && <MdOverview />}
              {view === "mdat-providers" && <MdProviders />}
              {view === "mdat-live" && <MdLiveMonitor />}
              {view === "mdat-fno" && <MdFnoMonitor />}
              {view === "mdat-quality" && <MdQualityCentre />}
              {view === "mdat-history" && <MdHistoryCentre />}
              {view === "mdat-connections" && <MdConnections />}
              {view === "mdat-activity" && <MdAgentActivity />}
              {view === "audit" && <AuditLog />}
              {view === "calendar" && <EventCalendar />}
              {view === "settings" && <Settings />}
            </motion.div>
          </main>
        </div>

        {/* Footer */}
        <footer className="mt-auto border-t bg-card/40">
          <div className="px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Cpu className="h-3 w-3" />
              Project Alpha v1.0 — multi-agent AI research platform for personal use · <b>not investment advice</b> · not a SEBI-registered Research Analyst service · simulated fills only
            </span>
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3 w-3" />
              Data labeled MOCK / UNOFFICIAL / LIVE · deterministic risk engine · append-only audit trail
            </span>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
