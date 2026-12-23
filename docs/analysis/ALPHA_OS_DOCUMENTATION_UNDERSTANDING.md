# Alpha OS Documentation Understanding

Date: 2026-12-23.
Phase: Phase 0 — Complete Alpha OS Documentation Review.
Repository: https://github.com/kishoreprince51/alpha-os

## 1. Original Project Vision

Alpha OS is a virtual investment research company for Indian markets (NSE/BSE). It is a team of specialized AI agents that independently analyses markets, debates opportunities, is challenged by an adversarial red team, is overruled by a deterministic risk engine that no agent can bypass, and produces fully traceable BUY/SELL/HOLD/NO_TRADE recommendations. A human operator approves or rejects every trade. Default mode is research-only. Paper trading is simulated and labeled. Live trading is hard-disabled in code until the operator completes the SEBI/broker algo checklist.

The system is described as an "AI Investment Committee" (ARCHITECTURE.md v1.0, 2026-11-11). It was later expanded to "Alpha OS" (19 departments, 51 agents) via the Alpha 3.0 upgrade (ALPHA3_PLAN.md, ALPHA3_REPORT.md).

The platform targets a single operator (personal use, no clients, no fees). It is designed for localhost deployment on Windows with SQLite. No multi-user auth in v1.

## 2. Current Product Scope

### 2.1 Core Modules (from FEATURES.md)

1. Market-data abstraction (providers) — PARTIAL to VERIFIED
2. Real-time WebSocket ingestion — PARTIAL
3. Stock discovery engine (scanner) — VERIFIED
4. Technical analysis (RSI/MACD/EMA/SMA/VWAP/Supertrend/Bollinger/ADX/S-R/patterns) — VERIFIED
5. Fundamental analysis — IMPLEMENTED
6. News & sentiment analysis — IMPLEMENTED
7. Quantitative research — VERIFIED
8. F&O research — PARTIAL to VERIFIED
9. Multi-agent committee (11 agents) — VERIFIED
10. Discussion room + traceable evidence — VERIFIED
11. Deterministic risk engine — VERIFIED
12. Recommendation output (§10 JSON) — VERIFIED
13. Paper trading — VERIFIED
14. Human approval & broker gate — VERIFIED (paper)
15. Memory & learning — IMPLEMENTED
16. Dashboard UX (20 sections) — VERIFIED

### 2.2 Advanced Features (from FEATURES.md)

1. Agent Performance Leaderboard — VERIFIED
2. Market Regime Detection — PARTIAL (lite, VERIFIED for what ships)
3. AI Red Team & Adversarial Review — VERIFIED (in-committee)
4. Multi-Timeframe Confluence — PARTIAL (lite, VERIFIED for what ships)
5. Capital Survival Engine — VERIFIED (lite)
6. Event & Economic Calendar — PARTIAL (lite, VERIFIED for what ships)
7. Strategy Tournament — SCAFFOLD
8. Post-Trade Forensics — PARTIAL (lite, VERIFIED for what ships)

### 2.3 Alpha 3.0 Additions (from ALPHA3_REPORT.md)

- 19 departments, 51 agents
- Two-way Telegram with approval buttons
- Skills Intelligence department with GitHub discovery
- Owner approval workflow (OwnerApproval with unique codes, expiry, replay protection)
- Budget management (BudgetConfig, BudgetDay)
- Multi-timeframe intraday research
- Decision Accountability Ledger (DecisionLedger)
- 15 new Prisma models

## 3. Intended Architecture

### 3.1 Runtime Topology (from ARCHITECTURE.md)

- Browser: single page `/`, React 19 + Next.js 16 App Router, Tailwind 4, shadcn/ui, 24 dashboard sections switched client-side
- Next.js server (port 3000): API route handlers, committee orchestrator (LangGraph-inspired state machine in TypeScript), LLM layer (Z.ai GLM / Ollama / none), Prisma ORM (single writer)
- Python engine (engine/): deterministic compute kernel, indicators, scanner, risk engine, paper-trading math, quant models, mock data generator, regime, F&O, events
- SQLite (db/custom.db): instruments, bars, news, events, sessions, messages, recommendations, predictions, orders, positions, trades, snapshots, risk config, risk events, audit log, provider status, model runs

