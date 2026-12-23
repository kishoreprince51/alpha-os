# ARCHITECTURE.md — Project Alpha · AI Investment Committee

**Version:** 1.0 · **Date:** 2026-11-11 · **Status:** Implemented as described (v1, core-depth delivery)

Project Alpha is a virtual investment research company: a team of specialized AI agents independently analyses the Indian markets (NSE/BSE), debates opportunities, is challenged by an adversarial red team, is overruled by a **deterministic risk engine that no agent can bypass**, and produces fully traceable BUY / SELL / HOLD / NO_TRADE recommendations. A human operator approves or rejects every trade. Default mode is **research-only**; paper trading is simulated and labeled; live trading is **hard-disabled in code** until the operator completes the SEBI/broker algo checklist (COMPLIANCE_CHECKLIST.md §1.2).

---

## 1. Runtime topology

```
┌──────────────────────────────────────────────────────────────────────────┐
│  Browser (single page: /)                                                │
│  React 19 + Next.js 16 App Router · Tailwind 4 · shadcn/ui               │
│  24 dashboard sections switched client-side (SPA, sidebar navigation)    │
│  lightweight-charts candlesticks (+ TradingView attribution)             │
└──────────────┬───────────────────────────────────────────────────────────┘
               │ fetch (relative URLs only)
┌──────────────▼───────────────────────────────────────────────────────────┐
│  Next.js server (port 3000)                                              │
│  • /api/** route handlers — the application backend                      │
│  • Committee orchestrator (LangGraph-STYLE state machine, TypeScript)    │
│  • LLM layer: Z.ai GLM (z-ai-web-dev-sdk, server-only) with provider     │
│    abstraction {zai | ollama | none} + circuit breaker + call budget     │
│  • Prisma ORM — ALL database reads/writes (single writer)                │
└───────┬──────────────────────────────────┬───────────────────────────────┘
        │ child_process.execFile (JSON in→out)                            │
┌───────▼───────────────────────┐  ┌───────▼──────────────────────────────┐
│  Python engine  (engine/)     │  │  SQLite  (db/custom.db)              │
│  Deterministic compute kernel │  │  instruments, bars, news, events,    │
│  • indicators / scanner       │  │  sessions, messages, recommendations,│
│  • RISK ENGINE (pure, tested) │  │  predictions, orders, positions,     │
│  • paper-trading math         │  │  trades, snapshots, risk config,     │
│  • quant models + walk-forward│  │  risk events, audit log, provider    │
│  • mock data generator        │  │  status, model runs                  │
│  • regime / F&O-lite / events │  └──────────────────────────────────────┘
│  CLI: engine/cli.py <cmd>     │   Also: engine/api.py FastAPI wrapper
└───────────────────────────────┘   (Docker Compose mode, same modules)
```

**Transport decision.** In this workspace the engine runs **CLI-per-call**: `python3 engine/cli.py <command>` with a JSON payload on stdin and a JSON result on stdout (exit code 0/1). This is stateless, survives process recycling, and adds ~0.5–1 s of interpreter startup — acceptable for on-demand operations (scan, committee run, risk check, fill simulation). The identical Python modules are additionally exposed as a **FastAPI service** (`engine/api.py`) for local/Docker deployments where a long-running engine is preferable; `ENGINE_MODE=cli|http` selects the transport in `src/lib/engine.ts`.

**Single-writer rule.** Python computes and returns JSON; it never touches the database. Prisma is the only database client. This eliminates dual-ORM drift and keeps the audit trail in one place.

**Why TypeScript orchestration?** The spec asks for LangGraph-style orchestration. LangGraph proper is a Python library; our agent state machine is an original, explicitly LangGraph-*inspired* implementation (typed nodes, shared state, conditional edges, checkpoint = DB session row). This keeps LLM calls (z-ai-web-dev-sdk is server-side TypeScript) and DB writes in one runtime, with the deterministic math delegated to Python. The pattern (analysts → debate → risk gate → master) is adapted from TradingAgents/FinRobot research (GITHUB_RESEARCH.md §3).

## 2. The committee (agent orchestration)

Graph phases (each phase appends `CommitteeMessage` rows; the full transcript is inspectable in the Discussion Room):

