/**
 * AI OFFICE ROSTER — Alpha 3.0: the company's 19 departments, managers and
 * specialist employees. Pure data: imported by server (state computation) and
 * client (scene / directory). States are ALWAYS derived from real backend
 * activity — never invented here.
 *
 * Presence model (honest by design):
 *  - `desk` != null → the agent works on the isometric office floor (13 core
 *    research agents + the 5 Skills Lab agents). Desk coords are % on the
 *    1600x900 scene.
 *  - `desk` == null → the agent sits in the department annex (back office).
 *    Real rows, real tasks, real messages — rendered in Department HQ and the
 *    Agent Directory, not as isometric avatars. No fake floor presence.
 */

export type AgentRole =
  // core floor (existing v2.5 roles — all preserved)
  | "MASTER_MANAGER" | "MARKET_ANALYST" | "NEWS_ANALYST" | "TECHNICAL_ANALYST"
  | "FUNDAMENTAL_ANALYST" | "QUANT_ANALYST" | "KRONOS_SPECIALIST" | "FNO_SPECIALIST"
  | "BULL_RESEARCHER" | "BEAR_RESEARCHER" | "RISK_MANAGER" | "RED_TEAM"
  | "OPERATIONS_MANAGER"
  // Alpha 3.0 — skills lab (on-floor, upper annex next to the CEO cabin)
  | "SKILLS_DEV_MANAGER" | "GITHUB_DISCOVERY_AGENT" | "SKILLS_EVALUATION_AGENT"
  | "SKILL_TRAINER_AGENT" | "SKILLS_VERSION_AGENT"
  // Alpha 3.0 — annex managers + specialists
  | "MARKET_INTEL_MANAGER" | "EXECUTIVE_ASSISTANT" | "DATA_ENG_MANAGER" | "API_INTEGRATION_AGENT" | "DATA_VALIDATION_AGENT"
  | "DATA_SOURCE_DISCOVERY_AGENT" | "LIVE_MARKET_DATA_AGENT" | "HISTORICAL_DATA_AGENT" | "FNO_DATA_AGENT"
  | "DATA_NORMALISATION_AGENT" | "DATA_STORAGE_AGENT"
  | "MICROSTRUCTURE_MANAGER" | "LIQUIDITY_ANALYST" | "ORDERBOOK_ANALYST"
  | "TECH_RESEARCH_MANAGER" | "PRICE_ACTION_ANALYST"
  | "FUND_RESEARCH_MANAGER" | "VALUATION_ANALYST"
  | "QUANT_MANAGER" | "DERIVATIVES_MANAGER" | "PORTFOLIO_MANAGER"
  | "STRATEGY_MANAGER" | "MOMENTUM_ANALYST" | "MEAN_REVERSION_ANALYST"
  | "VALIDATION_MANAGER" | "WALK_FORWARD_ANALYST"
  | "SIMULATION_MANAGER" | "BACKTEST_ENGINEER"
  | "MACRO_MANAGER" | "GLOBAL_MARKETS_ANALYST"
  | "CORP_INTEL_MANAGER" | "EARNINGS_ANALYST"
  | "COMPLIANCE_MANAGER" | "REGULATORY_WATCHDOG"
  | "AI_RESEARCH_MANAGER" | "MODEL_DRIFT_ANALYST"
  | "TECH_KNOWLEDGE_MANAGER" | "QA_AGENT" | "SECURITY_AUDITOR";

export type DeptKey =
  | "EXEC" | "MARKET_INTEL" | "DATA_ENG" | "MICROSTRUCTURE" | "TECH_RESEARCH"
  | "FUND_RESEARCH" | "QUANT_RESEARCH" | "FNO_RESEARCH" | "RISK_MGMT"
  | "PORTFOLIO" | "STRATEGY_RESEARCH" | "STRATEGY_VALIDATION" | "BACKTESTING"
  | "MACRO" | "CORP_INTEL" | "COMPLIANCE" | "AI_RESEARCH" | "KNOWLEDGE_QA"
  | "SKILLS_LAB";

export type Desk = { x: number; y: number }; // % coords on the 1600x900 scene

export interface RosterEntry {
  role: AgentRole;
  name: string; // display name
  title: string; // job title
  dept: DeptKey;
  desk: Desk | null; // null = department annex (not on the isometric floor)
  accent: string; // avatar accent color
  hair: string;
  skin: string;
  woman?: boolean;
  reports: "CEO";
}

