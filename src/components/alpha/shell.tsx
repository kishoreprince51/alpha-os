"use client";

/**
 * AlphaShell — the single unified Alpha OS application shell.
 *
 * Replaces the two disjoint shells (OfficeApp + AlphaApp) with one product:
 *   - global header: brand, workspace tab bar, service chips, clock, mode,
 *     kill switch, command palette, theme
 *   - sidebar: 9 workspaces; the active workspace expands its sub-views
 *   - content: the active view (all 53 legacy view keys remain mapped;
 *     office tabs now live in the AI Office workspace)
 *   - deep links: #/workspace/view survives refresh and back/forward
 *
 * Every status and number comes from existing backend APIs. No fake data,
 * no invented order types, no live execution.
 */
import * as React from "react";
import { motion, MotionConfig } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import * as Dialog from "@radix-ui/react-dialog";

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
import { TradingTerminal } from "./terminal";
import { AiOfficeWorkspace } from "./ai-office";
import { api, EASE_OUT } from "./shared";

import {
  LayoutDashboard, Activity, ScanSearch, Gavel, ClipboardCheck, Wallet, ShieldCheck,
  Trophy, LineChart, CircleDot, Database, ScrollText, CalendarDays, Settings2,
  FlaskConical, Swords, Menu, X, ShieldAlert, Layers, Sun, Moon, Cpu, Sparkles,
  Radio, GitBranch, GraduationCap, Lock, Building2, BookOpenCheck, Timer, Plug,
  History, Users, IndianRupee, ClipboardList, FileText, BrainCircuit,
  CandlestickChart, Bot, Lightbulb, Brain, Search, Command, PanelLeftClose,
  PanelLeftOpen, Server, ChevronsUpDown, Bell, type LucideIcon,
} from "lucide-react";

type WorkspaceKey =
  | "overview" | "terminal" | "markets" | "quant" | "portfolio"
  | "risk" | "aioffice" | "activity" | "system";

type ViewDef = { key: string; label: string; icon: LucideIcon; scaffold?: boolean };
type WorkspaceDef = { key: WorkspaceKey; label: string; icon: LucideIcon; blurb: string; views: ViewDef[] };

