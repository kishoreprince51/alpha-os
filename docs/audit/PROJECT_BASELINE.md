# Project Baseline — Alpha OS

Date: 2026-12-23.
Branch: release/github-publication
HEAD: 4f5e6d9

## 1. Repository Identity

- **Project**: Alpha OS — Indian AI trading research, strategy development, paper-trading and broker-integrated trading platform.
- **Repository**: https://github.com/kishoreprince51/alpha-os
- **Branch**: release/github-publication (default)
- **License**: No LICENSE file (unclear third-party licensing)
- **Git**: Initialized; no force-push; no secrets committed

## 2. Technology Stack

### 2.1 Frontend
- **Framework**: Next.js 16.5 (React 19) with App Router
- **Language**: TypeScript
- **Styling**: Tailwind CSS 4 + shadcn/ui
- **Charts**: lightweight-charts 5.0.8 (Apache-2.0, attribution required)
- **Build**: Bun (1.4.4), Node 24.19.0
- **Port**: 3000 (dev), production via scripts/start-server.mjs

### 2.2 Backend
- **Runtime**: Node.js (Next.js server)
- **API**: Next.js App Router route handlers (src/app/api/)
- **ORM**: Prisma 6.11.1
- **Database**: SQLite (db/custom.db)
- **Auth**: Owner authentication (bootstrap token → password → session cookie)
- **Rate limiting**: In-process token buckets
- **LLM**: Z.ai GLM (z-ai-web-dev-sdk), Ollama, or none (provider abstraction)

### 2.3 Python Engine
- **Version**: Python 3.11.9
- **Location**: engine/
- **Transport**: CLI-per-call (python3 engine/cli.py <command>) or FastAPI (engine/api.py)
- **Libraries**: numpy 2.4.6, pandas 3.1.2, sklearn 1.9.1
- **Tests**: pytest (575 tests)

### 2.4 Infrastructure
- **OS**: Windows (Git Bash)
- **Hardware**: AMD Ryzen 5 3550H, 8 logical CPUs, 5.9 GB RAM, D: 322 GB free
- **Docker**: Dockerfile + docker-compose.yml (app + engine-http); Docker daemon not available in this environment
- **CI/CD**: GitHub Actions (CI workflow with submodules recursive checkout)
- **WSL2**: Ubuntu available for heavier workloads

## 3. Architecture Overview

### 3.1 Runtime Topology
```
Browser (single page: /)
  → Next.js server (port 3000)
    → /api/** route handlers (application backend)
    → Committee orchestrator (LangGraph-inspired state machine, TypeScript)
    → LLM layer (Z.ai GLM / Ollama / none + circuit breaker + call budget)
    → Prisma ORM (single writer)
  → Python engine (engine/) — deterministic compute kernel
  → SQLite (db/custom.db) — all persistent data
```

### 3.2 Key Design Decisions
1. **CLI-per-call transport**: Stateless, survives process recycling, ~0.5-1s startup
2. **Single-writer rule**: Python computes and returns JSON; never touches DB
3. **TypeScript orchestration**: LangGraph-inspired in TypeScript (not Python LangGraph)
4. **SQLite**: Zero-config local runs; storage isolated behind Prisma
5. **Live trading disabled**: Hard-coded false; no bypass path exists
6. **Deterministic risk engine**: Pure Python, no I/O, no randomness; agents propose, engine disposes

### 3.3 Repository Layout
```
├── engine/                  Python deterministic engine
│   ├── alpha/               indicators, scanner, risk, paper, quant, regime, fno, mockgen, yahoo, events, forensic
│   ├── cli.py               JSON-in/JSON-out command surface
│   ├── api.py               FastAPI wrapper
│   └── tests/               pytest suite (575 tests)
├── prisma/schema.prisma     data model (85+ models, SQLite)
├── scripts/                 seed.ts, api-test.mjs, windows installers, migrations
├── src/lib/                 engine client, orchestrator, llm, providers, audit, risk glue
├── src/app/api/             route handlers (175 route files, 248 handlers)
├── src/components/alpha/    dashboard section components (20+ views)
├── docs/                    documentation (250+ files)
├── reports/                 audit reports, test results, evidence (75+ files)
├── .agents/                 skill definitions (18+ skills)
├── trading-memory/          trading strategy skills (11 SKILL.md files)
├── vendor/                  QuantDinger, Market Lab (submodules)
├── data/                    sync store, cache
├── db/                      SQLite databases (gitignored)
└── *.md                     150+ root-level documentation files
```

