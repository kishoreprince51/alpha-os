/**
 * EMPLOYEE SKILLS REGISTRY — evidence-based, per-employee (prompt §3/§8).
 *
 * A skill counts as IMPLEMENTED only when BOTH the implementation file and a
 * test file exist AND the owning test suite is in VERIFIED_SUITES (suites that
 * were actually executed and passed on this machine). Anything else degrades
 * honestly:
 *   - code exists, no test            → PARTIAL
 *   - test exists but not verified    → UNVERIFIED
 *   - evidence file missing           → MISSING
 *   - nothing but the role prompt     → PROMPT_ONLY
 *   - needs external credentials/data → BLOCKED
 *
 * The builder NEVER invents paths: every evidence path is checked on disk, and
 * employees/departments come from the live roster (src/lib/office/roster.ts).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { ROSTER, DEPARTMENTS, type AgentRole, type DeptKey } from "@/lib/office/roster";
import { SKILLS_MANAGER_ROLE } from "./permissions";

export const REGISTRY_SCHEMA_VERSION = 2;

/** Suites verified passing in this environment (2026-11-29). A skill whose
 *  evidence references a test suite NOT listed here is reported UNVERIFIED,
 *  never IMPLEMENTED. */
export const VERIFIED_SUITES: Record<string, boolean> = {
  "engine/tests": true,                       // pytest — 103 passed
  "scripts/test_market_data.mjs": true,       // 70 checks
  "scripts/test_office_v4.mjs": true,         // 32 checks
  "scripts/test_auth.mjs": true,              // 28 checks
  "scripts/test_skills_manager.mjs": true,    // 24 checks (Skills Manager + safety)
};

export type SkillStatus =
  | "IMPLEMENTED" | "PARTIAL" | "PROMPT_ONLY" | "MISSING"
  | "OUTDATED" | "UNVERIFIED" | "BLOCKED";

export interface SkillSpec {
  name: string;
  /** Implementation/evidence paths relative to the repo root. */
  ev?: string[];
  /** Test files that prove the skill (relative to repo root). */
  tests?: string[];
  /** True when the capability cannot be verified/integrated without external resources. */
  blocked?: boolean;
  blockedReason?: string;
  note?: string;
}