### 3.2 Transport

- CLI-per-call: `python3 engine/cli.py <command>` with JSON on stdin/stdout. Stateless, survives process recycling. Adds 0.5-1s interpreter startup.
- FastAPI service (engine/api.py) for local/Docker deployments. ENGINE_MODE=cli|http selects transport.

### 3.3 Single-Writer Rule

Python computes and returns JSON; it never touches the database. Prisma is the only database client.

### 3.4 Why TypeScript Orchestration

LangGraph proper is Python; our agent state machine is an original, explicitly LangGraph-inspired implementation in TypeScript. This keeps LLM calls (z-ai-web-dev-sdk is server-side TypeScript) and DB writes in one runtime, with deterministic math delegated to Python.

## 4. Backend and Frontend Design

### 4.1 Backend

- Next.js 16 App Router with API route handlers under src/app/api/
- Committee orchestrator: typed nodes, shared state, conditional edges, checkpoint = DB session row
- LLM layer: provider abstraction {zai | ollama | none}, strict JSON schema, temperature-capped, per-session call budget (default 12), token cap, circuit breaker (3 consecutive failures => 10-minute fallback)
- Deterministic fallback: when LLM unavailable, debate text generated from templates over the same evidence
- Prisma ORM with SQLite (single writer)

### 4.2 Frontend

- Single SPA route (/) with 24 dashboard sections switched client-side (sidebar navigation)
- lightweight-charts candlesticks with TradingView attribution
- Dark/light theme via CSS vars
- Mobile responsive (390x844 verified)
- 20+ navigable sections

## 5. AI-Agent Responsibilities

### 5.1 The Committee (11 agents per ARCHITECTURE.md)

| # | Agent | Role |
|---|---|---|
| A | Master Investment Manager | Aggregates weighted votes + risk gate + red-team verdict; emits final Recommendation; cannot override risk engine |
| B | Market Analyst | Index context + regime-lite classification |
| C | Technical Analyst | Python indicators on daily+weekly bars |
| D | Fundamental Analyst | Seeded per-instrument fundamentals (mock-labeled) |
| E | News & Sentiment Analyst | DB NewsItem records with sentiment, source reliability, publication timestamps |
| F | Quantitative Research Analyst | Python logistic regression + random forest + gradient boosting with walk-forward evaluation |
| G | F&O Specialist (lite) | Option chain metrics on labeled data |
| H | Bull Researcher | LLM narrative grounded ONLY in evidence set |
| I | Bear Researcher | Same constraints; attacks bull case |
| J | Risk Manager | Narrates deterministic Python verdict; cannot modify position size or limits |
| K | Skeptic / Auditor | Checks hallucination, stale timestamps, look-ahead risk, consensus-without-evidence |

### 5.2 Grounding Audit

Before master decision, auditor verifies every number/symbol in LLM debate text exists in evidence payloads. Ungrounded claims are struck and logged.

### 5.3 Alpha 3.0 Expansion (19 departments, 51 agents)

Departments: Executive Management, Market Intelligence, Market Data Engineering, Market Microstructure, Technical Research, Fundamental Research, Quantitative Research, F&O and Options Research, Risk Management, Portfolio Construction, Strategy Research, Strategy Validation, Backtesting and Simulation, Macro Economics, Corporate Intelligence, Regulatory and Compliance, AI Model and Agent Research, Knowledge Mgmt/QA/Security/Observability, Skills Intelligence and Agent Development.

## 6. Quantitative and Trading Architecture

### 6.1 Risk Engine (engine/alpha/risk.py)

Pure functions — no I/O, no randomness, no clock reads (time injected). Only this engine disposes.

Checks: per-trade risk (default 0.5%), daily loss (1.5%), weekly drawdown (6%), single-stock exposure (10%), sector concentration (25%), max open positions (8), consecutive-losing-days halt (3), leverage disabled, event-window restriction.

Kill switch: persisted flag + reason; when engaged, all approvals/orders/research actions refused at API layer.

### 6.2 Paper Trading