/** The 19 departments (prompt §5 table), in company order. */
export const DEPARTMENTS: Record<DeptKey, { label: string; sign: string; blurb: string; room: string }> = {
  EXEC: { label: "Executive Management", sign: "EXECUTIVE MANAGEMENT", blurb: "Company coordination, performance and decision reporting.", room: "operations" },
  MARKET_INTEL: { label: "Market Intelligence", sign: "MARKET INTELLIGENCE", blurb: "Market scanner, live market analyst, news analyst.", room: "market" },
  DATA_ENG: { label: "Market Data Engineering", sign: "DATA ENGINEERING", blurb: "API integration, WebSockets, data validation and collection.", room: "annex" },
  MICROSTRUCTURE: { label: "Market Microstructure", sign: "MICROSTRUCTURE", blurb: "Liquidity, spread, volume profile and order book.", room: "annex" },
  TECH_RESEARCH: { label: "Technical Research", sign: "TECHNICAL RESEARCH", blurb: "Indicators, price action, chart patterns and trends.", room: "research" },
  FUND_RESEARCH: { label: "Fundamental Research", sign: "FUNDAMENTAL RESEARCH", blurb: "Financial statements, valuation and company research.", room: "research" },
  QUANT_RESEARCH: { label: "Quantitative Research", sign: "QUANTITATIVE RESEARCH", blurb: "Statistics, quantitative models and probability.", room: "quant" },
  FNO_RESEARCH: { label: "F&O and Options Research", sign: "F&O RESEARCH", blurb: "Options chain, Greeks, IV, expiry and OI.", room: "fno" },
  RISK_MGMT: { label: "Risk Management", sign: "RISK MANAGEMENT", blurb: "Position sizing, drawdown, exposure and stress testing.", room: "risk" },
  PORTFOLIO: { label: "Portfolio Construction", sign: "PORTFOLIO CONSTRUCTION", blurb: "Capital allocation, correlation and diversification.", room: "committee" },
  STRATEGY_RESEARCH: { label: "Strategy Research", sign: "STRATEGY RESEARCH", blurb: "Momentum, mean reversion, breakout and strategy design.", room: "annex" },
  STRATEGY_VALIDATION: { label: "Strategy Validation", sign: "STRATEGY VALIDATION", blurb: "Walk-forward testing, out-of-sample validation and overfitting.", room: "annex" },
  BACKTESTING: { label: "Backtesting and Simulation", sign: "BACKTESTING & SIMULATION", blurb: "Historical simulation, paper trading and execution simulation.", room: "annex" },
  MACRO: { label: "Macro Economics and Global Markets", sign: "MACRO & GLOBAL MARKETS", blurb: "RBI, global markets, currencies and economic calendar.", room: "market" },
  CORP_INTEL: { label: "Corporate Intelligence", sign: "CORPORATE INTELLIGENCE", blurb: "Earnings, corporate actions and institutional disclosures.", room: "annex" },
  COMPLIANCE: { label: "Regulatory and Compliance Intelligence", sign: "REGULATORY & COMPLIANCE", blurb: "SEBI, NSE, BSE and broker API monitoring.", room: "annex" },
  AI_RESEARCH: { label: "AI Model and Agent Research", sign: "AI MODEL & AGENT RESEARCH", blurb: "Model research, forecasting evaluation and model drift.", room: "quant" },
  KNOWLEDGE_QA: { label: "Knowledge Management, QA, Security and Observability", sign: "KNOWLEDGE, QA & SECURITY", blurb: "QA, security, observability, documentation and dependency audits.", room: "operations" },
  SKILLS_LAB: { label: "Skills Intelligence and Agent Development", sign: "SKILLS INTELLIGENCE & AGENT DEVELOPMENT", blurb: "GitHub discovery, skill evaluation, assignment, agent training and upgrades.", room: "skills" },
};