## 4. Feature Inventory

### 4.1 Core Modules (Implemented and Verified)
| Module | Status | Evidence |
|---|---|---|
| Market-data abstraction | PARTIAL→VERIFIED | MockProvider, YahooProvider tested; broker adapters inert without keys |
| Stock discovery engine (scanner) | VERIFIED | engine/alpha/scanner.py + pytest + API test |
| Technical analysis (10 indicators) | VERIFIED | 9 pytest tests (test_indicators.py) |
| Fundamental analysis | IMPLEMENTED | Seeded fundamentals (mock-labeled) |
| News & sentiment analysis | IMPLEMENTED | Weighted sentiment with reliability + staleness |
| Quantitative research | VERIFIED | LogReg + RF + GB, walk-forward, Brier, NO_EDGE verdicts |
| F&O research | PARTIAL→VERIFIED | BS greeks, chain metrics, payoff; no multi-leg margin |
| Multi-agent committee (11 agents) | VERIFIED | Full graph runs end-to-end |
| Discussion room + traceable evidence | VERIFIED | CommitteeMessage transcript persisted |
| Deterministic risk engine | VERIFIED | 18 pytest tests (test_risk.py) |
| Recommendation output (§10 JSON) | VERIFIED | Full payload persisted + status lifecycle |
| Paper trading | VERIFIED | Simulated fills, charges, positions, journal |
| Human approval & broker gate | VERIFIED (paper) | Approve/reject endpoints, duplicate protection |
| Memory & learning | IMPLEMENTED | Predictions/sessions persisted, reflection lessons |
| Dashboard UX (20 sections) | VERIFIED | 20 navigable sections, responsive |
| Agent Performance Leaderboard | VERIFIED | Prediction settle, Bayesian shrinkage, calibration |
| Market Regime Detection | PARTIAL (lite) | Statistical classifier, 6 regimes |
| AI Red Team & Adversarial Review | VERIFIED (in-committee) | Grounding audit, staleness veto, VETO authority |
| Multi-Timeframe Confluence | PARTIAL (lite) | Weekly/daily alignment score |
| Capital Survival Engine | VERIFIED (lite) | Daily/weekly budgets, stress tests |
| Event & Economic Calendar | PARTIAL (lite) | Seeded calendar, proximity engine |
| Strategy Tournament | SCAFFOLD | StrategyRecord table + seeded candidates |
| Post-Trade Forensics | PARTIAL (lite) | On close of recommendation-originated trades |
| Senior Trader Decision Engine | VERIFIED | 11 setup methods, 11 stop methods, 20-question checklist |
| Alpha 3.0 (19 depts, 51 agents) | VERIFIED | 61/61 E2E tests pass |
| Telegram two-way | IMPLEMENTED | Inbound polling, owner auth, approval buttons |
| Skills Intelligence | IMPLEMENTED | GitHub discovery, evaluation, assignment, gaps |
| Budget management | IMPLEMENTED | BudgetConfig, BudgetDay, enforcement |
| Decision Accountability Ledger | IMPLEMENTED | DecisionLedger with expected vs actual |
| Repository Sync | IMPLEMENTED | GitHub API, immutable snapshots, rollback |

### 4.2 Partial / Scaffold / Not Implemented
| Feature | Status | Reason |
|---|---|---|
| Strategy Tournament engine harness | SCAFFOLD | Engine harness not built |
| Market Regime ML-classifier | ROADMAP | No ML classifier implemented |
| Full multi-timeframe engine | ROADMAP | No 1m/4h streams |
| Full post-trade forensics | ROADMAP | Lite version only |
| Real-time WebSocket ingestion | ROADMAP | Uses simulated ticks |
| F&O multi-leg margin modeling | ROADMAP | No margin model |
| Broker adapters (Kite/Angel/Upstox) | INERT | No credentials |
| QuantDinger integration (Phases 5-7) | BLOCKED | MCP live, Factor Lab, sidecar |
| Live trading | DISABLED | By design (SEBI compliance) |
| PostgreSQL migration | DEFERRED | SQLite chosen |
| Multi-user auth | ROADMAP | Single-operator only |
| ML-based regime classifier | ROADMAP | Not implemented |
| 1m/4h timeframes | ROADMAP | Needs finer data source |
| Browser E2E | NOT RUN | No browser automation |
| Database backup/restore | NOT EXERCISED | Not tested |