Seams: quote source → order validator → fill model (slippage + charges) → position keeper → risk gate. Simulated fills with slippage bps model + statutory charge estimate (brokerage, STT, exchange txn, SEBI, stamp, GST — labeled indicative estimates). Duplicate-order protection via idempotency key. All paper artifacts labeled SIMULATED.

### 6.3 Senior Trader Decision Engine (2026-12-07)

Central decision flow: market context → regime → setup detection (11 methods) → entry plan → stop-loss engine (11 methods, no-widening) → target engine (T1/T2/T3) → position sizer → R:R + expectancy → liquidity analyzer → portfolio exposure check → execution plan → 20-question checklist. NO_TRADE is first-class with 17 structured reason codes.

### 6.4 Backtesting (2026-12-06 remediation)

Event-sequenced with explicit per-bar priority. Multi-symbol simulation in engine/alpha/backtest_portfolio.py. Execution metadata block on every result.

### 6.5 Market Data

Providers: MockProvider (SIMULATED), YahooProvider (UNOFFICIAL, 60s cache, 429 => DEGRADED), KiteProvider/AngelProvider/UpstoxProvider (LIVE, inert without keys). Every value carries source badge + timestamp. Stale inputs block recommendation generation. Yahoo data excluded from order-price validation.

## 7. Market-Data Strategy

- Source badge system: MOCK / UNOFFICIAL / LIVE on every displayed value
- Freshness + failover state persisted (DataProviderStatus)
- Yahoo data is unofficial and unlicensed for redistribution — labeled UNOFFICIAL, never used for order placement, disable switch in Settings
- Synthetic data labeled MOCK DATA everywhere
- DATA UNAVAILABLE displayed rather than invented prices
- Data rights enforced server-side (SOURCE_PURPOSES, enforceBarPurposes, PERMISSION_CATEGORY_META)
- Exchange calendar + holidays part of seed

## 8. Paper-Trading Workflow

Recommendation → operator Approve/Reject → PaperOrder (PENDING_APPROVAL → APPROVED → FILLED) via paper.py simulate_fill (slippage + charges) → PaperPosition → exit (target/stop evaluated on bar updates, or manual) → PaperTrade journal row + post-trade forensics-lite report.

## 9. Risk-Management Principles

- Deterministic Python risk engine — pure functions, no I/O, no randomness
- Agents may propose; only engine disposes
- No martingale / no revenge sizing / no unlimited leverage — asserted by unit tests
- Kill switch: manual + automatic triggers (daily loss, weekly drawdown, consecutive loss)
- Position sizing: fixed-fractional, cap-adjusted down only
- Min R:R gate (default 1.2)
- Event-window restriction (high-impact calendar events nearby => new-entry block)
- Leverage disabled (403 LEVERAGE_PROHIBITED)
- No AI override of any limit

## 10. Database and Persistence Design

Prisma + SQLite. Models: Instrument, PriceBar, NewsItem, EconomicEvent, CommitteeSession, CommitteeMessage, Recommendation, AgentProfile, AgentPrediction, PaperOrder, PaperPosition, PaperTrade, PortfolioSnapshot, RiskConfig, RiskEvent, AuditLog, DataProviderStatus, ScanRun, ModelRun, StrategyRecord, Setting, and Alpha 3.0 additions (Department, SkillSourceRepo, DiscoveryRun, SkillRecord, SkillEvaluation, SkillAssignment, TrainingProgram, UpgradeProposal, SkillGap, OwnerApproval, ManagerMessage, BudgetConfig, BudgetDay, DecisionLedger, TelegramInbound).

Migrations: prisma migrate (dev uses db push for speed; production path documented).

## 11. API and Integrations

### 11.1 API Design

Base URL: http://localhost:3000/api. All responses: {"ok": true, "data": ...} or {"ok": false, "error": CODE, "detail": "..."}.

Security model (v1): single-operator, localhost. Public deployment MUST add authentication first.

### 11.2 Key API Routes