/** Department order + manager mapping (single source of truth for the DB seed). */
export const DEPT_SEQ: Array<{ key: DeptKey; manager: AgentRole }> = [
  { key: "EXEC", manager: "OPERATIONS_MANAGER" },
  { key: "MARKET_INTEL", manager: "MARKET_INTEL_MANAGER" },
  { key: "DATA_ENG", manager: "DATA_ENG_MANAGER" },
  { key: "MICROSTRUCTURE", manager: "MICROSTRUCTURE_MANAGER" },
  { key: "TECH_RESEARCH", manager: "TECH_RESEARCH_MANAGER" },
  { key: "FUND_RESEARCH", manager: "FUND_RESEARCH_MANAGER" },
  { key: "QUANT_RESEARCH", manager: "QUANT_MANAGER" },
  { key: "FNO_RESEARCH", manager: "DERIVATIVES_MANAGER" },
  { key: "RISK_MGMT", manager: "RISK_MANAGER" },
  { key: "PORTFOLIO", manager: "PORTFOLIO_MANAGER" },
  { key: "STRATEGY_RESEARCH", manager: "STRATEGY_MANAGER" },
  { key: "STRATEGY_VALIDATION", manager: "VALIDATION_MANAGER" },
  { key: "BACKTESTING", manager: "SIMULATION_MANAGER" },
  { key: "MACRO", manager: "MACRO_MANAGER" },
  { key: "CORP_INTEL", manager: "CORP_INTEL_MANAGER" },
  { key: "COMPLIANCE", manager: "COMPLIANCE_MANAGER" },
  { key: "AI_RESEARCH", manager: "AI_RESEARCH_MANAGER" },
  { key: "KNOWLEDGE_QA", manager: "TECH_KNOWLEDGE_MANAGER" },
  { key: "SKILLS_LAB", manager: "SKILLS_DEV_MANAGER" },
];