/** Skill ids shared across roles (keywords: short, stable, human-readable). */
const S = {
  // indicators / technical
  RSI: { name: "RSI calculation", ev: ["engine/alpha/indicators.py"], tests: ["engine/tests/test_indicators.py"] },
  MACD: { name: "MACD calculation", ev: ["engine/alpha/indicators.py"], tests: ["engine/tests/test_indicators.py"] },
  BOLLINGER: { name: "Bollinger Bands", ev: ["engine/alpha/indicators.py"], tests: ["engine/tests/test_indicators.py"] },
  ATR: { name: "ATR / true range", ev: ["engine/alpha/indicators.py"], tests: ["engine/tests/test_indicators.py"] },
  ADX: { name: "ADX / trend strength", ev: ["engine/alpha/indicators.py"], tests: ["engine/tests/test_indicators.py"] },
  VWAP: { name: "VWAP", ev: ["engine/alpha/indicators.py"], tests: ["engine/tests/test_indicators.py"] },
  SUPERTREND: { name: "Supertrend", ev: ["engine/alpha/indicators.py"], tests: ["engine/tests/test_indicators.py"] },
  SWING_LEVELS: { name: "Swing support/resistance levels", ev: ["engine/alpha/indicators.py"], tests: ["engine/tests/test_indicators.py"] },
  CANDLE_PATTERNS: { name: "Candlestick pattern detection", ev: ["engine/alpha/indicators.py"], tests: ["engine/tests/test_indicators.py"] },
  MTF_CONFLUENCE: { name: "Multi-timeframe confluence", ev: ["engine/alpha/indicators.py"], tests: ["engine/tests/test_indicators.py"] },
  TA_LIB_INTEGRATION: { name: "TA-Lib indicator breadth", note: "candidate: TA-Lib/ta-lib-python (BSD-3) — evaluated by the Skills Lab, not integrated" },
  PATTERN_RECOGNITION_ADV: { name: "Advanced chart-pattern recognition (ML)" },
  // market data
  QUOTE_INGESTION: { name: "Quote ingestion + provenance", ev: ["src/lib/market-data/engine.ts", "src/lib/market-data/normalise.ts"], tests: ["scripts/test_market_data.mjs"] },
  PROVIDER_REGISTRY: { name: "Provider registry + capability model", ev: ["src/lib/market-data/registry.ts"], tests: ["scripts/test_market_data.mjs"] },
  FRESHNESS_LABELS: { name: "Freshness/source classification", ev: ["src/lib/market-data/freshness.ts"], tests: ["scripts/test_market_data.mjs"] },
  OHLC_VALIDATION: { name: "OHLC / timestamp validation", ev: ["src/lib/market-data/validation.ts"], tests: ["scripts/test_market_data.mjs"] },
  CROSS_SOURCE_CONFLICT: { name: "Cross-source conflict detection", ev: ["src/lib/market-data/validation.ts"], tests: ["scripts/test_market_data.mjs"] },
  QUARANTINE: { name: "Bad-data quarantine", ev: ["src/lib/market-data/engine.ts"], tests: ["scripts/test_market_data.mjs"] },
  EOD_SYNC: { name: "EOD history sync (append-only)", ev: ["src/lib/market-data/engine.ts"], tests: ["scripts/test_market_data.mjs"] },
  SESSION_CALENDAR: { name: "Trading-calendar / session phases", ev: ["src/lib/market-data/session.ts"], tests: ["scripts/test_market_data.mjs"] },
  SYMBOL_NORMALISATION: { name: "Symbol normalisation", ev: ["src/lib/market-data/normalise.ts"], tests: ["scripts/test_market_data.mjs"] },
  TIMEZONE_NORMALISATION: { name: "IST timezone normalisation", ev: ["src/lib/market-data/normalise.ts", "src/lib/market-data/session.ts"], tests: ["scripts/test_market_data.mjs"] },
  ADAPTER_FRAMEWORK: { name: "Provider adapter framework", ev: ["src/lib/market-data/adapters/yahoo.ts", "src/lib/market-data/adapters/mock.ts"], tests: ["scripts/test_market_data.mjs"] },
  PAID_VENDOR_GATE: { name: "Paid-vendor owner-approval gate", ev: ["src/lib/market-data/registry.ts"], tests: ["scripts/test_market_data.mjs"] },
  MOCK_DATASET: { name: "Deterministic MOCK dataset", ev: ["engine/alpha/mockgen.py"], tests: ["engine/tests/test_engine_modules.py"] },
  CORPORATE_ACTIONS: { name: "Corporate-actions adjustment" },
  DEPTH_DATA: { name: "Market-depth (L2) access", blocked: true, blockedReason: "requires an authorised/exchange feed — the app honestly reports UNAVAILABLE (test t65)" },
  OI_DATA: { name: "Live option-chain / OI feed", blocked: true, blockedReason: "no authorised NSE feed; scraping forbidden — metrics only from sourced data" },
  LIVE_DATA_FEEDS: { name: "Authorised live exchange feed", blocked: true, blockedReason: "requires licensed vendor / exchange authorisation" },
  // fundamentals / macro / corp
  FUNDAMENTALS_INGESTION: { name: "Fundamentals (financial statements) ingestion" },
  VALUATION_RATIOS: { name: "Valuation ratios (PE/PB/ROE)" },
  DCF_MODELS: { name: "DCF / intrinsic-value models" },
  EARNINGS_CALENDAR: { name: "Earnings calendar data" },
  MACRO_EVENTS: { name: "Macro event calendar", ev: ["engine/alpha/events.py"], tests: ["engine/tests/test_engine_modules.py"] },
  FX_DATA: { name: "FX / currency data" },
  CORPORATE_FILINGS: { name: "Corporate filings intelligence" },
  SEBI_MONITORING: { name: "SEBI/NSE/BSE circular monitoring" },
  // quant / ml
  QUANT_FEATURES: { name: "Feature engineering for ML", ev: ["engine/alpha/quant.py"], tests: ["engine/tests/test_engine_modules.py"] },
  WALK_FORWARD: { name: "Walk-forward validation", ev: ["engine/alpha/quant.py"], tests: ["engine/tests/test_engine_modules.py"] },
  ML_PREDICTION: { name: "ML prediction with honest metrics", ev: ["engine/alpha/quant.py"], tests: ["engine/tests/test_engine_modules.py"] },
  REGIME_CLASSIFY: { name: "Market-regime classification", ev: ["engine/alpha/regime.py"], tests: ["engine/tests/test_engine_modules.py"] },
  KRONOS_FALLBACK: { name: "Statistical forecasting fallback (labelled)", ev: ["engine/alpha/kronos.py"], tests: ["engine/tests/test_kronos.py"] },
  KRONOS_REAL: { name: "Kronos-mini real model inference", blocked: true, blockedReason: "weights from github.com/shiyu-coder/Kronos (HF: NeoQuasar/Kronos-base) not present in this environment" },
  FORECAST_EVAL: { name: "Forecast error / calibration tracking", ev: ["engine/alpha/kronos.py"], tests: ["engine/tests/test_kronos.py"], note: "partial coverage — drift monitoring absent" },
  DRIFT_MONITORING: { name: "Model drift monitoring" },
  EVENT_PROXIMITY: { name: "Event-window gap-risk flags", ev: ["engine/alpha/events.py"], tests: ["engine/tests/test_engine_modules.py"] },
  // options
  OPTION_GREEKS: { name: "Black-Scholes greeks", ev: ["engine/alpha/fno.py", "src/lib/market-data/greeks.ts"], tests: ["engine/tests/test_engine_modules.py", "scripts/test_market_data.mjs"] },
  OPTION_PAYOFF: { name: "Option payoff / strategy legs", ev: ["engine/alpha/fno.py"], tests: ["engine/tests/test_engine_modules.py"] },
  CHAIN_METRICS: { name: "Option-chain metrics + liquidity validation", ev: ["engine/alpha/fno.py"], tests: ["engine/tests/test_engine_modules.py"] },
  MAX_PAIN: { name: "Max-pain analysis" },
  IV_SURFACE: { name: "Implied-volatility surface" },
  // risk
  POSITION_SIZING: { name: "Deterministic position sizing", ev: ["engine/alpha/risk.py"], tests: ["engine/tests/test_risk.py"] },
  DAILY_LOSS_LIMITS: { name: "Daily-loss / weekly-drawdown limits", ev: ["engine/alpha/risk.py"], tests: ["engine/tests/test_risk.py"] },
  KILL_SWITCH: { name: "Kill switch override", ev: ["engine/alpha/risk.py", "src/app/api/risk/kill/route.ts"], tests: ["engine/tests/test_risk.py"] },
  LEVERAGE_BAN: { name: "Leverage prohibition", ev: ["engine/alpha/risk.py"], tests: ["engine/tests/test_risk.py"] },
  CONSECUTIVE_LOSS_HALT: { name: "Consecutive-loss halt", ev: ["engine/alpha/risk.py"], tests: ["engine/tests/test_risk.py"] },
  EXPOSURE_LIMITS: { name: "Symbol/sector exposure limits", ev: ["engine/alpha/risk.py"], tests: ["engine/tests/test_risk.py"] },
  DRAWDOWN_ANALYTICS: { name: "Peak-to-trough drawdown analytics", ev: ["engine/alpha/risk.py"], tests: ["engine/tests/test_risk.py"], note: "portfolio-level DD curves partial" },
  MONTE_CARLO_RISK: { name: "Monte-Carlo / bootstrap robustness analysis", ev: ["engine/alpha/robustness.py"], tests: ["engine/tests/test_robustness.py"] },
  CORRELATION_EXPOSURE: { name: "Correlation-aware portfolio exposure", ev: ["engine/alpha/portfolio.py"], tests: ["engine/tests/test_portfolio.py"] },
  FACTOR_LAB: { name: "Factor research (IC, OOS, redundancy, experiments)", ev: ["engine/alpha/factors.py"], tests: ["engine/tests/test_factors.py"] },
  ROBUSTNESS_LAB: { name: "Parameter sensitivity + look-ahead guards", ev: ["engine/alpha/robustness.py"], tests: ["engine/tests/test_robustness.py"] },
  REBALANCE_SIM: { name: "Rebalancing simulation with cost accounting", ev: ["engine/alpha/portfolio.py"], tests: ["engine/tests/test_portfolio.py"] },
  // portfolio / backtest / paper
  PORTFOLIO_OPTIMISER: { name: "Portfolio optimisation (weight-centric allocators)", ev: ["engine/alpha/portfolio.py"], tests: ["engine/tests/test_portfolio.py"], note: "equal/min-var/mean-var/risk-parity/inverse-vol + risk-constraint overlay; PyPortfolioOpt kept as cross-validation reference" },
  BACKTEST_ENGINE: { name: "Backtest engine", ev: ["engine/alpha/backtest.py"], tests: ["engine/tests/test_backtest.py"] },
  CHARGES_MODEL: { name: "Date-aware Indian charges model", ev: ["engine/alpha/paper.py"], tests: ["engine/tests/test_paper.py"] },
  SLIPPAGE_MODEL: { name: "Slippage modelling", ev: ["engine/alpha/backtest.py"], tests: ["engine/tests/test_backtest.py"] },
  STRATEGY_SIM: { name: "Strategy simulation harness", ev: ["engine/alpha/backtest.py"], tests: ["engine/tests/test_backtest.py"] },
  PAPER_ORDER_LIFECYCLE: { name: "Paper order lifecycle (SL/T/trailing)", ev: ["src/lib/paper-orders.ts", "engine/alpha/orders.py"], tests: ["engine/tests/test_orders.py"], note: "TS fill engine exercised via API/e2e scripts, not a dedicated TS unit suite" },
  PORTFOLIO_ACCOUNTING: { name: "Portfolio accounting / P&L", ev: ["engine/alpha/paper.py"], tests: ["engine/tests/test_paper.py"] },
  TRADE_JOURNAL: { name: "Trade journal + forensics", ev: ["engine/alpha/forensic.py"], tests: ["engine/tests/test_engine_modules.py"] },
  EXECUTION_RECONCILIATION: { name: "Trade reconciliation" },
  BROKER_INTEGRATION: { name: "Broker API integration", blocked: true, blockedReason: "live/broker execution is disabled by design; paper-only" },
  // office / committee
  COMMITTEE_DEBATE: { name: "Committee bull/bear debate", ev: ["src/app/api/committee/run/route.ts"], note: "LLM narrative requires provider credentials; template fallback tested via office suite" },
  KNOWLEDGE_RAG: { name: "FTS/BM25 knowledge retrieval", ev: ["src/lib/office/knowledge.ts"], tests: ["scripts/test_office_v4.mjs"] },
  CEO_GROUNDED_CHAT: { name: "CEO grounded chat", ev: ["src/lib/office/ceo.ts"], note: "answer path depends on LLM credentials; knowledge grounding covered by office tests" },
  AUTONOMOUS_SCHEDULING: { name: "Autonomous scheduler", ev: ["src/lib/office/scheduler.ts", "src/lib/workflow/engine.ts"], note: "durable workflows with leases; restart-recovery covered by scripts/workflow_test.mjs (not re-run this session)" },
  OWNER_REPORTING: { name: "Owner day-end reporting", ev: ["src/lib/office/reports.ts"], note: "report pipeline exists; covered indirectly by office suite" },
  EMPLOYEE_ASSIGNMENTS: { name: "Assignment planning/completion", ev: ["src/lib/office/assignments.ts"], note: "allocation truthfulness covered by office t32" },
  TELEGRAM_UPDATES: { name: "Telegram two-way updates", ev: ["src/lib/telegram.ts", "src/lib/office/tg-inbound.ts"], note: "no bot token in this environment — code path verified by auth suite boot only" },
  WORKFLOW_RECOVERY: { name: "Crash recovery / dead-letter", ev: ["src/lib/workflow/engine.ts"], note: "leases + reconciler implemented; restart test not re-run this session" },
  BUDGET_GATE: { name: "Owner budget gate", ev: ["src/lib/budget.ts"], note: "enforced in order placement; budget coherence covered by QA fix commit" },
  NOTICEBOARD: { name: "Noticeboard publishing", ev: ["src/lib/office/store.ts"] },
  NEWS_INGESTION: { name: "News ingestion", ev: ["prisma/schema.prisma"], note: "NewsItem model + seed data; live RSS ingestion absent" },
  NEWS_SENTIMENT: { name: "Financial news sentiment (NLP)" },
  NEWS_SUMMARISATION: { name: "News summarisation (LLM)", ev: ["src/lib/llm.ts"], note: "requires provider credentials" },
  // skills lab
  GITHUB_SEARCH: { name: "GitHub repository search (rate-limit aware)", ev: ["src/lib/skills/github.ts"], tests: ["scripts/test_skills_manager.mjs"] },
  REPO_CLASSIFICATION: { name: "Repository classification", ev: ["src/lib/skills/github.ts"], tests: ["scripts/test_skills_manager.mjs"] },
  SECURITY_SCREENING: { name: "Dependency/manifest security screening", ev: ["src/lib/skills/github.ts"], tests: ["scripts/test_skills_manager.mjs"] },
  LICENSE_CHECKING: { name: "License compatibility checking", ev: ["src/lib/skills/manager.ts"], tests: ["scripts/test_skills_manager.mjs"] },
  SKILLS_LIFECYCLE: { name: "Skill lifecycle orchestration", ev: ["src/lib/skills/lifecycle.ts"], note: "12-stage pipeline; API actions exercised manually, dedicated suite partial" },
  WORKFORCE_AUDIT: { name: "Workforce audit + registry", ev: ["src/lib/skills/registry.ts", "src/lib/skills/manager.ts"], tests: ["scripts/test_skills_manager.mjs"] },
  UPGRADE_PROPOSALS: { name: "Upgrade proposals + owner approval", ev: ["src/lib/skills/lifecycle.ts"], note: "approval flow implemented; merge-through-PR requires GitHub credentials (BLOCKED)" },
  TRAINING_PROGRAMS: { name: "Training programs", ev: ["src/lib/skills/lifecycle.ts"] },
  VERSION_TRACKING: { name: "Skill version tracking", ev: ["src/lib/skills/lifecycle.ts"] },
  ROLLBACK: { name: "Upgrade rollback", ev: ["src/lib/skills/lifecycle.ts"] },
  // QA / security / observability
  TEST_FRAMEWORKS: { name: "Automated test frameworks", ev: ["engine/tests", "scripts/test_market_data.mjs"], tests: ["engine/tests/test_engine_modules.py"] },
  SECRETS_AUDIT: { name: "Secrets hygiene audit", ev: ["src/lib/audit.ts", ".gitignore"], note: "redact() + gitignore policy; periodic scanner absent" },
  VULN_SCANNING: { name: "Continuous vulnerability scanning" },
  RAG_INFRA: { name: "Vector/FTS infrastructure", ev: ["src/lib/office/knowledge.ts"], tests: ["scripts/test_office_v4.mjs"] },
  LLM_OBSERVABILITY: { name: "LLM tracing / observability", ev: ["src/lib/llm.ts"], note: "provider stats + breaker exist; full tracing absent" },
  AGENT_EVAL_BENCHMARKS: { name: "Agent evaluation benchmarks" },
  ORCHESTRATION_TOOLS: { name: "Multi-agent orchestration tooling", ev: ["src/lib/workflow/engine.ts"], note: "in-house durable workflows; external frameworks evaluated-only" },
} satisfies Record<string, SkillSpec>;

