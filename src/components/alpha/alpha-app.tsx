"use client";

import * as React from "react";
import { motion, MotionConfig } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { Overview } from "./overview";
import { OperationsCenter } from "./operations-center";
import { MarketMonitor } from "./market-monitor";
import { Scanner } from "./scanner";
import { Committee } from "./committee";
import { Recommendations } from "./recommendations";
import { PaperTrading } from "./paper";
import { RiskManagement } from "./risk";
import { Leaderboard } from "./leaderboard";
import { Providers, AuditLog, EventCalendar, Settings } from "./system";
import { RegimeMonitor, ModelPerformance, FnoResearch, BacktestingLab, StrategyTournament } from "./intelligence";
import { MarketIntelligence } from "./market-intelligence";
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
  BrainCircuit, CandlestickChart, Bot, Lightbulb, Brain, Search, Command,
  PanelLeftClose, PanelLeftOpen, Server,
} from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";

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
    { key: "operations", label: "Operations Center", icon: Server },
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
    { key: "market-intel", label: "Market Intelligence", icon: Brain },
    { key: "fno", label: "F&O Intelligence", icon: Layers },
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
    { key: "lab", label: "Backtest Lab", icon: FlaskConical },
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

const NAV_SEARCH_TERMS: Record<string, string> = {
  companions: "agent agents directory",
  leaderboard: "agent agents activity",
  marketlab: "instrument instruments symbols stocks strategies strategy research",
  scanner: "instrument instruments symbols stocks",
  models: "strategy strategies model models",
  "trading-desk": "strategy strategies research paper trading",
  "mdat-activity": "agent agents activity",
};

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

type StatusTone = "healthy" | "warning" | "unavailable";
type HealthComponent = {
  status: "UP" | "DEGRADED" | "DOWN" | "NOT_CONFIGURED";
  operational: boolean;
};
type HealthSnapshot = {
  components?: {
    engine?: HealthComponent & { version?: string | null };
    llm?: HealthComponent & { selected?: string; breakerOpen?: boolean };
    marketData?: HealthComponent & {
      providersOperational?: number;
      providersEnabled?: number;
    };
  };
  risk?: { killSwitch?: boolean };
};

function healthTone(component?: HealthComponent, requestFailed = false): StatusTone {
  if (requestFailed || component?.status === "DOWN") return "unavailable";
  if (component?.status === "UP" && component.operational) return "healthy";
  return "warning";
}