const WORKSPACES: WorkspaceDef[] = [
  {
    key: "overview", label: "Overview", icon: LayoutDashboard,
    blurb: "Command center — equity, P&L, risk, regime",
    views: [{ key: "overview", label: "Overview", icon: LayoutDashboard }],
  },
  {
    key: "terminal", label: "Trading Terminal", icon: CandlestickChart,
    blurb: "Trading terminal, paper orders, intraday desk",
    views: [
      { key: "terminal", label: "Trading Terminal", icon: CandlestickChart },
      { key: "paper", label: "Paper Trading", icon: Wallet },
      { key: "intraday", label: "Intraday Desk", icon: Timer },
      { key: "trading-desk", label: "Senior Trader Desk", icon: BrainCircuit },
    ],
  },
  {
    key: "markets", label: "Markets & Research", icon: Activity,
    blurb: "Market intelligence, strategy research, AI committee, data quality",
    views: [
      { key: "marketlab", label: "Market Lab", icon: CandlestickChart },
      { key: "monitor", label: "Market Monitor", icon: Activity },
      { key: "scanner", label: "Stock Scanner", icon: ScanSearch },
      { key: "market-intel", label: "Market Intelligence", icon: Brain },
      { key: "fno", label: "F&O Intelligence", icon: Layers },
      { key: "calendar", label: "Event Calendar", icon: CalendarDays },
      { key: "regime", label: "Regime Monitor", icon: CircleDot },
      { key: "committee", label: "AI Committee", icon: Gavel },
      { key: "recommendations", label: "Recommendations", icon: ClipboardCheck },
      { key: "decision", label: "Decision Intelligence", icon: Cpu },
      { key: "pia", label: "PIA Dashboard", icon: Brain },
      { key: "suggestions", label: "Suggestions Centre", icon: Lightbulb },
      { key: "discovery", label: "Discovery Center", icon: ScanSearch },
      { key: "pipeline", label: "Pipeline Center", icon: GitBranch },
      { key: "mdat-overview", label: "MDE Overview", icon: Database },
      { key: "mdat-providers", label: "Provider Centre", icon: Plug },
      { key: "mdat-live", label: "Live Monitor", icon: Radio },
      { key: "mdat-fno", label: "F&O Monitor", icon: Layers },
      { key: "mdat-quality", label: "Data Quality", icon: ShieldCheck },
      { key: "mdat-history", label: "Historical Data", icon: History },
      { key: "mdat-connections", label: "API & Connections", icon: Plug },
      { key: "mdat-activity", label: "MDE Agent Activity", icon: Users },
    ],
  },
  {
    key: "quant", label: "Quant Lab", icon: FlaskConical,
    blurb: "Backtests, strategy tournament, model performance, learning",
    views: [
      { key: "lab", label: "Backtest Lab", icon: FlaskConical },
      { key: "tournament", label: "Tournament", icon: Swords, scaffold: true },
      { key: "models", label: "Model Performance", icon: LineChart },
      { key: "learning", label: "Learning Intelligence", icon: BrainCircuit },
    ],
  },
  {
    key: "portfolio", label: "Portfolio", icon: Wallet,
    blurb: "Capital, budgets, owner financials, reports",
    views: [
      { key: "capital", label: "Capital Management", icon: Wallet },
      { key: "budget", label: "Daily Budget", icon: IndianRupee },
      { key: "inv-finance", label: "Owner Financials", icon: IndianRupee },
      { key: "inv-assignments", label: "Assignments", icon: ClipboardList },
      { key: "inv-reports", label: "Day-End Reports", icon: FileText },
    ],
  },
  {
    key: "risk", label: "Risk Centre", icon: ShieldCheck,
    blurb: "Risk controls, kill switch, approvals",
    views: [
      { key: "risk", label: "Risk Management", icon: ShieldCheck },
      { key: "approvals", label: "Approval Centre", icon: Lock },
    ],
  },
  {
    key: "aioffice", label: "AI Office", icon: Building2,
    blurb: "Virtual office, agents, knowledge, skills",
    views: [
      { key: "office", label: "The Office", icon: Building2 },
      { key: "activity", label: "Live Activity", icon: Activity },
      { key: "noticeboard", label: "Noticeboard", icon: ClipboardList },
      { key: "telegram", label: "Telegram", icon: Radio },
      { key: "boss", label: "Boss Dashboard", icon: ShieldAlert },
      { key: "chief", label: "Chief Trading", icon: BrainCircuit },
      { key: "companions", label: "Companions", icon: Bot },
      { key: "departments", label: "Department HQ", icon: Building2 },
      { key: "managercomms", label: "CEO ↔ Managers", icon: Users },
      { key: "ledger", label: "Decision Ledger", icon: BookOpenCheck },
      { key: "knowledge", label: "Knowledge Center", icon: Database },
      { key: "skill-center", label: "Skill Center", icon: GraduationCap },
      { key: "skills", label: "Skills Centre", icon: Sparkles },
      { key: "training", label: "Training Centre", icon: GraduationCap },
      { key: "repo-sync", label: "Repository & Skills Sync", icon: GitBranch },
      { key: "github", label: "GitHub Intelligence", icon: GitBranch },
    ],
  },
  {
    key: "activity", label: "Activity & Reports", icon: ScrollText,
    blurb: "Operations, audit log, agent leaderboard",
    views: [
      { key: "operations", label: "Operations Center", icon: Server },
      { key: "audit", label: "Compliance & Audit", icon: ScrollText },
      { key: "leaderboard", label: "Agent Leaderboard", icon: Trophy },
    ],
  },
  {
    key: "system", label: "System & Settings", icon: Settings2,
    blurb: "Data providers and settings",
    views: [
      { key: "providers", label: "Data Providers", icon: Database },
      { key: "settings", label: "Settings", icon: Settings2 },
    ],
  },
];

const VIEW_WORKSPACE: Record<string, WorkspaceKey> = {};
const VIEW_LABEL: Record<string, string> = {};
for (const ws of WORKSPACES) {
  for (const v of ws.views) {
    VIEW_WORKSPACE[v.key] = ws.key;
    VIEW_LABEL[v.key] = v.label;
  }
}

const NAV_SEARCH_TERMS: Record<string, string> = {
  companions: "agent agents directory",
  leaderboard: "agent agents activity",
  marketlab: "instrument instruments symbols stocks strategies strategy research",
  scanner: "instrument instruments symbols stocks",
  models: "strategy strategies model models",
  "trading-desk": "strategy strategies research paper trading",
  "mdat-activity": "agent agents activity",
  terminal: "trade order ticket chart watchlist buy sell",
  office: "agents employees ceo meetings",
};