export type SkillId = keyof typeof S;

/** dept → manager role (annex specialists report to their manager). */
const DEPT_MANAGER: Partial<Record<DeptKey, AgentRole>> = {
  MARKET_INTEL: "MARKET_INTEL_MANAGER",
  TECH_RESEARCH: "TECH_RESEARCH_MANAGER",
  FUND_RESEARCH: "FUND_RESEARCH_MANAGER",
  QUANT_RESEARCH: "QUANT_MANAGER",
  FNO_RESEARCH: "DERIVATIVES_MANAGER",
  PORTFOLIO: "PORTFOLIO_MANAGER",
  KNOWLEDGE_QA: "TECH_KNOWLEDGE_MANAGER",
  SKILLS_LAB: "SKILLS_DEV_MANAGER",
  DATA_ENG: "DATA_ENG_MANAGER",
  MICROSTRUCTURE: "MICROSTRUCTURE_MANAGER",
  STRATEGY_RESEARCH: "STRATEGY_MANAGER",
  STRATEGY_VALIDATION: "VALIDATION_MANAGER",
  BACKTESTING: "SIMULATION_MANAGER",
  MACRO: "MACRO_MANAGER",
  CORP_INTEL: "CORP_INTEL_MANAGER",
  COMPLIANCE: "COMPLIANCE_MANAGER",
  AI_RESEARCH: "AI_RESEARCH_MANAGER",
  // EXEC + RISK_MGMT heads report to the CEO directly
};