export const ROSTER: RosterEntry[] = [
  // ── CEO ──
  { role: "MASTER_MANAGER", name: "The CEO", title: "Chief Investment Officer", dept: "EXEC", desk: { x: 86.5, y: 27 }, accent: "#f59e0b", hair: "#1e293b", skin: "#e8b48c", reports: "CEO" },
  // ── Market Intelligence (floor) ──
  { role: "MARKET_ANALYST", name: "Arjun", title: "Market Analyst", dept: "MARKET_INTEL", desk: { x: 9, y: 33 }, accent: "#38bdf8", hair: "#27272a", skin: "#d9a06c", reports: "CEO" },
  { role: "NEWS_ANALYST", name: "Priya", title: "News & Intelligence Analyst", dept: "MARKET_INTEL", desk: { x: 19, y: 33 }, accent: "#f472b6", hair: "#3f2d20", skin: "#e8b48c", woman: true, reports: "CEO" },
  { role: "MARKET_INTEL_MANAGER", name: "Rajesh", title: "Market Intelligence Manager", dept: "MARKET_INTEL", desk: null, accent: "#60a5fa", hair: "#1f2937", skin: "#c68642", reports: "CEO" },
  // ── Technical Research (floor) ──
  { role: "TECHNICAL_ANALYST", name: "Vikram", title: "Technical Analyst", dept: "TECH_RESEARCH", desk: { x: 9, y: 63 }, accent: "#a78bfa", hair: "#1c1917", skin: "#c68642", reports: "CEO" },
  { role: "TECH_RESEARCH_MANAGER", name: "Suresh", title: "Technical Research Manager", dept: "TECH_RESEARCH", desk: null, accent: "#8b5cf6", hair: "#111827", skin: "#d9a06c", reports: "CEO" },
  { role: "PRICE_ACTION_ANALYST", name: "Nikhil", title: "Price Action & Chart Pattern Analyst", dept: "TECH_RESEARCH", desk: null, accent: "#c4b5fd", hair: "#1e1b4b", skin: "#e8b48c", reports: "CEO" },
  // ── Fundamental Research ──
  { role: "FUNDAMENTAL_ANALYST", name: "Meera", title: "Fundamental Analyst", dept: "FUND_RESEARCH", desk: { x: 19, y: 63 }, accent: "#34d399", hair: "#292524", skin: "#e8b48c", woman: true, reports: "CEO" },
  { role: "FUND_RESEARCH_MANAGER", name: "Lakshmi", title: "Fundamental Research Manager", dept: "FUND_RESEARCH", desk: null, accent: "#10b981", hair: "#064e3b", skin: "#c68642", woman: true, reports: "CEO" },
  { role: "VALUATION_ANALYST", name: "Ramesh", title: "Valuation Analyst", dept: "FUND_RESEARCH", desk: null, accent: "#6ee7b7", hair: "#374151", skin: "#d9a06c", reports: "CEO" },
  // ── Quantitative Research (floor) ──
  { role: "QUANT_ANALYST", name: "Rohan", title: "Quantitative Analyst", dept: "QUANT_RESEARCH", desk: { x: 32, y: 33 }, accent: "#22d3ee", hair: "#312e81", skin: "#d9a06c", reports: "CEO" },
  { role: "KRONOS_SPECIALIST", name: "Kavya", title: "Kronos Forecasting Specialist", dept: "QUANT_RESEARCH", desk: { x: 38.5, y: 36.5 }, accent: "#c084fc", hair: "#1e1b4b", skin: "#c68642", woman: true, reports: "CEO" },
  { role: "QUANT_MANAGER", name: "Dr. Anand", title: "Quant Manager", dept: "QUANT_RESEARCH", desk: null, accent: "#0891b2", hair: "#0f172a", skin: "#e8b48c", reports: "CEO" },
  // ── F&O Research (floor) ──
  { role: "FNO_SPECIALIST", name: "Karan", title: "F&O Specialist", dept: "FNO_RESEARCH", desk: { x: 9, y: 93.5 }, accent: "#fb923c", hair: "#0c0a09", skin: "#e8b48c", reports: "CEO" },
  { role: "DERIVATIVES_MANAGER", name: "Sanjay", title: "Derivatives Manager", dept: "FNO_RESEARCH", desk: null, accent: "#f97316", hair: "#431407", skin: "#c68642", reports: "CEO" },
  // ── Portfolio Construction (committee floor) ──
  { role: "BULL_RESEARCHER", name: "Aditya", title: "Bull Researcher", dept: "PORTFOLIO", desk: { x: 50, y: 62 }, accent: "#4ade80", hair: "#78350f", skin: "#c68642", reports: "CEO" },
  { role: "BEAR_RESEARCHER", name: "Neha", title: "Bear Researcher", dept: "PORTFOLIO", desk: { x: 57.5, y: 62 }, accent: "#f87171", hair: "#18181b", skin: "#e8b48c", woman: true, reports: "CEO" },
  { role: "PORTFOLIO_MANAGER", name: "Gita", title: "Portfolio Manager", dept: "PORTFOLIO", desk: null, accent: "#2dd4bf", hair: "#134e4a", skin: "#d9a06c", woman: true, reports: "CEO" },
  // ── Risk Management (floor) ──
  { role: "RISK_MANAGER", name: "Sunita", title: "Chief Risk Officer", dept: "RISK_MGMT", desk: { x: 34.5, y: 93.5 }, accent: "#facc15", hair: "#292524", skin: "#d9a06c", woman: true, reports: "CEO" },
  // ── Executive Management (floor: Dev keeps his desk) ──
  { role: "OPERATIONS_MANAGER", name: "Dev", title: "Chief Operating Manager", dept: "EXEC", desk: { x: 22, y: 93.5 }, accent: "#94a3b8", hair: "#3f2d20", skin: "#c68642", reports: "CEO" },
  { role: "EXECUTIVE_ASSISTANT", name: "Tara", title: "Executive Assistant", dept: "EXEC", desk: null, accent: "#fda4af", hair: "#4c0519", skin: "#e8b48c", woman: true, reports: "CEO" },
  // ── Knowledge/QA/Security (floor: Ishaan keeps his desk) ──
  { role: "RED_TEAM", name: "Ishaan", title: "Skeptic / Red Team Auditor", dept: "KNOWLEDGE_QA", desk: { x: 54, y: 81 }, accent: "#e879f9", hair: "#1c1917", skin: "#c68642", reports: "CEO" },
  { role: "TECH_KNOWLEDGE_MANAGER", name: "Asha", title: "Technology & Knowledge Manager", dept: "KNOWLEDGE_QA", desk: null, accent: "#a3e635", hair: "#365314", skin: "#c68642", woman: true, reports: "CEO" },
  { role: "QA_AGENT", name: "Manoj", title: "QA Engineer", dept: "KNOWLEDGE_QA", desk: null, accent: "#bef264", hair: "#1c1917", skin: "#d9a06c", reports: "CEO" },
  { role: "SECURITY_AUDITOR", name: "Kiran", title: "Security Auditor", dept: "KNOWLEDGE_QA", desk: null, accent: "#fbbf24", hair: "#292524", skin: "#c68642", reports: "CEO" },
  // ── Skills Lab (floor — new wing beside the CEO cabin) ──
  { role: "SKILLS_DEV_MANAGER", name: "Dr. Nandini", title: "Skills Development Manager", dept: "SKILLS_LAB", desk: { x: 92.5, y: 46 }, accent: "#f472b6", hair: "#500724", skin: "#c68642", woman: true, reports: "CEO" },
  { role: "GITHUB_DISCOVERY_AGENT", name: "Omkar", title: "GitHub Skills Discovery Agent", dept: "SKILLS_LAB", desk: { x: 92.5, y: 55 }, accent: "#38bdf8", hair: "#0f172a", skin: "#d9a06c", reports: "CEO" },
  { role: "SKILLS_EVALUATION_AGENT", name: "Rekha", title: "Skills Evaluation & Security Agent", dept: "SKILLS_LAB", desk: { x: 92.5, y: 64 }, accent: "#34d399", hair: "#3f3f46", skin: "#e8b48c", woman: true, reports: "CEO" },
  { role: "SKILL_TRAINER_AGENT", name: "Guru", title: "Agent Skill Trainer", dept: "SKILLS_LAB", desk: { x: 92.5, y: 73 }, accent: "#fbbf24", hair: "#422006", skin: "#c68642", reports: "CEO" },
  { role: "SKILLS_VERSION_AGENT", name: "Vidya", title: "Skills Performance & Version Control Agent", dept: "SKILLS_LAB", desk: { x: 92.5, y: 82 }, accent: "#c084fc", hair: "#1e1b4b", skin: "#e8b48c", woman: true, reports: "CEO" },
  // ── Market Data Engineering (annex) — manager + 8 specialists ──
  { role: "DATA_ENG_MANAGER", name: "Harish", title: "Market Data Engineering Manager", dept: "DATA_ENG", desk: null, accent: "#60a5fa", hair: "#1e3a5f", skin: "#c68642", reports: "CEO" },
  { role: "DATA_SOURCE_DISCOVERY_AGENT", name: "Vikas", title: "Data Source Discovery Specialist", dept: "DATA_ENG", desk: null, accent: "#a5b4fc", hair: "#312e81", skin: "#d9a06c", reports: "CEO" },
  { role: "LIVE_MARKET_DATA_AGENT", name: "Anita", title: "Live Market Data Engineer", dept: "DATA_ENG", desk: null, accent: "#38bdf8", hair: "#0c4a6e", skin: "#e8b48c", woman: true, reports: "CEO" },
  { role: "HISTORICAL_DATA_AGENT", name: "Gopal", title: "Historical Data Engineer", dept: "DATA_ENG", desk: null, accent: "#34d399", hair: "#14532d", skin: "#c68642", reports: "CEO" },
  { role: "FNO_DATA_AGENT", name: "Zoya", title: "F&O Data Engineer", dept: "DATA_ENG", desk: null, accent: "#fb923c", hair: "#431407", skin: "#e8b48c", woman: true, reports: "CEO" },
  { role: "DATA_VALIDATION_AGENT", name: "Arun", title: "Data Validation Engineer", dept: "DATA_ENG", desk: null, accent: "#7dd3fc", hair: "#082f49", skin: "#c68642", reports: "CEO" },
  { role: "DATA_NORMALISATION_AGENT", name: "Ritu", title: "Data Normalisation Engineer", dept: "DATA_ENG", desk: null, accent: "#c084fc", hair: "#581c87", skin: "#e8b48c", woman: true, reports: "CEO" },
  { role: "API_INTEGRATION_AGENT", name: "Deepa", title: "API Integration Engineer", dept: "DATA_ENG", desk: null, accent: "#93c5fd", hair: "#0c4a6e", skin: "#e8b48c", woman: true, reports: "CEO" },
  { role: "DATA_STORAGE_AGENT", name: "Mohan", title: "Data Storage & Retention Engineer", dept: "DATA_ENG", desk: null, accent: "#fbbf24", hair: "#422006", skin: "#c68642", reports: "CEO" },
  // ── Market Microstructure (annex) ──
  { role: "MICROSTRUCTURE_MANAGER", name: "Farhan", title: "Microstructure Manager", dept: "MICROSTRUCTURE", desk: null, accent: "#fdba74", hair: "#431407", skin: "#d9a06c", reports: "CEO" },
  { role: "LIQUIDITY_ANALYST", name: "Bela", title: "Liquidity & Spread Analyst", dept: "MICROSTRUCTURE", desk: null, accent: "#fca5a5", hair: "#7f1d1d", skin: "#e8b48c", woman: true, reports: "CEO" },
  { role: "ORDERBOOK_ANALYST", name: "Yash", title: "Order Book & Volume Profile Analyst", dept: "MICROSTRUCTURE", desk: null, accent: "#fde047", hair: "#1c1917", skin: "#c68642", reports: "CEO" },
  // ── Strategy Research (annex) ──
  { role: "STRATEGY_MANAGER", name: "Pooja", title: "Strategy Research Manager", dept: "STRATEGY_RESEARCH", desk: null, accent: "#f0abfc", hair: "#701a75", skin: "#c68642", woman: true, reports: "CEO" },
  { role: "MOMENTUM_ANALYST", name: "Ravi", title: "Momentum & Breakout Strategist", dept: "STRATEGY_RESEARCH", desk: null, accent: "#e879f9", hair: "#312e81", skin: "#d9a06c", reports: "CEO" },
  { role: "MEAN_REVERSION_ANALYST", name: "Sneha", title: "Mean Reversion Strategist", dept: "STRATEGY_RESEARCH", desk: null, accent: "#d8b4fe", hair: "#581c87", skin: "#e8b48c", woman: true, reports: "CEO" },
  // ── Strategy Validation (annex) ──
  { role: "VALIDATION_MANAGER", name: "Amit", title: "Strategy Validation Manager", dept: "STRATEGY_VALIDATION", desk: null, accent: "#5eead4", hair: "#134e4a", skin: "#c68642", reports: "CEO" },
  { role: "WALK_FORWARD_ANALYST", name: "Nisha", title: "Walk-Forward & Overfitting Analyst", dept: "STRATEGY_VALIDATION", desk: null, accent: "#99f6e4", hair: "#042f2e", skin: "#e8b48c", woman: true, reports: "CEO" },
  // ── Backtesting & Simulation (annex) ──
  { role: "SIMULATION_MANAGER", name: "Vivek", title: "Simulation Manager", dept: "BACKTESTING", desk: null, accent: "#fdba74", hair: "#431407", skin: "#e8b48c", reports: "CEO" },
  { role: "BACKTEST_ENGINEER", name: "Ira", title: "Backtest Engineer", dept: "BACKTESTING", desk: null, accent: "#fcd34d", hair: "#78350f", skin: "#c68642", woman: true, reports: "CEO" },
  // ── Macro (annex) ──
  { role: "MACRO_MANAGER", name: "Meenakshi", title: "Macro Research Manager", dept: "MACRO", desk: null, accent: "#7dd3fc", hair: "#0c4a6e", skin: "#c68642", woman: true, reports: "CEO" },
  { role: "GLOBAL_MARKETS_ANALYST", name: "Joe", title: "Global Markets & Currency Analyst", dept: "MACRO", desk: null, accent: "#a5f3fc", hair: "#1f2937", skin: "#e8b48c", reports: "CEO" },
  // ── Corporate Intelligence (annex) ──
  { role: "CORP_INTEL_MANAGER", name: "Narayan", title: "Corporate Intelligence Manager", dept: "CORP_INTEL", desk: null, accent: "#86efac", hair: "#14532d", skin: "#c68642", reports: "CEO" },
  { role: "EARNINGS_ANALYST", name: "Divya", title: "Earnings & Corporate Actions Analyst", dept: "CORP_INTEL", desk: null, accent: "#bbf7d0", hair: "#166534", skin: "#e8b48c", woman: true, reports: "CEO" },
  // ── Compliance (annex) ──
  { role: "COMPLIANCE_MANAGER", name: "Justice Rao", title: "Compliance Manager", dept: "COMPLIANCE", desk: null, accent: "#fca5a5", hair: "#450a0a", skin: "#c68642", reports: "CEO" },
  { role: "REGULATORY_WATCHDOG", name: "Padma", title: "SEBI / NSE / BSE Regulatory Watchdog", dept: "COMPLIANCE", desk: null, accent: "#fecaca", hair: "#7f1d1d", skin: "#e8b48c", woman: true, reports: "CEO" },
  // ── AI Research (annex) ──
  { role: "AI_RESEARCH_MANAGER", name: "Dr. Sangeeta", title: "AI Research Manager", dept: "AI_RESEARCH", desk: null, accent: "#c4b5fd", hair: "#4c1d95", skin: "#c68642", woman: true, reports: "CEO" },
  { role: "MODEL_DRIFT_ANALYST", name: "Abhay", title: "Model Drift & Forecasting Evaluation Analyst", dept: "AI_RESEARCH", desk: null, accent: "#a5b4fc", hair: "#312e81", skin: "#d9a06c", reports: "CEO" },
];