/* System status chip */
function StatusChip({ label, value, tone }: { label: string; value: string; tone: StatusTone }) {
  const dotColor =
    tone === "healthy" ? "bg-emerald-400" :
    tone === "warning" ? "bg-amber-400" :
    "bg-rose-400";

  return (
    <motion.span variants={chipVar} className="hidden md:inline-flex items-center gap-1.5 rounded-md border bg-card/60 px-2 py-1 text-[10px] text-muted-foreground">
      <span className="relative flex h-1.5 w-1.5">
        {tone === "healthy" && <span className={cn("absolute inline-flex h-full w-full animate-alpha-ping rounded-full", dotColor, "opacity-60")} />}
        <span className={cn("relative inline-flex h-1.5 w-1.5 rounded-full", dotColor)} />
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
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);
  const [commandOpen, setCommandOpen] = React.useState(false);
  const [commandQuery, setCommandQuery] = React.useState("");
  const [instrumentResults, setInstrumentResults] = React.useState<Array<{ symbol: string; name: string; exchange: string }>>([]);
  const [instrumentError, setInstrumentError] = React.useState<string | null>(null);
  const [marketLabSymbol, setMarketLabSymbol] = React.useState<string | undefined>();
  const [kill, setKill] = React.useState(false);
  const [health, setHealth] = React.useState<HealthSnapshot | null>(null);
  const [healthUnavailable, setHealthUnavailable] = React.useState(false);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [committeeSymbol, setCommitteeSymbol] = React.useState<string | undefined>();
  const { toast } = useToast();

  const go = (v: string) => { setView(v); setNavOpen(false); };
  const bump = () => setRefreshKey((k) => k + 1);

  React.useEffect(() => {
    try {
      const collapsed = window.localStorage.getItem("alpha-sidebar-collapsed") === "true";
      queueMicrotask(() => setSidebarCollapsed(collapsed));
    } catch {
      queueMicrotask(() => setSidebarCollapsed(false));
    }
  }, []);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  React.useEffect(() => {
    const query = commandQuery.trim();
    if (query.length < 2) {
      queueMicrotask(() => {
        setInstrumentResults([]);
        setInstrumentError(null);
      });
      return;
    }

    let active = true;
    const timer = window.setTimeout(() => {
      api<{ instruments: Array<{ symbol: string; name: string; exchange: string }> }>(
        `/api/instruments?q=${encodeURIComponent(query)}`,
      )
        .then((result) => {
          if (active) {
            setInstrumentResults(result.instruments);
            setInstrumentError(null);
          }
        })
        .catch((error: unknown) => {
          if (active) {
            setInstrumentResults([]);
            setInstrumentError(error instanceof Error ? error.message : String(error));
          }
        });
    }, 180);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [commandQuery]);

  React.useEffect(() => {
    api<HealthSnapshot>("/api/health")
      .then((h) => {
        setHealth(h);
        setHealthUnavailable(false);
        setKill(!!h?.risk?.killSwitch);
      })
      .catch(() => {
        setHealthUnavailable(true);
      });
  }, [refreshKey]);

  const engine = health?.components?.engine;
  const llm = health?.components?.llm;
  const marketData = health?.components?.marketData;
  const serviceValue = (component?: HealthComponent) => {
    if (!component) return healthUnavailable ? "unavailable" : "checking";
    if (component.status === "UP" && component.operational) return "up";
    if (component.status === "UP") return "unverified";
    return component.status.toLowerCase();
  };
  const llmValue = healthUnavailable
    ? "unavailable"
    : !llm
    ? "checking"
    : llm.status === "NOT_CONFIGURED"
      ? "not configured"
      : `${llm.selected?.toUpperCase() ?? "LLM"} · ${serviceValue(llm)}`;
  const marketDataCountsAvailable =
    typeof marketData?.providersOperational === "number" &&
    typeof marketData.providersEnabled === "number";
  const marketDataValue = healthUnavailable
    ? "unavailable"
    : marketData
    ? `${serviceValue(marketData)}${marketDataCountsAvailable ? ` · ${marketData.providersOperational}/${marketData.providersEnabled} providers` : ""}`
    : "checking";
  const engineValue = healthUnavailable
    ? "unavailable"
    : engine?.operational && engine.version ? engine.version : serviceValue(engine);
  const commandItems = NAV.flatMap((group) =>
    group.items.map((item) => ({
      ...item,
      group: group.group,
      searchText: `${item.label} ${group.group} ${item.key} ${NAV_SEARCH_TERMS[item.key] ?? ""}`,
    })),
  ).filter((item) => item.searchText.toLowerCase().includes(commandQuery.trim().toLowerCase()));

  const closeCommandPalette = () => {
    setCommandOpen(false);
    setCommandQuery("");
    setInstrumentResults([]);
    setInstrumentError(null);
  };

  const chooseInstrument = (symbol: string) => {
    setMarketLabSymbol(symbol);
    go("marketlab");
    closeCommandPalette();
  };

  const toggleSidebar = () => {
    setSidebarCollapsed((collapsed) => {
      const next = !collapsed;
      try {
        window.localStorage.setItem("alpha-sidebar-collapsed", String(next));
      } catch {
        // The layout remains usable when browser storage is unavailable.
      }
      return next;
    });
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col bg-background">
        {/* Top bar — frosted glass */}
        <header className="glass sticky top-0 z-40 border-b">
          <div className="flex h-14 items-center gap-2.5 px-3 sm:px-5">
            <Button variant="ghost" size="icon" className="lg:hidden h-8 w-8" onClick={() => setNavOpen(!navOpen)} aria-label="Toggle navigation">
              {navOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="hidden h-8 w-8 lg:inline-flex"
              onClick={toggleSidebar}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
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
              <StatusChip label="ENGINE" value={engineValue} tone={healthTone(engine, healthUnavailable)} />
              <StatusChip label="LLM" value={llmValue} tone={healthTone(llm, healthUnavailable)} />
              <StatusChip label="DATA" value={marketDataValue} tone={healthTone(marketData, healthUnavailable)} />
              <LiveClock />
              <motion.span variants={chipVar}>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-2 px-2.5 text-xs"
                  onClick={() => setCommandOpen(true)}
                  aria-label="Open command palette"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">Search</span>
                  <kbd className="hidden rounded border bg-muted px-1 text-[9px] text-muted-foreground xl:inline">Ctrl K</kbd>
                </Button>
              </motion.span>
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
            "fixed inset-y-0 left-0 z-30 w-64 border-r bg-sidebar pt-14 transition-[width,transform] duration-300 lg:sticky lg:top-14 lg:h-[calc(100vh-3.5rem)] lg:pt-0 lg:translate-x-0",
            sidebarCollapsed ? "lg:w-16" : "lg:w-64",
            navOpen ? "translate-x-0 shadow-2xl shadow-black/40" : "-translate-x-full",
          )}>
            <motion.nav
              className={cn("h-full overflow-y-auto py-4 pb-20 space-y-5", sidebarCollapsed ? "px-2 lg:px-2" : "px-3")}
              initial="hidden"
              animate="show"
              variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05, delayChildren: 0.08 } } }}
            >
              {NAV.map((g) => (
                <motion.div key={g.group} variants={navGroupVar}>
                  <div className={cn("mb-1.5 px-2.5 text-[9px] font-bold uppercase tracking-[0.18em] text-muted-foreground/60", sidebarCollapsed && "lg:sr-only")}>{g.group}</div>
                  <div className="space-y-0.5">
                    {g.items.map((it) => (
                      <button
                        key={it.key}
                        onClick={() => go(it.key)}
                        title={sidebarCollapsed ? it.label : undefined}
                        aria-current={view === it.key ? "page" : undefined}
                        className={cn(
                          "relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors duration-200 group",
                          sidebarCollapsed && "lg:justify-center lg:px-0",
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
                        <span className={cn("relative z-10 truncate", sidebarCollapsed && "lg:hidden")}>{it.label}</span>
                        {it.scaffold && <Badge variant="outline" className={cn("relative z-10 ml-auto text-[8px] tracking-widest text-muted-foreground/70", sidebarCollapsed && "lg:hidden")}>ROADMAP</Badge>}
                      </button>
                    ))}
                  </div>
                </motion.div>
              ))}
              <motion.div
                variants={navGroupVar}
                className={cn("mx-2.5 rounded-lg border border-dashed p-3 text-[10px] leading-relaxed text-muted-foreground/70", sidebarCollapsed && "lg:hidden")}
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
              {view === "operations" && <OperationsCenter />}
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
              {view === "marketlab" && <MarketLab key={marketLabSymbol ?? "default"} initialSymbol={marketLabSymbol} onOpenRoom={(v) => go(v)} />}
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
              {view === "market-intel" && <MarketIntelligence />}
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

        <Dialog.Root open={commandOpen} onOpenChange={(open) => {
          setCommandOpen(open);
          if (!open) closeCommandPalette();
        }}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
            <Dialog.Content className="fixed left-1/2 top-[12vh] z-50 w-[min(94vw,42rem)] -translate-x-1/2 overflow-hidden rounded-xl border bg-popover shadow-2xl outline-none">
              <Dialog.Title className="sr-only">Alpha OS command palette</Dialog.Title>
              <Dialog.Description className="sr-only">
                Search application sections or open an instrument from the instrument master.
              </Dialog.Description>
              <div className="flex items-center gap-3 border-b px-4">
                <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <input
                  autoFocus
                  value={commandQuery}
                  onChange={(event) => setCommandQuery(event.target.value)}
                  placeholder="Search pages, agents, strategies, or instruments…"
                  className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                  aria-label="Search Alpha OS"
                />
                <kbd className="hidden items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground sm:inline-flex">
                  <Command className="h-3 w-3" /> K
                </kbd>
              </div>
              <div className="max-h-[min(64vh,32rem)] overflow-y-auto p-2">
                {instrumentResults.length > 0 && (
                  <section aria-label="Instruments">
                    <h2 className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">Instruments</h2>
                    {instrumentResults.map((instrument) => (
                      <button
                        key={instrument.symbol}
                        onClick={() => chooseInstrument(instrument.symbol)}
                        className="flex w-full items-center justify-between rounded-md px-2 py-2 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="min-w-0">
                          <span className="num font-medium">{instrument.symbol}</span>
                          <span className="ml-2 truncate text-muted-foreground">{instrument.name}</span>
                        </span>
                        <span className="ml-3 shrink-0 text-[10px] text-muted-foreground">{instrument.exchange}</span>
                      </button>
                    ))}
                  </section>
                )}
                {instrumentError && (
                  <p role="alert" className="px-2 py-2 text-xs text-destructive">
                    Instrument search failed: {instrumentError}
                  </p>
                )}
                {commandItems.length > 0 && (
                  <section aria-label="Application sections">
                    <h2 className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">Application</h2>
                    {commandItems.map((item) => (
                      <button
                        key={item.key}
                        onClick={() => { go(item.key); closeCommandPalette(); }}
                        className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <item.icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        <span className="hidden text-[10px] text-muted-foreground sm:inline">{item.group}</span>
                        {item.scaffold && <Badge variant="outline" className="text-[8px] tracking-widest text-muted-foreground/70">ROADMAP</Badge>}
                      </button>
                    ))}
                  </section>
                )}
                {commandQuery.trim().length >= 2 && !instrumentResults.length && !commandItems.length && !instrumentError && (
                  <p className="px-2 py-6 text-center text-sm text-muted-foreground">No matching sections or instruments.</p>
                )}
                {commandQuery.trim().length < 2 && !commandItems.length && (
                  <p className="px-2 py-6 text-center text-sm text-muted-foreground">Type at least two characters to search.</p>
                )}
              </div>
              <div className="flex items-center justify-between border-t px-3 py-2 text-[10px] text-muted-foreground">
                <span>Navigation uses current application views; instruments come from the stored instrument master.</span>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="sm" className="h-7">Close</Button>
                </Dialog.Close>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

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