```
INIT ──► ANALYST TEAM (parallel) ──► DEBATE (1–2 rounds) ──► TRADE DRAFT
                                                            │
        ┌───────────────────────────────────────────────────┘
        ▼
RISK GATE (Python, deterministic) ──► RED TEAM / AUDITOR ──► MASTER DECISION
        │ veto ⇒ NO_TRADE                                   │
        └───────────────────────────────────────────────────┴──► PERSIST
```

| # | Agent (spec §3) | Implementation |
|---|---|---|
| A | Master Investment Manager | TS node; aggregates weighted votes + risk gate + red-team verdict; emits final `Recommendation`; cannot override risk engine |
| B | Market Analyst | Index context (NIFTY/BANKNIFTY/VIX bars) + regime-lite classification (Python `regime.py`) |
| C | Technical Analyst | Python `indicators.py` (RSI, MACD, EMA, SMA, VWAP, Supertrend, Bollinger, ATR, ADX, S/R levels, candle patterns) on daily+weekly bars |
| D | Fundamental Analyst | Seeded per-instrument fundamentals (mock-labeled); valuation flags (P/E vs sector, D/E, ROE, growth) |
| E | News & Sentiment Analyst | DB `NewsItem` records with sentiment, source reliability, publication timestamps; flags stale/low-reliability sources |
| F | Quantitative Research Analyst | Python `quant.py`: logistic regression + random forest + gradient boosting direction models with walk-forward evaluation; calibrated probability + honest model-quality disclaimer |
| G | F&O Specialist (lite) | Option chain metrics (PCR, OI change, IV, greeks via Black-Scholes) on labeled data for instruments that have chains |
| H | Bull Researcher | LLM narrative grounded ONLY in the evidence set (argument must cite evidence IDs) |
| I | Bear Researcher | Same constraints; must attack the bull case and state invalidation conditions |
| J | Risk Manager | Narrates the deterministic Python verdict; **cannot modify position size or limits** |
| K | Skeptic / Auditor | Checks hallucination (evidence grounding test), stale timestamps, look-ahead risk, "agents agreeing without evidence" pattern |

**Grounding audit (FinRobot-inspired).** Before the master decision, the auditor verifies that every number/symbol appearing in LLM debate text exists in the evidence payloads supplied to that speaker. Ungrounded claims are struck and logged; the affected argument loses weight.

**LLM layer.** Provider abstraction `{zai (default) | ollama | none}` selected in Settings. Every call: strict JSON schema, temperature-capped, per-session call budget (default 12), token cap, and a circuit breaker (3 consecutive failures ⇒ 10-minute fallback). **Deterministic fallback:** when the LLM is unavailable, debate text is generated from templates over the same evidence — the committee still functions and every recommendation remains traceable. Mode (`LLM` / `FALLBACK`) is stamped on the session.

**Traceability.** Every recommendation stores: the full structured payload (spec §10 JSON, Pydantic-validated on the Python side where computed and zod-validated on the TS side), the complete transcript, per-agent evidence, the risk-gate verdict, and the audit entries.

## 3. Deterministic risk engine (`engine/alpha/risk.py`)

Pure functions — no I/O, no randomness, no clock reads (time is injected). The UI/agents may *propose*; only this engine *disposes*.