export const ROSTER_BY_ROLE: Record<string, RosterEntry> = Object.fromEntries(
  ROSTER.map((r) => [r.role, r]),
);

/** Conference-room seat (avatar position while ATTENDING_MEETING), by join order.
 * Floor-percent coordinates on the isometric scene (see lib/office/nav.ts). */
export const CONFERENCE_SEATS: Desk[] = [
  { x: 64, y: 47.5 }, { x: 72.5, y: 47.5 }, { x: 81, y: 47.5 }, // north side of the table
  { x: 64, y: 69 }, { x: 72.5, y: 69 }, { x: 81, y: 69 }, // south side of the table
  { x: 88.5, y: 58 }, // head of the table — the CEO chairs from here
];

/** Standing spots inside the conference room when all 6 side seats are taken. */
export const CONFERENCE_OVERFLOW: Desk[] = [
  { x: 64, y: 43 }, { x: 81, y: 43 }, { x: 64, y: 73.5 }, { x: 81, y: 73.5 },
];

/** Coffee-lounge hangout spots (ambient, idle employees only — visual). */
export const COFFEE_SPOTS: Desk[] = [
  { x: 78, y: 84 }, { x: 82.5, y: 88.5 }, { x: 86, y: 83 },
];

/** Where an employee stands when reporting to the CEO inside the cabin. */
export const CEO_GUEST_SPOT: Desk = { x: 81.5, y: 27 };