const DEPT_PERMISSION: Record<DeptKey, string> = {
  EXEC: "MANAGEMENT",
  MARKET_INTEL: "RESEARCH_ONLY",
  DATA_ENG: "DATA_ENGINEERING",
  MICROSTRUCTURE: "RESEARCH_ONLY",
  TECH_RESEARCH: "RESEARCH_ONLY",
  FUND_RESEARCH: "RESEARCH_ONLY",
  QUANT_RESEARCH: "RESEARCH_ONLY",
  FNO_RESEARCH: "RESEARCH_ONLY",
  RISK_MGMT: "RISK_GATE",
  PORTFOLIO: "RESEARCH_ONLY",
  STRATEGY_RESEARCH: "RESEARCH_ONLY",
  STRATEGY_VALIDATION: "RESEARCH_ONLY",
  BACKTESTING: "RESEARCH_ONLY",
  MACRO: "RESEARCH_ONLY",
  CORP_INTEL: "RESEARCH_ONLY",
  COMPLIANCE: "RESEARCH_ONLY",
  AI_RESEARCH: "RESEARCH_ONLY",
  KNOWLEDGE_QA: "QA_SECURITY",
  SKILLS_LAB: "SKILLS_ADMIN",
};

/** Per-role required + tracked skills. Every roster role must appear here —
 *  the builder fails loudly if a role is missing (no silent omissions). */