- System: /health, /health (engine_ping)
- Market data: /market/monitor, /instruments, /instruments/{symbol}
- Scanner: /scan
- Committee: /committee, /committee/{id}
- Recommendations: /recommendations, /recommendations/{id}/approve, /recommendations/{id}/reject
- Paper trading: /paper/portfolio, /paper/orders, /paper/positions, /paper/journal, /paper/reconcile
- Risk: /risk, /risk/config, /risk/kill, /risk/evaluate, /risk/exposure, /risk/alerts
- Intelligence: /leaderboard, /models, /regime, /fno, /events, /strategies
- Decision engine: /decision/evaluate, /decision/checklist, /decision/sizing
- Trades: /trades, /trades/events
- Review: /review
- System admin: /providers, /audit, /settings
- Auth: /auth/login, /auth/logout, /auth/status, /auth/setup
- Alpha 3.0: /skills, /approvals, /budget, /departments, /ceo/messages, /ledger
- Sync: /sync

### 11.3 Integrations

- QuantDinger (vendor/quantdinger): library/research source, Apache-2.0, 205 strategies, 444 indicators, 80 MCP tools. Adapter implemented (engine/alpha/quantdinger_adapter.py). Phase 5 (MCP live) BLOCKED, Phase 6 (Factor Lab) BLOCKED.
- Market Lab (vendor/market-lab): MIT, SMC patterns. Not integrated.
- OpenBB, QLib, TradingAgents, OpenBar, PyneCore: NOT CLONED, NOT INTEGRATED.
- Telegram: outbound works; inbound two-way implemented (Alpha 3.0).
- Broker adapters: Kite/Angel/Upstox coded but inert without keys.

## 12. Security Restrictions

- Live trading disabled by default (LIVE_TRADING_ENABLED=false, ENABLE_LIVE_ORDER_EXECUTION=false)
- Owner authentication: bootstrap token → password → session cookie; edge proxy gate; RBAC OWNER/SYSTEM
- Rate limiting: login 8/15min, setup 5/15min, password 6/15min
- CSRF: same-origin enforcement active
- Secrets: environment variables only; never in DB, code, or logs
- Audit log: append-only, never updated or deleted
- No authentication in v1 by design (single-operator desktop); public deployment must add auth first
- Leverage disabled (403 LEVERAGE_PROHIBITED)
- Kill switch: manual + automatic
- Cross-origin mutation protection

## 13. Existing and Planned Features

### 13.1 Implemented and Verified

- Committee pipeline (6 analysts → bull/bear debate → risk gate → red team → master decision)
- Risk engine (all limits, kill switch, halts, cap-adjusted sizing)
- Paper trading (simulated fills, charges, positions, journal, snapshots)
- Backtesting (event-sequenced, multi-symbol, costs)
- Market data (mock, yahoo unofficial, broker adapters inert)
- F&O research (greeks, chain metrics, payoff)
- Quant walk-forward (ensemble, NO_EDGE verdict)
- Agent Performance Leaderboard
- Capital Survival Engine
- Event & Economic Calendar
- Post-Trade Forensics (lite)
- Market Regime Detection (lite)
- Multi-Timeframe Confluence (lite)
- Senior Trader Decision Engine
- Alpha 3.0: 19 departments, Telegram two-way, Skills Intelligence, Budget management, Decision Ledger

### 13.2 Partial / Scaffold

- Strategy Tournament (SCAFFOLD)
- Market Regime ML-classifier (roadmap)
- Full multi-timeframe engine (roadmap)
- Full post-trade forensics (roadmap)
- Real-time WebSocket ingestion (roadmap)
- F&O multi-leg margin modeling (roadmap)
- Broker adapters (inert without keys)
- QuantDinger integration (Phases 5-7 blocked)

### 13.3 Not Implemented

- Live trading (disabled by design)
- PostgreSQL (SQLite chosen deliberately)
- WebSocket tick bus
- Multi-user auth
- ML-based regime classifier
- 1m/4h timeframes
- F&O margin model
- Broker live data
- QuantDinger sidecar/MCP live connection
- Strategy Evolution/Factor Lab (blocked)

## 14. Deployment and Hardware Constraints