/** Office UI states — every one maps to a real backend condition. */
export type OfficeState =
  | "IDLE" | "ANALYSING" | "READING_NEWS" | "RUNNING_FORECAST"
  | "DISCUSSING" | "ATTENDING_MEETING" | "PREPARING_REPORT" | "CHAIRING"
  | "TRAINING" | "RESEARCHING_SKILLS" | "COMPLETED" | "ERROR";

/** Client-facing agent view (computed server-side, rendered client-side). */
export type AgentView = {
  role: string; name: string; title: string; dept: string;
  desk: { x: number; y: number } | null;
  accent: string;
  state: OfficeState;
  task: { id: string; kind: string; title: string; status: string; startedAt: string } | null;
  lastMessage: { content: string; ts: string; sessionId: string; phase: string } | null;
  meetingSeat: number | null; // conference seat index while in a meeting
};

export type ActivityItem = {
  id?: string;
  ts: string;
  kind: "MESSAGE" | "TASK" | "POST" | "TELEGRAM" | "MEETING" | "SKILLS";
  agentRole?: string;
  agentName?: string;
  title: string;
  text: string;
  sessionId?: string;
  status?: string;
  verdict?: string | null;
  phase?: string;
  roundNo?: number;
  evidence?: unknown;
};

export const STATE_META: Record<OfficeState, { label: string; color: string; note: string }> = {
  IDLE: { label: "Idle", color: "#64748b", note: "No active task — waiting for the CEO to delegate." },
  ANALYSING: { label: "Analysing", color: "#f59e0b", note: "Running deterministic analysis on real data." },
  READING_NEWS: { label: "Reading news", color: "#f472b6", note: "Scanning news/events with source timestamps." },
  RUNNING_FORECAST: { label: "Running forecast", color: "#c084fc", note: "Kronos forecasting job executing on OHLCV data." },
  DISCUSSING: { label: "Discussing", color: "#38bdf8", note: "Speaking in a live committee conversation." },
  ATTENDING_MEETING: { label: "In meeting", color: "#a78bfa", note: "Participating in a committee meeting." },
  PREPARING_REPORT: { label: "Preparing report", color: "#34d399", note: "Writing up findings for the CEO/owner." },
  CHAIRING: { label: "Chairing", color: "#f59e0b", note: "CEO chairing a meeting or briefing." },
  TRAINING: { label: "Training", color: "#fbbf24", note: "Agent is running a supervised training programme on new skills." },
  RESEARCHING_SKILLS: { label: "Researching skills", color: "#38bdf8", note: "Scanning GitHub repositories for new capabilities." },
  COMPLETED: { label: "Just finished", color: "#2dd4bf", note: "Task recently completed." },
  ERROR: { label: "Error", color: "#ef4444", note: "Last task failed — error recorded, retried later." },
};