const chipVar = {
  hidden: { opacity: 0, y: -10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.4, ease: EASE_OUT } },
} as const;

const DEFAULT_WS: WorkspaceKey = "overview";
const DEFAULT_VIEW = "overview";

function parseHash(): { ws: WorkspaceKey; view: string } | null {
  if (typeof window === "undefined") return null;
  const m = window.location.hash.match(/^#\/([a-z]+)\/([a-z0-9-]+)$/i);
  if (!m) return null;
  const ws = m[1].toLowerCase() as WorkspaceKey;
  const view = m[2].toLowerCase();
  const def = WORKSPACES.find((w) => w.key === ws);
  if (!def || !def.views.some((v) => v.key === view)) return null;
  return { ws, view };
}

/* Live IST clock — terminal ambience */
function LiveClock() {
  const [now, setNow] = React.useState("--:--:--");
  React.useEffect(() => {
    const tick = () =>
      setNow(new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour12: false }));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <motion.span variants={chipVar} className="num hidden xl:inline-flex items-center gap-1.5 rounded-md border bg-card/60 px-2 py-1 text-[10px] text-muted-foreground tabular-nums">
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inline-flex h-full w-full animate-alpha-ping rounded-full bg-primary opacity-60" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-primary" />
      </span>
      {now} IST
    </motion.span>
  );
}

type StatusTone = "healthy" | "warning" | "unavailable";
type HealthComponent = { status: "UP" | "DEGRADED" | "DOWN" | "NOT_CONFIGURED"; operational: boolean };
type HealthSnapshot = {
  components?: {
    engine?: HealthComponent & { version?: string | null };
    llm?: HealthComponent & { selected?: string; breakerOpen?: boolean };
    marketData?: HealthComponent & { providersOperational?: number; providersEnabled?: number };
  };
  risk?: { killSwitch?: boolean };
};

function healthTone(component?: HealthComponent, requestFailed = false): StatusTone {
  if (requestFailed || component?.status === "DOWN") return "unavailable";
  if (component?.status === "UP" && component.operational) return "healthy";
  return "warning";
}