- Inputs: `RiskConfig` (operator-editable), account state (equity, open positions, today's realized/unrealized P&L, weekly drawdown, consecutive losing days), proposed trade.
- Checks: per-trade risk ≤ `max_risk_per_trade_pct` (default 0.5%); daily loss ≤ `daily_loss_limit_pct` (1.5%); weekly drawdown ≤ `weekly_dd_limit_pct` (6%); single-stock exposure ≤ `max_single_stock_pct` (10%); sector concentration ≤ `max_sector_pct` (25%); max open positions; consecutive-losing-days halt (default 3 ⇒ auto kill switch); leverage disabled; event-window restriction (high-impact calendar events nearby ⇒ new-entry block, configurable).
- Outputs: verdict `ALLOWED | BLOCKED`, position size (whole shares respecting lot/quaternion constraints), stop-loss/target validation (minimum R:R gate, default 1.2), maximum-loss estimate, and human-readable reasons for every violated rule.
- **Kill switch:** persisted flag + reason; when engaged, all approvals/orders/research actions are refused at the API layer and the UI shows a global banner. Auto-engage triggers: daily loss breach, weekly drawdown breach, consecutive-loss halt, manual operator action. Dis-engaging requires explicit operator action and is audited.
- **No martingale / no revenge sizing / no unlimited leverage:** position sizing is risk-based (fixed fractional) only; there is no code path that increases size after losses — asserted by unit tests.

## 4. Market-data layer

```
DataProvider (interface: quote, bars, chain?, news?, status)
 ├── MockProvider        SIMULATED — synthetic GBM w/ regime shifts + volume model (engine/alpha/mockgen.py), labeled MOCK
 ├── YahooProvider       UNOFFICIAL — chart API w/ UA header, timeout, 60 s cache, 429 ⇒ DEGRADED + "DATA UNAVAILABLE"
 ├── KiteProvider        LIVE (adapter coded; inert without keys; personal-free tier documented)
 ├── AngelProvider       LIVE (adapter coded; inert without keys)
 └── UpstoxProvider      LIVE (adapter coded; inert without keys)
```

- Every value displayed carries a source badge (`MOCK` / `UNOFFICIAL` / `LIVE`) and a data timestamp; staleness is computed per timeframe (e.g., daily bar > 24 h ⇒ stale) and stale inputs **block recommendation generation**.
- Freshness + failover state is persisted (`DataProviderStatus`) and shown on the Data Provider Status page.
- Yahoo data is **excluded from order-price validation** (paper fills use the labeled simulation engine, not unofficial quotes).
- Exchange calendar + holidays are part of the seed (trading-day checks in the engine).

## 5. Paper trading & execution seams

Seams (Lean-inspired): `quote source → order validator → fill model (slippage + charges) → position keeper → risk gate`. The optional live path would reuse the same seams with a real brokerage adapter — it is **disabled in code** (`LIVE_TRADING_ENABLED=false`).

- Flow: `Recommendation` → operator **Approve/Reject** → `PaperOrder(PENDING_APPROVAL→APPROVED→FILLED)` via `paper.py simulate_fill` (slippage bps model + statutory charge estimate: brokerage, STT, exchange txn, SEBI, stamp, GST — labeled *indicative estimates*) → `PaperPosition` → exit (target/stop evaluated on bar updates, or manual) → `PaperTrade` journal row + post-trade forensics-lite report (expected vs actual, slippage/cost impact, thesis validity, agent contributions).
- Duplicate-order protection: idempotency key per recommendation approval; repeated approvals are refused.
- All paper artifacts are labeled `SIMULATED`; portfolio valuation uses labeled prices (never unofficial Yahoo).

## 6. Agent Performance Leaderboard (Feature 1)

- Every analyst emits a direction prediction (UP/DOWN/FLAT + confidence + horizon) persisted as `AgentPrediction`.
- A resolution job (invoked on leaderboard read) settles matured predictions against actual returns from bars: HIT/MISS, signed error.
- Per-agent metrics: sample size, hit rate, Brier score, calibration buckets, P&L attribution share from paper trades whose recommendation the agent supported.
- **Rank score** = shrunk hit rate (Bayesian beta shrinkage toward prior — prevents "frequent but noisy" agents from dominating) × confidence-calibration penalty × P&L factor. Sample < 5 ⇒ score capped and marked LOW SAMPLE.
- **Transparent weighting:** master vote weight = `clamp(0.5 + 0.5 × score, 0.5, 1.5)`; the formula and current weights are displayed on the leaderboard; changes are audit-logged.

## 7. Data model (Prisma / SQLite)

`Instrument, PriceBar, NewsItem, EconomicEvent, CommitteeSession, CommitteeMessage, Recommendation, AgentProfile, AgentPrediction, PaperOrder, PaperPosition, PaperTrade, PortfolioSnapshot, RiskConfig, RiskEvent, AuditLog, DataProviderStatus, ScanRun, ModelRun, StrategyRecord, Setting` — see `prisma/schema.prisma` for fields and indexes. Migrations: `prisma migrate` (dev uses `db push` for speed; production path documented).

## 8. Security model (v1, single-operator, localhost)

- No authentication in v1 by design (single-operator desktop deployment); the server binds localhost behind the app shell. A deployment that exposes any port publicly **must** add auth first — documented in API_DOCUMENTATION.md.
- Secrets: environment variables only; never stored in DB, code, or logs; provider status shows config presence, never values.
- Injection safety: engine transport is JSON-over-stdio (no shell interpolation); Prisma parameterizes all queries; LLM outputs are never executed or passed to the shell.
- Audit log is append-only from the application's perspective; entries are never updated or deleted.

## 9. Repository layout

```
├── engine/                  Python deterministic engine
│   ├── alpha/               indicators, scanner, risk, paper, quant, regime, fno, mockgen, yahoo, events, forensic
│   ├── cli.py               JSON-in/JSON-out command surface (sandbox transport)
│   ├── api.py               FastAPI wrapper (Docker/local transport)
│   └── tests/               pytest suite (unit + scenario simulations)
├── prisma/schema.prisma     data model (SQLite v1)
├── scripts/                 seed.ts, api-test.mjs, windows installers (in scripts/windows/)
├── src/lib/                 engine client, orchestrator, llm, providers, audit, risk glue
├── src/app/api/             route handlers (see API_DOCUMENTATION.md)
├── src/components/alpha/    dashboard section components (24 views on one SPA route)
├── docker-compose.yml       app + engine (http mode) for local deployment
├── docs/                    sample paper-trading config
└── *.md                     README, GITHUB_RESEARCH, ARCHITECTURE, FEATURES, API_DOCUMENTATION,
                             RISK_MANAGEMENT, COMPLIANCE_CHECKLIST, TESTING_REPORT
```

## 10. Known v1 limitations (honesty ledger)

- SQLite (not Postgres/Redis) — chosen deliberately for zero-config local runs; the repository layout isolates storage behind Prisma so a Postgres migration is a config change plus a migration.
- Fundamentals/news/events are mock-labeled seeds; Yahoo adds unofficial quotes only (rate limits apply; may report DATA UNAVAILABLE).
- F&O is research-lite (chain metrics + payoff calculator on labeled data); no multi-leg strategy margin modeling.
- Strategy Tournament, Market Regime ML-classifier, full multi-timeframe engine, and full post-trade forensics are scaffolds/lite versions — see FEATURES.md status table for the exact boundary.
- No WebSocket tick stream in v1; the market monitor polls labeled simulated quotes at a fixed interval.
- LLM output non-determinism: mitigated by structured outputs + grounding audit + fallback mode, but identical runs may differ in narrative (never in risk-engine numbers).

---

## 2026-12-06 Remediation — Architectural Changes

1. **Backtesting** is now event-sequenced with an explicit per-bar priority (gap barriers → pending NEXT_OPEN → intrabar stop → pending range orders → intrabar target → rule-exit queue → entry) and an `execution` metadata block on every result (fidelity, policy, slippage/commission model, data lineage). Multi-symbol simulation lives in `engine/alpha/backtest_portfolio.py` (shared-capital, account of record per run).
2. **Data rights** are enforced server-side in `src/lib/market-data/config.ts` (`SOURCE_PURPOSES`, `enforceBarPurposes`, `PERMISSION_CATEGORY_META`) — the consume API withholds rows whose source does not permit the requested purpose.
3. **Instrument master**: `Instrument` carries ISIN/exchange token/tick size/product type/expiry/strike/option type/trading status; `InstrumentAlias` models historical identity windows; `src/lib/instruments.ts` resolves identifiers point-in-time and validates quantity/price against lot and tick.
4. **Order ledger**: paper fills are transactional (`db.$transaction` in `fillOrderNow`), positions are keyed by `(accountKey, instrumentId)`, order transitions are validated by a state machine, and `OutboxEvent` decouples post-commit notifications. `reconcilePaperLedger()` is the integrity check.
5. **Risk**: `evaluate_trade` rejects non-finite inputs before any sizing; liquidity data is mandatory in live-eligible contexts; `portfolio_risk`/`volatility_target_weight` provide VaR/ES/exposure analytics (assumptions stated in output).
6. **Deployment**: production image runs `bun run db:migrate && bun run start` (guarded, backup-first, non-destructive) as a non-root user; the FastAPI sidecar is an opt-in compose profile (`engine-http`), matching `ENGINE_MODE` honestly.
7. **Deferred (documented)**: PostgreSQL for multi-worker writes, Parquet/DuckDB research snapshots, OpenTelemetry/Prometheus metrics, MLflow experiment tracking (file-backed lifecycle registry covers current needs).