/** Task kind → office state (server uses this mapping). */
export const TASK_STATE: Record<string, OfficeState> = {
  CONNECTIVITY: "ANALYSING",
  MONITOR: "ANALYSING",
  SCAN: "ANALYSING",
  NEWS: "READING_NEWS",
  FORECAST: "RUNNING_FORECAST",
  BRIEFING: "PREPARING_REPORT",
  COMMITTEE: "ATTENDING_MEETING",
  REVIEW: "PREPARING_REPORT",
  TELEGRAM: "PREPARING_REPORT",
  RECOVERY: "ANALYSING",
  // Alpha 3.0 — skills lab tasks
  DISCOVERY: "RESEARCHING_SKILLS",
  EVALUATION: "RESEARCHING_SKILLS",
  GAP_ANALYSIS: "ANALYSING",
  TRAINING: "TRAINING",
  VERSIONING: "RESEARCHING_SKILLS",
  APPROVAL: "PREPARING_REPORT",
  BUDGET: "PREPARING_REPORT",
  REGULATORY: "READING_NEWS",
  // Market Data Engineering department tasks
  SOURCE_SWEEP: "RESEARCHING_SKILLS",
  DATA_INGEST: "ANALYSING",
  EOD_SYNC: "ANALYSING",
  FNO_SYNC: "ANALYSING",
  VALIDATION_RUN: "ANALYSING",
  NORMALISATION: "ANALYSING",
  STORAGE_MAINT: "ANALYSING",
  DATA_REPORT: "PREPARING_REPORT",
  PROVIDER_TEST: "ANALYSING",
};