export const ROLE_SKILLS: Record<AgentRole, { required: SkillId[]; tracked?: SkillId[]; priority?: "Critical" | "High" | "Medium" | "Low" }> = {
  MASTER_MANAGER: { required: ["KNOWLEDGE_RAG", "AUTONOMOUS_SCHEDULING", "OWNER_REPORTING", "COMMITTEE_DEBATE"], tracked: ["TELEGRAM_UPDATES", "EMPLOYEE_ASSIGNMENTS"], priority: "High" },
  OPERATIONS_MANAGER: { required: ["WORKFLOW_RECOVERY", "EMPLOYEE_ASSIGNMENTS", "BUDGET_GATE", "KILL_SWITCH"], tracked: ["OWNER_REPORTING"] },
  EXECUTIVE_ASSISTANT: { required: ["NOTICEBOARD", "OWNER_REPORTING"], tracked: ["COMMITTEE_DEBATE"] },
  MARKET_ANALYST: { required: ["REGIME_CLASSIFY", "QUOTE_INGESTION", "MTF_CONFLUENCE", "SESSION_CALENDAR"], tracked: ["FRESHNESS_LABELS"] },
  NEWS_ANALYST: { required: ["NEWS_INGESTION", "NEWS_SENTIMENT", "NEWS_SUMMARISATION"], tracked: ["MACRO_EVENTS"], priority: "High" },
  MARKET_INTEL_MANAGER: { required: ["NEWS_INGESTION", "QUOTE_INGESTION"], tracked: ["EVENT_PROXIMITY"] },
  TECHNICAL_ANALYST: { required: ["RSI", "MACD", "BOLLINGER", "ATR", "ADX", "VWAP", "SUPERTREND", "SWING_LEVELS", "CANDLE_PATTERNS", "MTF_CONFLUENCE"], tracked: ["TA_LIB_INTEGRATION", "PATTERN_RECOGNITION_ADV"], priority: "Medium" },
  TECH_RESEARCH_MANAGER: { required: ["RSI", "MTF_CONFLUENCE"], tracked: ["TA_LIB_INTEGRATION"] },
  PRICE_ACTION_ANALYST: { required: ["CANDLE_PATTERNS", "SWING_LEVELS", "PATTERN_RECOGNITION_ADV"] },
  FUNDAMENTAL_ANALYST: { required: ["FUNDAMENTALS_INGESTION", "VALUATION_RATIOS", "DCF_MODELS"], tracked: ["EARNINGS_CALENDAR"], priority: "High" },
  FUND_RESEARCH_MANAGER: { required: ["FUNDAMENTALS_INGESTION", "VALUATION_RATIOS"] },
  VALUATION_ANALYST: { required: ["VALUATION_RATIOS", "DCF_MODELS"] },
  QUANT_ANALYST: { required: ["QUANT_FEATURES", "WALK_FORWARD", "ML_PREDICTION"], tracked: ["REGIME_CLASSIFY", "FACTOR_LAB", "ROBUSTNESS_LAB"] },
  KRONOS_SPECIALIST: { required: ["KRONOS_FALLBACK", "FORECAST_EVAL", "KRONOS_REAL"], tracked: ["DRIFT_MONITORING"], priority: "High" },
  QUANT_MANAGER: { required: ["QUANT_FEATURES", "WALK_FORWARD"] },
  FNO_SPECIALIST: { required: ["OPTION_GREEKS", "OPTION_PAYOFF", "CHAIN_METRICS", "OI_DATA"], tracked: ["MAX_PAIN", "IV_SURFACE", "DEPTH_DATA"], priority: "High" },
  DERIVATIVES_MANAGER: { required: ["OPTION_GREEKS", "CHAIN_METRICS"] },
  BULL_RESEARCHER: { required: ["COMMITTEE_DEBATE", "QUOTE_INGESTION"], tracked: ["KNOWLEDGE_RAG"] },
  BEAR_RESEARCHER: { required: ["COMMITTEE_DEBATE", "QUOTE_INGESTION"], tracked: ["KNOWLEDGE_RAG"] },
  PORTFOLIO_MANAGER: { required: ["PORTFOLIO_OPTIMISER", "PORTFOLIO_ACCOUNTING"], tracked: ["CORRELATION_EXPOSURE", "REBALANCE_SIM"] },
  RISK_MANAGER: { required: ["POSITION_SIZING", "DAILY_LOSS_LIMITS", "KILL_SWITCH", "LEVERAGE_BAN", "CONSECUTIVE_LOSS_HALT", "EXPOSURE_LIMITS", "DRAWDOWN_ANALYTICS"], tracked: ["MONTE_CARLO_RISK", "CORRELATION_EXPOSURE", "ROBUSTNESS_LAB"], priority: "Critical" },
  RED_TEAM: { required: ["KNOWLEDGE_RAG", "FRESHNESS_LABELS"], tracked: ["OHLC_VALIDATION"] },
  TECH_KNOWLEDGE_MANAGER: { required: ["KNOWLEDGE_RAG", "RAG_INFRA", "TEST_FRAMEWORKS"], tracked: ["LLM_OBSERVABILITY"] },
  QA_AGENT: { required: ["TEST_FRAMEWORKS"], tracked: ["SECRETS_AUDIT"] },
  SECURITY_AUDITOR: { required: ["SECRETS_AUDIT", "SECURITY_SCREENING"], tracked: ["VULN_SCANNING"] },
  SKILLS_DEV_MANAGER: { required: ["WORKFORCE_AUDIT", "SKILLS_LIFECYCLE", "GITHUB_SEARCH", "LICENSE_CHECKING", "UPGRADE_PROPOSALS"], tracked: ["REPO_CLASSIFICATION", "SECURITY_SCREENING", "TRAINING_PROGRAMS", "VERSION_TRACKING", "ROLLBACK"], priority: "High" },
  GITHUB_DISCOVERY_AGENT: { required: ["GITHUB_SEARCH", "REPO_CLASSIFICATION"], tracked: ["SECURITY_SCREENING"] },
  SKILLS_EVALUATION_AGENT: { required: ["SECURITY_SCREENING", "LICENSE_CHECKING"], tracked: ["REPO_CLASSIFICATION"] },
  SKILL_TRAINER_AGENT: { required: ["TRAINING_PROGRAMS"], tracked: ["AGENT_EVAL_BENCHMARKS"] },
  SKILLS_VERSION_AGENT: { required: ["VERSION_TRACKING", "ROLLBACK"], tracked: ["UPGRADE_PROPOSALS"] },
  DATA_ENG_MANAGER: { required: ["QUOTE_INGESTION", "PROVIDER_REGISTRY", "OHLC_VALIDATION"], tracked: ["FRESHNESS_LABELS", "QUARANTINE"], priority: "Medium" },
  DATA_SOURCE_DISCOVERY_AGENT: { required: ["PROVIDER_REGISTRY", "ADAPTER_FRAMEWORK"], tracked: ["PAID_VENDOR_GATE"] },
  LIVE_MARKET_DATA_AGENT: { required: ["QUOTE_INGESTION", "FRESHNESS_LABELS"], tracked: ["LIVE_DATA_FEEDS"], priority: "Medium" },
  HISTORICAL_DATA_AGENT: { required: ["EOD_SYNC", "OHLC_VALIDATION"], tracked: ["CORPORATE_ACTIONS"], priority: "Medium" },
  FNO_DATA_AGENT: { required: ["OI_DATA", "CHAIN_METRICS"], tracked: ["DEPTH_DATA"] },
  DATA_VALIDATION_AGENT: { required: ["OHLC_VALIDATION", "QUARANTINE", "CROSS_SOURCE_CONFLICT"], tracked: ["SESSION_CALENDAR"] },
  DATA_NORMALISATION_AGENT: { required: ["SYMBOL_NORMALISATION", "TIMEZONE_NORMALISATION"] },
  API_INTEGRATION_AGENT: { required: ["ADAPTER_FRAMEWORK", "PAID_VENDOR_GATE"], tracked: ["PROVIDER_REGISTRY"] },
  DATA_STORAGE_AGENT: { required: ["QUARANTINE"], tracked: ["BACKTEST_ENGINE"] },
  MICROSTRUCTURE_MANAGER: { required: ["QUOTE_INGESTION", "SESSION_CALENDAR"] },
  LIQUIDITY_ANALYST: { required: ["DEPTH_DATA", "QUOTE_INGESTION"], tracked: ["SESSION_CALENDAR"] },
  ORDERBOOK_ANALYST: { required: ["DEPTH_DATA"], tracked: ["QUOTE_INGESTION", "SESSION_CALENDAR"] },
  STRATEGY_MANAGER: { required: ["STRATEGY_SIM"], tracked: ["BACKTEST_ENGINE"] },
  MOMENTUM_ANALYST: { required: ["STRATEGY_SIM", "BACKTEST_ENGINE"], tracked: ["ML_PREDICTION", "FACTOR_LAB"] },
  MEAN_REVERSION_ANALYST: { required: ["STRATEGY_SIM", "BACKTEST_ENGINE"] },
  VALIDATION_MANAGER: { required: ["WALK_FORWARD"], tracked: ["TEST_FRAMEWORKS"] },
  WALK_FORWARD_ANALYST: { required: ["WALK_FORWARD"], tracked: ["MONTE_CARLO_RISK"] },
  SIMULATION_MANAGER: { required: ["BACKTEST_ENGINE", "SLIPPAGE_MODEL"] },
  BACKTEST_ENGINEER: { required: ["BACKTEST_ENGINE", "CHARGES_MODEL", "SLIPPAGE_MODEL"], tracked: ["ROBUSTNESS_LAB"] },
  MACRO_MANAGER: { required: ["MACRO_EVENTS"], tracked: ["FX_DATA"] },
  GLOBAL_MARKETS_ANALYST: { required: ["MACRO_EVENTS", "FX_DATA"], tracked: ["NEWS_SUMMARISATION"] },
  CORP_INTEL_MANAGER: { required: ["CORPORATE_FILINGS"], tracked: ["EARNINGS_CALENDAR"] },
  EARNINGS_ANALYST: { required: ["CORPORATE_FILINGS", "EARNINGS_CALENDAR"], tracked: ["CORPORATE_ACTIONS"], priority: "Medium" },
  COMPLIANCE_MANAGER: { required: ["SEBI_MONITORING", "SECRETS_AUDIT"], tracked: ["NEWS_INGESTION"] },
  REGULATORY_WATCHDOG: { required: ["SEBI_MONITORING"], tracked: ["NEWS_INGESTION"] },
  AI_RESEARCH_MANAGER: { required: ["AGENT_EVAL_BENCHMARKS", "KRONOS_FALLBACK"], tracked: ["ORCHESTRATION_TOOLS"] },
  MODEL_DRIFT_ANALYST: { required: ["DRIFT_MONITORING", "FORECAST_EVAL"], tracked: ["ML_PREDICTION"] },
};