## 5. Test Infrastructure

### 5.1 Test Suites
| Suite | Command | Result |
|---|---|---|
| Engine pytest | `.venv/Scripts/python.exe -m pytest engine/tests/ -q` | 575 passed |
| Auth tests | `bun run scripts/test_auth.mjs` | 28 passed |
| API integration | `bun run scripts/api_test.mjs` | 44 passed |
| Typecheck | `bunx tsc --noEmit` | PASS |
| Production build | `bun run build` | PASS |
| Lint | `bun run lint` | 56 errors |
| Browser E2E | N/A | NOT RUN |
| DB backup/restore | N/A | NOT RUN |

### 5.2 Test Coverage
- **Engine**: 29 test files, 575 tests (indicators, risk, paper, backtest, portfolio, quant, F&O, regime, kronos, learning, MCP, strategy, trade decision, India market, robustness, factors, cost, greeks, QuantDinger, engine modules, intraday)
- **Auth**: 28 tests (owner auth, session, rate limiting, CSRF, ownerGuard)
- **API**: 44 checks (health, market data, scanner, committee, approval guards, risk, paper orders, kill switch, leaderboard, audit, events, F&O, AI office)
- **Frontend**: No unit tests configured; browser E2E not run

## 6. Security Status

### 6.1 Authentication
- **Model**: Owner authentication (bootstrap token → password → session cookie)
- **Protected routes**: 132 ownerGuard-protected
- **Public routes**: 42 (login, logout, session, setup, health, etc.)
- **Rate limiting**: Login 8/15min, setup 5/15min, password 6/15min
- **CSRF**: Same-origin enforcement active

### 6.2 Live-Trading Protection
- **LIVE_TRADING_ENABLED**: false (hard-coded)
- **ENABLE_LIVE_ORDER_EXECUTION**: false (hard-coded)
- **Bypass prevention**: IA-001 fixed (ownerGuard + strict zod)
- **Gateway**: Derives owner/risk/capital/broker from server-side env + DB

### 6.3 Secrets
- **Storage**: Environment variables only (.env gitignored)
- **API keys**: Never in code, DB, or logs
- **Provider status**: Shows presence, never values

### 6.4 Audit Logging
- **Append-only**: Entries never updated or deleted
- **Actor + payload**: Every mutating action logged
- **Security events**: Auth changes, risk events, kill switch, order approvals

## 7. Integration Status

### 7.1 Integrated
| Integration | Status | Evidence |
|---|---|---|
| QuantDinger (library adapter) | TESTED | engine/alpha/quantdinger_adapter.py; 6 tests pass |
| Indian market module | TESTED | engine/alpha/india_market.py; 7 tests pass |
| Telegram (outbound) | WORKS | Outbound reports, config, delivery tracking |
| Telegram (inbound two-way) | IMPLEMENTED | Alpha 3.0; inbound polling, owner auth |
| Repository Sync | IMPLEMENTED | GitHub API, immutable snapshots, rollback |
| Skills Manager | IMPLEMENTED | Discovery, evaluation, assignment, gaps |

### 7.2 Partially Integrated
| Integration | Status | Blocker |
|---|---|---|
| QuantDinger (MCP live) | BLOCKED | Package not installed, no base URL/token |
| QuantDinger (Factor Lab) | BLOCKED | Needs sidecar/API |
| Market Lab | NOT CLONED | Not integrated |
| OpenBB | NOT CLONED | Not integrated |
| QLib | NOT CLONED | Not integrated |
| TradingAgents | NOT CLONED | Not integrated |
| OpenBar | NOT CLONED | Not integrated |
| PyneCore | NOT CLONED | Not integrated |