- Windows: scripts/windows/install_windows.bat, start_windows.bat
- Docker: docker-compose.yml (app + engine-http), Dockerfile
- Production image: non-root user, runs bun run db:migrate && bun run start
- Hardware: AMD Ryzen 5 3550H, 8 logical CPUs, 5.9 GB RAM, D: 322 GB free
- Python 3.11.9 is the production engine interpreter
- Bun 1.4.4, Node 24.19.0
- Docker CLI: not found in this environment
- WSL2 Ubuntu available for heavier workloads
- SQLite (zero-config, single-node)
- No ARM64 verification done

## 15. Documented Limitations and Unresolved Decisions

### 15.1 Known Limitations (from various docs)

- SQLite (not Postgres/Redis) — chosen deliberately
- Fundamentals/news/events are mock-labeled seeds
- F&O is research-lite (no multi-leg margin modeling)
- Strategy Tournament, Market Regime ML-classifier, full multi-timeframe engine, full post-trade forensics are scaffolds/lite
- No WebSocket tick stream in v1
- LLM output non-determinism (mitigated by structured outputs + grounding audit + fallback)
- 1m/3m intraday frames need finer data source (honest UNAVAILABLE)
- Unauthenticated GitHub discovery quota-limited (60/h shared IP)
- Annex departments have real org/task messaging surfaces but specialist research features build on existing engine in later phases
- Training benchmarks validate capability readiness but do not hot-swap engine internals
- Data remains SIMULATED/UNOFFICIAL — labeled everywhere

### 15.2 Unresolved Decisions

- Whether to add LICENSE file (unclear third-party licensing)
- Whether to create main branch from release/github-publication
- Whether to clean up 56 lint errors
- Whether to audit 5 transitive dependency vulnerabilities
- Whether to review 42 PUBLIC API routes individually
- Whether to enable live trading (explicitly NOT authorized)
- QuantDinger integration strategy (library vs sidecar)
- Broker selection (Kite/Angel/Upstox)
- PostgreSQL migration timing

## 16. Documentation Inventory Summary

Total documentation files: hundreds (exact count difficult due to find timeout; estimated 150+ .md files across root, docs/, reports/, engine/, scripts/, and other directories).

Key documentation categories:
- Architecture: ARCHITECTURE.md, ARCHITECTURE_MIGRATION_PLAN.md, SYSTEM_ARCHITECTURE.md, CURRENT_ARCHITECTURE.md
- Features: FEATURES.md, FEATURE_GAP_ANALYSIS.md, FEATURE_GAP_REPORT.md
- Implementation: IMPLEMENTATION_STATUS.md, IMPLEMENTATION_ROADMAP.md, FINAL_IMPLEMENTATION_REPORT.md
- API: API_DOCUMENTATION.md, API_AVAILABILITY_MATRIX.md, API_COMPATIBILITY_REPORT.md
- Risk/Compliance: RISK_MANAGEMENT.md, COMPLIANCE_CHECKLIST.md, SECURITY_AND_RISK.md, SECURITY_AUDIT.md
- Testing: TESTING_REPORT.md, TEST_REPORT.md, TEST_REPORT.md (multiple)
- Audit: ALPHA_OS_AUDIT.md, ALPHA_OS_BASELINE_AUDIT.md, EXISTING_SYSTEM_AUDIT.md, EXISTING_FEATURE_AUDIT.md
- Phase reports: PHASE_2A_*, PHASE_2B_*, PHASE_3_*, PHASE_4_*, PHASE_5_*, PHASE_6_*
- QuantDinger: QUANTDINGER_*, QUANTDINGER_AUDIT.md, QUANTDINGER_INTEGRATION.md
- Strategy: STRATEGY_*, STRATEGY_CATALOG.md, STRATEGY_REGISTRY_DESIGN.md
- Market data: MARKET_DATA_*, INDIAN_MARKET_*
- Skills: SKILLS_INDEX.md, SKILL_REGISTRY.md, SKILLS_MANAGER_*
- Agent/Office: AGENT_ORGANISATION.md, BOSS_AGENT_HIERARCHY.md, CHIEF_TRADING_DECISION_ENGINE.md
- Repository sync: REPOSITORY_SYNC_*, REPOSITORY_COMPARISON.md, REPOSITORY_UPDATE_REPORT.md
- Alpha 3.0: ALPHA3_PLAN.md, ALPHA3_REPORT.md
- Audit docs (docs/audit/): REMEDIATION_BASELINE.md, FINAL_REMEDIATION_REPORT.md, FINAL_ACCEPTANCE_REPORT.md, E2E_TEST_RESULTS.md, KNOWN_LIMITATIONS.md
- Security docs (docs/security/): API_ROUTE_SECURITY_MATRIX.md
- Skills docs (docs/): EMPLOYEE_*, SKILLS_MANAGER_*, SKILLS_UPGRADE_*, etc.
- Independent audit: INDEPENDENT_AUDIT_* (12+ files)
- Platform audits: PLATFORM_AUDIT_* (6 files)
- API Anything: API_ANYTHING_* (11 files)
- ML: ML_*, ML_RESEARCH_*, ML_TRAINING_PIPELINE.md
- Reports directory: reports/ (75+ files)
- Engine: engine/ (Python code + tests)
- Scripts: scripts/ (test scripts, migration scripts, build scripts)