/** Legacy view registry — the department rooms of the data room. */
export const DEPARTMENT_VIEWS: { key: string; label: string; dept: DeptKey | "OPS"; view: string }[] = [
  { key: "monitor", label: "Market Monitor", dept: "MARKET_INTEL", view: "monitor" },
  { key: "calendar", label: "Event Calendar", dept: "MARKET_INTEL", view: "calendar" },
  { key: "scanner", label: "Stock Scanner", dept: "TECH_RESEARCH", view: "scanner" },
  { key: "intraday", label: "Intraday Desk (multi-timeframe)", dept: "TECH_RESEARCH", view: "intraday" },
  { key: "committee", label: "Meeting Archive", dept: "PORTFOLIO", view: "committee" },
  { key: "recommendations", label: "Recommendations", dept: "PORTFOLIO", view: "recommendations" },
  { key: "fno", label: "F&O Research", dept: "FNO_RESEARCH", view: "fno" },
  { key: "regime", label: "Regime Monitor", dept: "QUANT_RESEARCH", view: "regime" },
  { key: "models", label: "Model Performance", dept: "AI_RESEARCH", view: "models" },
  { key: "lab", label: "Backtest Lab", dept: "BACKTESTING", view: "lab" },
  { key: "tournament", label: "Strategy Tournament", dept: "STRATEGY_VALIDATION", view: "tournament" },
  { key: "paper", label: "Paper Trading", dept: "BACKTESTING", view: "paper" },
  { key: "budget", label: "Daily Budget", dept: "RISK_MGMT", view: "budget" },
  { key: "risk", label: "Risk Management", dept: "RISK_MGMT", view: "risk" },
  { key: "leaderboard", label: "Agent Leaderboard", dept: "PORTFOLIO", view: "leaderboard" },
  { key: "skills", label: "Skills Centre", dept: "SKILLS_LAB", view: "skills" },
  { key: "training", label: "Training Centre", dept: "SKILLS_LAB", view: "training" },
  { key: "github", label: "GitHub Intelligence", dept: "SKILLS_LAB", view: "github" },
  { key: "approvals", label: "Approval Centre", dept: "EXEC", view: "approvals" },
  { key: "departments", label: "Department HQ", dept: "OPS", view: "departments" },
  { key: "managercomms", label: "CEO ↔ Managers", dept: "OPS", view: "managercomms" },
  { key: "ledger", label: "Decision Ledger", dept: "OPS", view: "ledger" },
  { key: "overview", label: "Company Overview", dept: "OPS", view: "overview" },
  { key: "inv-finance", label: "Owner Financials", dept: "EXEC", view: "inv-finance" },
  { key: "inv-assignments", label: "Assignment Board", dept: "EXEC", view: "inv-assignments" },
  { key: "inv-reports", label: "Day-End Reports", dept: "EXEC", view: "inv-reports" },
  { key: "workflows", label: "Workflow Queue", dept: "EXEC", view: "workflows" },
  { key: "providers", label: "Data Providers", dept: "DATA_ENG", view: "providers" },
  { key: "mdat-overview", label: "MDE Department Overview", dept: "DATA_ENG", view: "mdat-overview" },
  { key: "mdat-providers", label: "MDE Data Provider Centre", dept: "DATA_ENG", view: "mdat-providers" },
  { key: "mdat-live", label: "MDE Live Market Monitor", dept: "DATA_ENG", view: "mdat-live" },
  { key: "mdat-fno", label: "MDE F&O Monitor", dept: "DATA_ENG", view: "mdat-fno" },
  { key: "mdat-quality", label: "MDE Data Quality Centre", dept: "DATA_ENG", view: "mdat-quality" },
  { key: "mdat-history", label: "MDE Historical Data Centre", dept: "DATA_ENG", view: "mdat-history" },
  { key: "mdat-connections", label: "MDE API & Connections", dept: "DATA_ENG", view: "mdat-connections" },
  { key: "mdat-activity", label: "MDE Agent Activity", dept: "DATA_ENG", view: "mdat-activity" },
  { key: "audit", label: "Compliance & Audit", dept: "COMPLIANCE", view: "audit" },
  { key: "settings", label: "Settings", dept: "OPS", view: "settings" },
];