function StatusChip({ label, value, tone }: { label: string; value: string; tone: StatusTone }) {
  const dotColor =
    tone === "healthy" ? "bg-emerald-400" :
    tone === "warning" ? "bg-amber-400" : "bg-rose-400";
  return (
    <motion.span variants={chipVar} className="hidden lg:inline-flex items-center gap-1.5 rounded-md border bg-card/60 px-2 py-1 text-[10px] text-muted-foreground">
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
    try { localStorage.setItem("alpha-theme", next ? "dark" : "light"); } catch {}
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

export function AlphaShell() {
  const [ws, setWs] = React.useState<WorkspaceKey>(DEFAULT_WS);
  const [view, setView] = React.useState<string>(DEFAULT_VIEW);
  const [navOpen, setNavOpen] = React.useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);
  const [commandOpen, setCommandOpen] = React.useState(false);
  const [commandQuery, setCommandQuery] = React.useState("");
  const [instrumentResults, setInstrumentResults] = React.useState<Array<{ symbol: string; name: string; exchange: string }>>([]);
  const [instrumentError, setInstrumentError] = React.useState<string | null>(null);
  const [terminalSymbol, setTerminalSymbol] = React.useState<string | undefined>();
  const [marketLabSymbol, setMarketLabSymbol] = React.useState<string | undefined>();
  const [kill, setKill] = React.useState(false);
  const [health, setHealth] = React.useState<HealthSnapshot | null>(null);
  const [healthUnavailable, setHealthUnavailable] = React.useState(false);
  const [refreshKey, setRefreshKey] = React.useState(0);
  const [committeeSymbol, setCommitteeSymbol] = React.useState<string | undefined>();

  const bump = () => setRefreshKey((k) => k + 1);

  /* hash deep-link restore + back/forward */
  React.useEffect(() => {
    const apply = () => {
      const parsed = parseHash();
      if (parsed) { setWs(parsed.ws); setView(parsed.view); }
    };
    apply();
    window.addEventListener("hashchange", apply);
    return () => window.removeEventListener("hashchange", apply);
  }, []);

  /* persisted sidebar preference */
  React.useEffect(() => {
    try {
      const collapsed = window.localStorage.getItem("alpha-sidebar-collapsed") === "true";
      queueMicrotask(() => setSidebarCollapsed(collapsed));
    } catch {
      queueMicrotask(() => setSidebarCollapsed(false));
    }
  }, []);

  /* Ctrl/⌘+K */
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

  /* instrument search inside palette */
  React.useEffect(() => {
    const query = commandQuery.trim();
    if (query.length < 2) {
      queueMicrotask(() => { setInstrumentResults([]); setInstrumentError(null); });
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      api<{ instruments: Array<{ symbol: string; name: string; exchange: string }> }>(
        `/api/instruments?q=${encodeURIComponent(query)}`,
      )
        .then((result) => {
          if (active) { setInstrumentResults(result.instruments); setInstrumentError(null); }
        })
        .catch((error: unknown) => {
          if (active) {
            setInstrumentResults([]);
            setInstrumentError(error instanceof Error ? error.message : String(error));
          }
        });
    }, 180);
    return () => { active = false; window.clearTimeout(timer); };
  }, [commandQuery]);

  /* health snapshot */
  React.useEffect(() => {
    api<HealthSnapshot>("/api/health")
      .then((h) => {
        setHealth(h);
        setHealthUnavailable(false);
        setKill(!!h?.risk?.killSwitch);
      })
      .catch(() => setHealthUnavailable(true));
  }, [refreshKey]);

  const selectView = (nextWs: WorkspaceKey, nextView: string) => {
    setWs(nextWs);
    setView(nextView);
    setNavOpen(false);
    try {
      window.history.replaceState(null, "", `#/${nextWs}/${nextView}`);
    } catch {
      /* hash update is best-effort */
    }
  };

  const selectWorkspace = (nextWs: WorkspaceKey) => {
    const def = WORKSPACES.find((w) => w.key === nextWs);
    if (!def) return;
    selectView(nextWs, def.views[0].key);
  };

  /** Legacy callback used by existing components: resolve view key → workspace. */
  const go = (viewKey: string) => {
    const targetWs = VIEW_WORKSPACE[viewKey];
    if (!targetWs) return;
    selectView(targetWs, viewKey);
  };

  const activeWs = WORKSPACES.find((w) => w.key === ws) ?? WORKSPACES[0];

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
    typeof marketData?.providersOperational === "number" && typeof marketData?.providersEnabled === "number";
  const marketDataValue = healthUnavailable
    ? "unavailable"
    : marketData
      ? `${serviceValue(marketData)}${marketDataCountsAvailable ? ` · ${marketData.providersOperational}/${marketData.providersEnabled} providers` : ""}`
      : "checking";
  const engineValue = healthUnavailable
    ? "unavailable"
    : engine?.operational && engine.version ? engine.version : serviceValue(engine);

  const commandItems = WORKSPACES.flatMap((w) =>
    w.views.map((item) => ({
      ...item,
      workspace: w.key as WorkspaceKey,
      group: w.label,
      searchText: `${item.label} ${w.label} ${item.key} ${w.key} ${NAV_SEARCH_TERMS[item.key] ?? ""}`.toLowerCase(),
    })),
  ).filter((item) => item.searchText.includes(commandQuery.trim().toLowerCase()));

  const closeCommandPalette = () => {
    setCommandOpen(false);
    setCommandQuery("");
    setInstrumentResults([]);
    setInstrumentError(null);
  };

  const chooseInstrument = (symbol: string) => {
    setTerminalSymbol(symbol);
    selectView("terminal", "terminal");
    closeCommandPalette();
  };

  const toggleSidebar = () => {
    setSidebarCollapsed((collapsed) => {
      const next = !collapsed;
      try { window.localStorage.setItem("alpha-sidebar-collapsed", String(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const renderView = () => {
    switch (view) {
      case "overview": return <Overview go={go} />;
      case "terminal": return <TradingTerminal initialSymbol={terminalSymbol} onOpenPaper={() => selectView("terminal", "paper")} />;
      case "paper": return <PaperTrading refreshKey={refreshKey} />;
      case "intraday": return <IntradayDesk />;
      case "trading-desk": return <TradingDesk refreshKey={refreshKey} />;

      case "marketlab": return <MarketLab key={marketLabSymbol ?? "default"} initialSymbol={marketLabSymbol} onOpenRoom={(v: string) => go(v)} />;
      case "monitor": return <MarketMonitor />;
      case "scanner": return <Scanner onSendToCommittee={(s: string) => { setCommitteeSymbol(s); go("committee"); }} />;
      case "market-intel": return <MarketIntelligence />;
      case "fno": return <FnoResearch />;
      case "calendar": return <EventCalendar />;
      case "regime": return <RegimeMonitor />;
      case "mdat-overview": return <MdOverview />;
      case "mdat-providers": return <MdProviders />;
      case "mdat-live": return <MdLiveMonitor />;
      case "mdat-fno": return <MdFnoMonitor />;
      case "mdat-quality": return <MdQualityCentre />;
      case "mdat-history": return <MdHistoryCentre />;
      case "mdat-connections": return <MdConnections />;
      case "mdat-activity": return <MdAgentActivity />;

      case "committee": return <Committee initialSymbol={committeeSymbol} onDecided={bump} />;
      case "recommendations": return <Recommendations onChanged={bump} />;
      case "lab": return <BacktestingLab />;
      case "tournament": return <StrategyTournament />;
      case "models": return <ModelPerformance />;
      case "decision": return <DecisionCenter />;
      case "pia": return <PiaCenter />;
      case "suggestions": return <SuggestionsCenter />;
      case "discovery": return <DiscoveryCenter />;
      case "pipeline": return <PipelineCenter />;

      case "capital": return <CapitalManagement />;
      case "budget": return <BudgetManagement />;
      case "inv-finance": return <InvFinance />;
      case "inv-assignments": return <InvAssignments />;
      case "inv-reports": return <InvReports />;

      case "risk": return <RiskManagement onKilled={bump} />;
      case "approvals": return <ApprovalCentre />;

      case "office":
      case "noticeboard":
      case "telegram":
        return <AiOfficeWorkspace view={view} onGo={go} />;
      case "activity":
        // "activity" is the AI Office live activity view; the Activity &
        // Reports WORKSPACE uses "operations", "audit", etc.
        return <AiOfficeWorkspace view="activity" onGo={go} />;
      case "boss": return <BossDashboard />;
      case "chief": return <ChiefTrading />;
      case "companions": return <CompanionCenter />;
      case "departments": return <DepartmentHQ />;
      case "managercomms": return <ManagerComms />;
      case "ledger": return <DecisionLedgerView />;
      case "knowledge": return <KnowledgeCenter />;
      case "skill-center": return <SkillCenter />;
      case "skills": return <SkillsCentre />;
      case "training": return <TrainingCentre />;
      case "repo-sync": return <RepoSync />;
      case "github": return <GithubIntel />;

      case "operations": return <OperationsCenter />;
      case "audit": return <AuditLog />;
      case "leaderboard": return <Leaderboard />;
      case "learning": return <LearningIntelligence refreshKey={refreshKey} />;

      case "providers": return <Providers />;
      case "settings": return <Settings />;
      default: return <Overview go={go} />;
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col bg-background">
        <a
          href="#alpha-main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground"
        >
          Skip to main content
        </a>

        {/* ── global header ── */}
        <header className="glass sticky top-0 z-40 border-b">
          <div className="flex h-14 items-center gap-2.5 px-3 sm:px-5">
            <Button variant="ghost" size="icon" className="lg:hidden h-8 w-8" onClick={() => setNavOpen(!navOpen)} aria-label="Toggle navigation">
              {navOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </Button>
            <Button
              variant="ghost" size="icon" className="hidden h-8 w-8 lg:inline-flex"
              onClick={toggleSidebar}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </Button>

            <motion.button
              className="flex items-center gap-2.5 min-w-0 text-left"
              onClick={() => selectView("overview", "overview")}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.45, ease: EASE_OUT }}
            >
              <div className="relative h-8 w-8 shrink-0 rounded-lg bg-gradient-to-br from-cyan-400/25 via-blue-500/15 to-cyan-500/20 border border-cyan-400/30 flex items-center justify-center glow-primary">
                <Gavel className="h-4 w-4 text-cyan-500 dark:text-cyan-300" />
              </div>
              <div className="min-w-0">
                <div className="font-semibold text-[13px] leading-tight tracking-tight">
                  ALPHA OS
                  <span className="ml-1.5 inline-block h-1 w-1 rounded-full bg-primary align-middle" />
                </div>
                <div className="text-[10px] text-muted-foreground leading-tight tracking-wide">INDIAN MARKETS TERMINAL · NSE / BSE</div>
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
                <Badge variant="outline" className="hidden sm:inline-flex text-[9px] font-bold tracking-widest border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300">
                  PAPER · LIVE DISABLED
                </Badge>
              </motion.span>
              {kill && (
                <motion.span initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 320, damping: 22 }}>
                  <Badge variant="outline" className="text-[9px] font-bold tracking-widest border-rose-500/60 bg-rose-500/15 text-rose-600 dark:text-rose-300 animate-pulse">
                    <ShieldAlert className="h-3 w-3 mr-1" /> KILL SWITCH
                  </Badge>
                </motion.span>
              )}
              <motion.span variants={chipVar}>
                <Button
                  variant="outline" size="icon" className="h-8 w-8"
                  onClick={() => { selectView("aioffice", "activity"); setNavOpen(false); }}
                  aria-label="Open activity centre" title="Activity centre — live agent activity"
                >
                  <Bell className="h-3.5 w-3.5" />
                </Button>
              </motion.span>
              <motion.span variants={chipVar}>
                <Button
                  variant="outline" size="sm" className="h-8 gap-2 px-2.5 text-xs"
                  onClick={() => setCommandOpen(true)} aria-label="Open command palette"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">Search</span>
                  <kbd className="hidden rounded border bg-muted px-1 text-[9px] text-muted-foreground xl:inline">Ctrl K</kbd>
                </Button>
              </motion.span>
              <ThemeToggle />
            </motion.div>
          </div>

          {/* workspace tab bar (primary navigation) */}
          <div role="tablist" aria-label="Workspaces" className="flex items-center gap-1 overflow-x-auto border-t px-3 sm:px-5 lg:pl-[4.5rem]">
            {WORKSPACES.map((w) => (
              <button
                key={w.key}
                role="tab"
                data-workspace={w.key}
                aria-selected={ws === w.key}
                onClick={() => selectWorkspace(w.key)}
                className={cn(
                  "relative flex shrink-0 items-center gap-1.5 px-3 py-2.5 text-[12px] font-medium transition-colors",
                  ws === w.key ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <w.icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{w.label}</span>
                {ws === w.key && (
                  <motion.span
                    layoutId="alpha-workspace-underline"
                    className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary shadow-[0_0_10px_1px] shadow-primary/50"
                    transition={{ type: "spring", stiffness: 380, damping: 32 }}
                  />
                )}
              </button>
            ))}
          </div>
        </header>

        <div className="flex flex-1">
          {/* ── sidebar: workspaces + active workspace views ── */}
          <aside className={cn(
            "fixed inset-y-0 left-0 z-30 flex w-64 flex-col border-r bg-sidebar pt-16 transition-[width,transform] duration-300 lg:sticky lg:top-[97px] lg:h-[calc(100vh-97px)] lg:pt-0 lg:translate-x-0",
            sidebarCollapsed ? "lg:w-16" : "lg:w-64",
            navOpen ? "translate-x-0 shadow-2xl shadow-black/40" : "-translate-x-full",
          )}>
            <nav aria-label="Workspace navigation" className={cn("flex-1 overflow-y-auto py-3 pb-20 space-y-4", sidebarCollapsed ? "px-2" : "px-3")}>
              <div className={cn("text-[9px] font-bold uppercase tracking-[0.18em] text-muted-foreground/60", sidebarCollapsed ? "lg:sr-only" : "")}>Workspaces</div>
              <div className="space-y-0.5">
                {WORKSPACES.map((w) => (
                  <button
                    key={w.key}
                    onClick={() => selectWorkspace(w.key)}
                    title={sidebarCollapsed ? w.label : undefined}
                    aria-current={ws === w.key ? "page" : undefined}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors",
                      sidebarCollapsed && "lg:justify-center lg:px-0",
                      ws === w.key ? "bg-primary/[0.12] text-primary font-medium border border-primary/25" : "text-foreground/70 hover:bg-accent/60",
                    )}
                  >
                    <w.icon className={cn("h-4 w-4 shrink-0", ws === w.key ? "text-primary" : "text-muted-foreground/70")} aria-hidden="true" />
                    <span className={cn("truncate", sidebarCollapsed && "lg:hidden")}>{w.label}</span>
                  </button>
                ))}
              </div>

              <div className={cn("border-t pt-3", sidebarCollapsed && "lg:hidden")}>
                <div className="mb-1.5 flex items-center gap-1.5 px-2 text-[9px] font-bold uppercase tracking-[0.18em] text-muted-foreground/60">
                  <ChevronsUpDown className="h-3 w-3" aria-hidden="true" /> {activeWs.label}
                </div>
                <div className="space-y-0.5">
                  {activeWs.views.map((v) => (
                    <button
                      key={v.key}
                      data-view={v.key}
                      onClick={() => selectView(activeWs.key, v.key)}
                      aria-current={view === v.key ? "page" : undefined}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors",
                        view === v.key
                          ? "bg-primary/[0.10] text-primary font-medium"
                          : "text-foreground/65 hover:bg-accent/60 hover:text-foreground",
                      )}
                    >
                      <v.icon className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
                      <span className="truncate">{v.label}</span>
                      {v.scaffold && <Badge variant="outline" className="ml-auto text-[8px] tracking-widest text-muted-foreground/70">ROADMAP</Badge>}
                    </button>
                  ))}
                </div>
              </div>

              <div className={cn("mx-1 rounded-lg border border-dashed p-3 text-[10px] leading-relaxed text-muted-foreground/70", sidebarCollapsed && "lg:hidden")}>
                <div className="flex items-center gap-1.5 mb-1.5 font-semibold tracking-wider text-muted-foreground">
                  <Radio className="h-3 w-3" /> STATUS
                </div>
                Research-only AI office · paper trading only · live trading disabled in code. Not investment advice.
              </div>
            </nav>
          </aside>
          {navOpen && <div className="fixed inset-0 z-20 bg-black/60 backdrop-blur-sm lg:hidden" onClick={() => setNavOpen(false)} />}

          {/* ── main content ── */}
          <main id="alpha-main" className="relative flex-1 min-w-0 bg-grid">
            <div className="hero-glow pointer-events-none absolute inset-x-0 top-0 h-72" />
            <div className="relative mx-auto max-w-[1600px] p-4 sm:p-6">
              <div className="mb-4 flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
                <span>{activeWs.label}</span>
                <span aria-hidden="true">/</span>
                <span className="text-foreground/80">{VIEW_LABEL[view] ?? view}</span>
              </div>
              <motion.div
                key={view}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.32, ease: EASE_OUT }}
              >
                {renderView()}
              </motion.div>
            </div>
          </main>
        </div>

        {/* ── command palette ── */}
        <Dialog.Root open={commandOpen} onOpenChange={(open) => {
          setCommandOpen(open);
          if (!open) closeCommandPalette();
        }}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
            <Dialog.Content className="fixed left-1/2 top-[12vh] z-50 w-[min(94vw,42rem)] -translate-x-1/2 overflow-hidden rounded-xl border bg-popover shadow-2xl outline-none">
              <Dialog.Title className="sr-only">Alpha OS command palette</Dialog.Title>
              <Dialog.Description className="sr-only">
                Search application sections or open an instrument in the Trading Terminal.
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
                    <h2 className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">Instruments → Trading Terminal</h2>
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
                  <section aria-label="Workspaces and views">
                    <h2 className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">Workspaces &amp; views</h2>
                    {commandItems.map((item) => (
                      <button
                        key={`${item.workspace}/${item.key}`}
                        onClick={() => { selectView(item.workspace, item.key); closeCommandPalette(); }}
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
                  <p className="px-2 py-6 text-center text-sm text-muted-foreground">No matching views or instruments.</p>
                )}
                {commandQuery.trim().length < 2 && !commandItems.length && (
                  <p className="px-2 py-6 text-center text-sm text-muted-foreground">Type at least two characters to search.</p>
                )}
              </div>
              <div className="flex items-center justify-between border-t px-3 py-2 text-[10px] text-muted-foreground">
                <span>Views open in place. Instruments open the Trading Terminal. Data comes from the stored instrument master.</span>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="sm" className="h-7">Close</Button>
                </Dialog.Close>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

        {/* footer */}
        <footer className="mt-auto border-t bg-card/40">
          <div className="px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 text-[10px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Cpu className="h-3 w-3" />
              Alpha OS — Indian quantitative trading terminal &amp; AI investment research office · <b>not investment advice</b> · not a SEBI-registered Research Analyst service · simulated fills only
            </span>
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3 w-3" />
              Data labelled MOCK / UNOFFICIAL / LIVE · deterministic risk engine · append-only audit trail · live trading disabled in code
            </span>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