export interface RegistrySkill {
  name: string;
  status: SkillStatus;
  required: boolean;
  evidence: string[];
  evidenceMissing: string[];
  verifiedSuite: string | null;
  note?: string;
  blockedReason?: string;
  recommendedResource?: string;
}

export interface RegistryEmployee {
  employee_id: string;
  employee_name: string;
  role: AgentRole;
  department: string;
  department_key: DeptKey;
  job_title: string;
  manager: string;
  permission_level: string;
  trading_permission: "NONE";
  responsibilities: string[];
  required_skills: string[];
  skills: RegistrySkill[];
  counts: Record<SkillStatus, number>;
  competency_score: number;
  development_priority: "Critical" | "High" | "Medium" | "Low";
  last_audited: string;
}

const RESPONSIBILITIES: Partial<Record<AgentRole, string[]>> = {
  MASTER_MANAGER: ["Chair the committee with evidence-backed decisions", "Report honestly to the owner", "Escalate risk halts"],
  RISK_MANAGER: ["Enforce deterministic risk limits", "Own the kill switch", "Block any trade failing the gate"],
  SKILLS_DEV_MANAGER: ["Audit the whole workforce's skills", "Research GitHub for capability upgrades", "Propose tested, reversible upgrades"],
};

function resolveStatus(spec: SkillSpec, required: boolean): { skill: RegistrySkill } {
  const evidence: string[] = [];
  const evidenceMissing: string[] = [];
  let verifiedSuite: string | null = null;
  for (const p of spec.ev ?? []) {
    if (existsSync(path.resolve(process.cwd(), p))) evidence.push(p);
    else evidenceMissing.push(p);
  }
  let testSuite: string | null = null;
  for (const t of spec.tests ?? []) {
    if (existsSync(path.resolve(process.cwd(), t))) {
      const suiteKey = Object.keys(VERIFIED_SUITES).find((k) => t.startsWith(k) || t === k) ?? null;
      if (suiteKey && VERIFIED_SUITES[suiteKey]) { testSuite = t; break; }
      testSuite = testSuite ?? t; // exists but suite not verified → UNVERIFIED
    }
  }
  let status: SkillStatus;
  if (spec.blocked) status = "BLOCKED";
  else if (spec.ev?.length || spec.tests?.length) {
    if (evidenceMissing.length && evidence.length === 0) status = "MISSING";
    else if (testSuite && VERIFIED_SUITES[Object.keys(VERIFIED_SUITES).find((k) => (testSuite as string).startsWith(k)) ?? ""]) status = "IMPLEMENTED";
    else if (testSuite) status = "UNVERIFIED";
    else status = "PARTIAL";
  } else {
    status = required ? "MISSING" : "PROMPT_ONLY";
  }
  return {
    skill: {
      name: spec.name,
      status,
      required,
      evidence,
      evidenceMissing,
      verifiedSuite: testSuite && status === "IMPLEMENTED" ? testSuite : null,
      note: spec.note,
      blockedReason: spec.blockedReason,
    },
  };
}