## 17. Distinguish Documented vs Implemented

### Documented AND Implemented
- Committee pipeline (verified by tests and browser)
- Risk engine (verified by 18 pytest tests)
- Paper trading (verified by API tests)
- Backtesting (verified by 40 pytest tests)
- Market data providers (verified by monitor tests)
- F&O research (verified by greeks tests)
- Quant walk-forward (verified by tests)
- Agent Performance Leaderboard (verified by API tests)
- Capital Survival Engine (verified by tests)
- Event Calendar (verified by tests)
- Post-Trade Forensics (verified by tests)
- Market Regime Detection (verified by tests)
- Multi-Timeframe Confluence (verified by tests)
- Senior Trader Decision Engine (verified by tests)
- Alpha 3.0 (verified by 61/61 E2E tests)
- Authentication (verified by 28 auth tests)
- Skills Manager (verified by tests)

### Documented BUT Partially Implemented
- Real-time WebSocket ingestion (v1 uses simulated ticks)
- Market Regime Detection (lite version, no ML classifier)
- Multi-Timeframe Confluence (lite, no 1m/4h streams)
- Post-Trade Forensics (lite, no full forensics)
- F&O research (no multi-leg margin modeling)
- QuantDinger integration (Phases 5-7 blocked)
- Telegram inbound (partial)
- Broker adapters (inert without keys)
- UI screens for new analytics (API ready, UI not built)

### Documented BUT NOT Implemented
- Live trading (disabled by design)
- PostgreSQL (deferred)
- WebSocket tick bus (roadmap)
- Multi-user auth (roadmap)
- ML-based regime classifier (roadmap)
- 1m/4h timeframes (roadmap)
- F&O margin model (roadmap)
- QuantDinger sidecar/MCP live connection (blocked)
- Strategy Evolution/Factor Lab (blocked)
- Strategy Tournament engine harness (scaffold only)

### Implemented BUT NOT Documented (or poorly documented)
- API route security matrix (generated, not in original docs)
- Remediation audit reports (created during remediation)
- E2E test results (created during remediation)
- Known limitations (created during remediation)

### Documentation Outdated
- TESTING_REPORT.md references 52 pytest tests (now 575+)
- API_DOCUMENTATION.md references 93 routes (now 175 route files)
- EXISTING_SYSTEM_AUDIT.md references 93 API routes, 137 verb handlers (now 175 files, 248 handlers)
- FEATURES.md references 52 pytest tests (now 575+)
- Multiple docs reference "12 agents" (now 51 agents after Alpha 3.0)
- IMPLEMENTATION_STATUS.md references 546 passed engine tests (now 575)
- Some docs reference "no authentication in v1" (auth now implemented)

### Needs Investigation
- Whether all 150+ .md files are current and accurate
- Whether docs/ directory contains all required documentation
- Whether reports/ directory (75+ files) contains redundant/outdated reports
- Whether vendor/ directory contains actual submodules
- Whether all referenced source paths still exist after refactoring