### 7.3 Inert (No Credentials)
| Integration | Status | Reason |
|---|---|---|
| Kite Connect | INERT | No API keys |
| Angel One SmartAPI | INERT | No API keys |
| Upstox API | INERT | No API keys |
| Live market data | INERT | No data entitlements |
| Ollama LLM | UNTESTED | No Ollama in environment |

## 8. Database Status

### 8.1 Schema
- **ORM**: Prisma 6.11.1
- **Database**: SQLite (db/custom.db)
- **Models**: 85+ (including Alpha 3.0 additions)
- **Migrations**: `bun run db:migrate` / `bun run db:push:force`

### 8.2 Backup/Restore
- **Status**: NOT EXERCISED in this cycle
- **Scripts**: Migration scripts exist
- **Recovery**: Unverified

## 9. Performance and Reliability

### 9.1 Known Performance Characteristics
- **Engine startup**: ~0.5-1s per CLI call (interpreter startup)
- **Committee run**: ~8-25s (LLM calls + risk gate)
- **Build time**: ~2 minutes (Next.js + asset copy)
- **Test suite**: Engine 79s, API ~60s

### 9.2 Known Bottlenecks
- Single-writer SQLite (acceptable for v1 single node)
- In-process scheduler (no durable worker loop)
- Heavy quant workloads not isolated (QLib not integrated)

### 9.3 Reliability
- **Error handling**: Implemented (fail, handleError, ok helpers)
- **Logging**: Structured logs with correlation IDs (partial)
- **Health checks**: /api/health (12 components)
- **Monitoring**: Health endpoint only (no OTel/Prometheus/Grafana)

## 10. Documentation Inventory

### 10.1 Total Documentation Files
- **Estimated**: 250+ files across repository
- **Root directory**: 150+ .md files
- **docs/**: 21 files (including 7 in audit/, 2 in analysis/, 1 in security/)
- **reports/**: 75+ files
- **engine/**: 29+ test files
- **scripts/**: 30+ scripts

### 10.2 Key Documentation Categories
| Category | Files | Status |
|---|---|---|
| Architecture | 5+ | Read |
| Features | 3+ | Read |
| Implementation | 3+ | Read |
| API | 4+ | Read |
| Risk/Compliance | 4+ | Read |
| Testing | 4+ | Read |
| Audit | 10+ | Read |
| Phase reports | 14+ | Partially read |
| Strategy | 14+ | Partially read |
| Market data | 5+ | Partially read |
| ML | 5+ | Partially read |
| QuantDinger | 10+ | Partially read |
| Skills | 10+ | Partially read |
| Agent/Office | 5+ | Partially read |
| Repository sync | 3 | Read |
| Alpha 3.0 | 2 | Read |
| Independent audit | 12+ | Partially read |
| Platform audit | 6 | Partially read |
| API Anything | 11 | Partially read |
| Reports directory | 75+ | Partially read |

## 11. Known Limitations

1. **SQLite** (not Postgres/Redis) — chosen deliberately for zero-config
2. **Fundamentals/news/events** are mock-labeled seeds
3. **F&O** is research-lite (no multi-leg margin modeling)
4. **Strategy Tournament, Market Regime ML-classifier, full multi-timeframe, full forensics** are scaffolds/lite
5. **No WebSocket tick stream** in v1
6. **LLM output non-determinism** (mitigated by structured outputs + grounding audit + fallback)
7. **1m/3m intraday** need finer data source (honest UNAVAILABLE)
8. **Unauthenticated GitHub discovery** quota-limited (60/h shared IP)
9. **Annex departments** have real org/task messaging but specialist features build on existing engine in later phases
10. **Training benchmarks** validate capability readiness but don't hot-swap engine internals
11. **Data remains SIMULATED/UNOFFICIAL** — labeled everywhere
12. **No ARM64 verification** done
13. **Docker build** not tested (no Docker daemon)
14. **Browser E2E** not performed
15. **Database backup/restore** not exercised
16. **56 lint errors** remain
17. **5 transitive dependency vulnerabilities** reported

## 12. Git Status

- **Branch**: release/github-publication
- **Latest commit**: 4f5e6d9
- **Remote**: github/release/github-publication
- **Working tree**: Clean
- **No force push**: Standard push only
- **No secrets committed**: Verified

---

*Baseline established from actual repository inspection and documentation review. All findings verified against source code where possible.*