const RECOMMENDED: Partial<Record<string, string>> = {
  "Portfolio optimisation (efficient frontier/HRP)": "PyPortfolio/PyPortfolioOpt (MIT)",
  "TA-Lib indicator breadth": "TA-Lib/ta-lib-python (BSD-3-Clause)",
  "Kronos-mini real model inference": "shiyu-coder/Kronos + HF NeoQuasar/Kronos-base",
  "Financial news sentiment (NLP)": "candidate to be verified by discovery cycle",
  "Corporate-actions adjustment": "yfinance corporate-actions endpoints (Apache-2.0) — to be evaluated",
  "Peak-to-trough drawdown analytics": "ranaroussi/quantstats (Apache-2.0) — reference",
};

export function buildRegistry(now = new Date()): {
  schema_version: number;
  generated_at: string;
  verified_suites: Record<string, boolean>;
  summary: Record<string, number>;
  employees: RegistryEmployee[];
} {
  const employees: RegistryEmployee[] = [];
  const missingRoles: string[] = [];

  for (const agent of ROSTER) {
    const spec = ROLE_SKILLS[agent.role];
    if (!spec) { missingRoles.push(agent.role); continue; }
    const deptKey = (agent.dept ?? "EXEC") as DeptKey;
    const dept = DEPARTMENTS[deptKey];
    const managerRole = agent.role === "MASTER_MANAGER"
      ? "OWNER"
      : agent.role === (DEPT_MANAGER[deptKey] ?? "")
        ? "MASTER_MANAGER"
        : (DEPT_MANAGER[deptKey] ?? "MASTER_MANAGER");
    const managerAgent = managerRole === "OWNER"
      ? "Owner (human)"
      : managerRole === "MASTER_MANAGER"
        ? "The CEO (MASTER_MANAGER)"
        : `${ROSTER.find((a) => a.role === managerRole)?.name ?? managerRole} (${managerRole})`;

    const skills: RegistrySkill[] = [];
    for (const id of spec.required) {
      const s = resolveStatus(S[id], true).skill;
      if (s.status === "MISSING" || s.status === "BLOCKED" || s.status === "PROMPT_ONLY") s.recommendedResource = RECOMMENDED[S[id].name];
      skills.push(s);
    }
    for (const id of spec.tracked ?? []) {
      const s = resolveStatus(S[id], false).skill;
      if (s.status === "MISSING" || s.status === "BLOCKED" || s.status === "PROMPT_ONLY") s.recommendedResource = s.recommendedResource ?? RECOMMENDED[S[id].name];
      skills.push(s);
    }

    const counts = {
      IMPLEMENTED: 0, PARTIAL: 0, PROMPT_ONLY: 0, MISSING: 0, OUTDATED: 0, UNVERIFIED: 0, BLOCKED: 0,
    } as Record<SkillStatus, number>;
    for (const s of skills) counts[s.status] += 1;
    const total = skills.length || 1;
    const score = Math.round(((counts.IMPLEMENTED + 0.5 * counts.PARTIAL) / total) * 100);

    const missingRequired = skills.filter((s) => s.required && (s.status === "MISSING" || s.status === "BLOCKED")).length;
    let priority = spec.priority ?? (missingRequired >= 3 ? "High" : missingRequired >= 1 ? "Medium" : "Low");
    if (agent.role === "MASTER_MANAGER" && missingRequired > 0) priority = "High";

    employees.push({
      employee_id: agent.role.toLowerCase(),
      employee_name: agent.name,
      role: agent.role,
      department: dept?.label ?? deptKey,
      department_key: deptKey,
      job_title: agent.title ?? "",
      manager: managerAgent,
      permission_level: DEPT_PERMISSION[deptKey] ?? "RESEARCH_ONLY",
      trading_permission: "NONE",
      responsibilities: RESPONSIBILITIES[agent.role] ?? [`${agent.title ?? agent.role} duties per department charter`],
      required_skills: spec.required.map((id) => S[id].name),
      skills,
      counts,
      competency_score: score,
      development_priority: priority as RegistryEmployee["development_priority"],
      last_audited: now.toISOString(),
    });
  }

  if (missingRoles.length) {
    throw new Error(`[registry] roster roles without a skill mapping — audit incomplete: ${missingRoles.join(", ")}`);
  }
  if (employees.length !== ROSTER.length) {
    throw new Error(`[registry] employee count mismatch: built ${employees.length}, roster has ${ROSTER.length}`);
  }

  const summary: Record<string, number> = {
    employees: employees.length,
    departments: Object.keys(DEPARTMENTS).length,
    IMPLEMENTED: 0, PARTIAL: 0, PROMPT_ONLY: 0, MISSING: 0, OUTDATED: 0, UNVERIFIED: 0, BLOCKED: 0,
  };
  for (const e of employees) for (const k of countsKeys) summary[k] += e.counts[k];

  return {
    schema_version: REGISTRY_SCHEMA_VERSION,
    generated_at: now.toISOString(),
    verified_suites: VERIFIED_SUITES,
    summary,
    employees,
  };
}

const countsKeys = ["IMPLEMENTED", "PARTIAL", "PROMPT_ONLY", "MISSING", "OUTDATED", "UNVERIFIED", "BLOCKED"] as const;

/** Skills Manager identity guard — this module is the registry of record. */
export function isSkillsManager(role: string): boolean {
  return role === SKILLS_MANAGER_ROLE;
}
