# CURRENT_ARCHITECTURE.md — Project Alpha (pre-transformation audit)

Audit date: 2026-11-11 · Auditor: principal architect pass, PHASE 0 of the Project Alpha OS transformation.
Baseline at audit time: **engine tests 58/58 pass · API tests 54/54 pass · TypeScript clean for `src/` · server boots and serves real data.**

---

## 1. System shape

```
┌────────────────────────────────────────────────────────────────────────────┐
│ Next.js 16 (App Router, React 19, TS, Tailwind 4, shadcn/ui)               │
│  • src/app/page.tsx → Office (2.5D isometric) + Alpha data room            │
│  • 40 REST API routes under src/app/api/**                                 │
│  • In-process services started by src/instrumentation.ts on boot:          │
│      – Autonomous office scheduler (src/lib/office/scheduler.ts)           │
│      – In-process SSE event bus (src/lib/office/bus.ts)                    │
│  • Prisma 6 + SQLite (db/custom.db), single-writer rule                    │
├────────────────────────────────────────────────────────────────────────────┤
│ Python deterministic engine (engine/, numpy/pandas/sklearn/xgboost)        │
│  • Transport A (default): ENGINE_MODE=cli → execFile(engine/cli.py)        │
│      JSON on stdin/stdout, 30–180 s timeouts, no shell interpolation       │
│  • Transport B: ENGINE_MODE=http → FastAPI (engine/api.py) on :8810        │
│  • Stateless compute: risk, indicators, regime, quant, scanner, kronos,    │
│    fno, events, paper fill/charges, mockgen, yahoo, forensic               │
└────────────────────────────────────────────────────────────────────────────┘
Deployment: Docker Compose (app + engine) · Caddyfile reverse proxy ·
targets single-node ARM64 (OCI Always Free envelope documented)
```

**Deliberate architectural property (keep):** every number in a recommendation
originates from the Python engine or the database. The LLM writes narrative
only, is JSON-constrained, grounded-audited (numbers not present in evidence
are flagged as hallucination risk by the Red Team), and every LLM call has a
deterministic fallback so the committee never stops because an LLM did.

## 2. Backend components

| Component | File(s) | Role | State |
|---|---|---|---|
| Committee orchestrator | `src/lib/orchestrator.ts` (641 L) | INIT → 6 deterministic analysts → weighted vote → LLM bull/bear debate (fallback templates) → deterministic trade draft → **Python risk gate (binding)** → red team (deterministic findings + LLM) → master decision → persist Recommendation + AgentPredictions | Working, exercised (19 sessions in DB) |
| Autonomous scheduler | `src/lib/office/scheduler.ts` (487 L) | Market-phase state machine (PRE_MARKET/OPEN/POST_MARKET/CLOSED/WEEKEND, IST): morning briefing, 5-min monitor loop, significant-move auto meetings (max 3/day, 20-min cooldown), EOD review, off-hours watch, kill-switch halt, boot catch-up | Working; state in `SchedulerState` table; **in-process only** |
| Office state computation | `src/lib/office/state.ts` (278 L) | Derives every employee's visual state from real backend activity (running tasks, live sessions, recent messages). No simulated states | Working |
| Event bus | `src/lib/office/bus.ts` (57 L) | In-process SSE broadcast; typing registry tied to in-flight LLM calls only (90 s self-expiry) | Working; in-process only |
| CEO chat | `src/lib/office/ceo.ts` (114 L) | Owner ↔ CEO Q&A grounded in real company records; citations stamped deterministically; rate-limited 12/5 min | Working |
| LLM layer | `src/lib/llm.ts` (116 L) | Providers `zai` (z-ai-web-dev-sdk) and `ollama`; circuit breaker (3 fails → 10 min open); per-session budget; strict JSON; grounded-audited by callers | Working |
| Risk bridge | `src/lib/risklib.ts` (202 L) | TS wrapper: config ↔ engine, `evaluateProposal`, account state from paper tables | Working |
| Paper trading | `src/lib/paper.ts` (344 L) | Risk-gated fills via engine (`paper.simulate_fill`: spread + slippage + charges), idempotency keys on orders, kill switch, snapshots | Working |
| Prices | `src/lib/prices.ts` (127 L) | Bar loading, weekly/hourly resampling, labeled last price | Working |
| Telegram (outbound) | `src/lib/telegram.ts` (150 L) | Token in `TelegramConfig` (masked in API), quiet hours, min-gap, delivery log; **outbound only — no bot inbox** | Working |
| Leaderboard | `src/lib/leaderboard.ts` (148 L) | AgentPrediction resolution (HIT/MISS/FLAT_OK) with look-ahead guard, weights | Working |
| Audit | `src/lib/audit.ts` (40 L) | Append-only `AuditLog` writes | Working |
| Engine transport | `src/lib/engine.ts` (69 L) | cli/http modes, `EngineError` codes, timeouts | Working |

## 3. Python engine (engine/alpha/, ~2,300 L + cli 228 L + api 93 L)

| Module | Responsibility | Tests |
|---|---|---|
| `risk.py` (252 L) | **Deterministic risk firewall**: fixed-fractional sizing, per-trade/daily/weekly limits, exposure & sector caps, order-rate, consecutive-loss halt, event window, leverage rejection (no code path enables it), kill switch, halt evaluation, capital-survival report | test_risk.py |
| `indicators.py` (285 L) | RSI, MACD, EMAs, Supertrend, ADX, Bollinger, VWAP, ATR, swing levels, candle patterns, multi-timeframe confluence | test_indicators.py |
| `regime.py` (107 L) | Market regime classification (BULL/BEAR_TRENDING, RANGE, HIGH_VOL, CRISIS) from index + VIX | test_engine_modules.py |
| `quant.py` (209 L) | Feature pipeline, walk-forward ensemble (logreg/RF/GBM + majority baseline), NO_EDGE detection, probability calibration | test_engine_modules.py |
| `kronos.py` (241 L) | OHLCV forecasting: KRONOS_MINI (statistical surrogate, honestly labelled) or STATISTICAL backend, quantile bands, **random-walk baseline validation**, honest backend label | test_kronos.py |
| `scanner.py` (136 L) | Universe scan → ranked candidates with notes | test_engine_modules.py |
| `fno.py` (170 L) | Option-chain metrics (PCR, max OI strikes, IV proxy), liquidity gate, defined-risk strategies, payoff | test_engine_modules.py |
| `events.py` (47 L) | Event proximity (hours to high-impact event, sector filter) | test_engine_modules.py |
| `paper.py` (162 L) | Fill simulation (spread/slippage/charges incl. Indian brokerage structure), valuation | test_paper.py |
| `mockgen.py` (365 L) | Deterministic seeded MOCK market data generator (regime-aware, labelled) | test_engine_modules.py |
| `yahoo.py` (79 L) | Unofficial Yahoo adapter, labelled UNOFFICIAL, retry/backoff, graceful errors | test_engine_modules.py |
| `forensic.py` (60 L) | Post-trade forensics: expected-vs-actual, cost drag, thesis check | test_engine_modules.py |

## 4. Frontend

- **Office experience** (`src/components/office/`, ~2,540 L): 2.5D isometric scene (669 L `scene.tsx`: deep-navy/charcoal/warm-wood/emerald palette, SVG+CSS rendering, framer-motion), 12-employee roster with desks/departments/conference seats/coffee spots, conversation rail, noticeboard view, CEO chat, employee panel, activity feed, telegram view, department data views. States derived from `/api/office/state` + SSE `/api/office/stream`.
- **Data room** (`src/components/alpha/`, ~1,900 L): Terminal-Luxe-themed analytics (overview, market monitor, scanner, committee archive, recommendations, F&O, regime, models, backtest lab, tournament, paper, risk, leaderboard, system).
- SSE stream with reconnect; typing indicators only while LLM generation actually runs.

## 5. Data layer (Prisma + SQLite, 28 tables, live data)

Market: Instrument (43), PriceBar (27,800), NewsItem (60), EconomicEvent (15).
Committee: CommitteeSession (19), CommitteeMessage, Recommendation (17).
Office: OfficeTask (39), NoticeboardPost (16), SchedulerState, OfficeChat.
Agents: AgentProfile, AgentPrediction (25).
Paper: PaperOrder (10), PaperPosition, PaperTrade, PortfolioSnapshot.
Risk: RiskConfig, RiskEvent. System: AuditLog, DataProviderStatus, ScanRun,
ModelRun, StrategyRecord, Setting, KronosForecastRow (4), TelegramConfig, TelegramDelivery.

Single-writer rule (Next.js/Prisma writes; Python engine is stateless) — sound for SQLite; keep.

## 6. Market data posture (compliance-critical, keep)

Every response carries LIVE / DELAYED / MOCK / STALE / UNAVAILABLE labeling:
MOCK=SIMULATED, YAHOO=UNOFFICIAL (browser-UA public endpoint, never for orders),
KITE/ANGEL/UPSTOX registered but DISABLED (no credentials; adapters not implemented).
Red Team vetoes recommendations on data older than 72 h; 36–72 h → CHALLENGE.
No login/subscription bypass anywhere. Fundamentals are seeded MOCK and labelled.

## 7. Deployment

- `docker-compose.yml`: engine (FastAPI :8810) + app (:3000, ENGINE_MODE=cli), restart policies, env template incl. broker keys (empty), `LIVE_TRADING_ENABLED=false`.
- `Dockerfile` (app, standalone Next output), `engine/Dockerfile` (python:3.12-slim).
- `Caddyfile` reverse proxy. `tests/*-build.sh` runtime build checks.
- Windows dev path documented (`WINDOWS_SETUP.md`, scripts/windows/*).

## 8. What genuinely works (verified this audit)

1. Committee pipeline end-to-end incl. binding risk gate and red-team veto paths.
2. Autonomous daily cycle: briefing → monitor → auto-meeting → EOD (19 sessions, 39 tasks, 16 noticeboard posts, 17 recommendations, 25 resolved predictions recorded).
3. Kill switch blocks committee + orders (tested 423), lifting requires confirm (428).
4. Paper order idempotency, risk-gated fills with Indian charges model.
5. Kronos forecasts with random-walk baseline validation and honest backend labels.
6. CEO chat grounded in records; empty-question and rate-limit handling.
7. Telegram outbound with quiet hours and masked token.
8. SSE office stream, typing = in-flight LLM calls only.

## 9. Structural limitations (transformed in later stages — see FEATURE_GAP_ANALYSIS.md)

1. **No authentication** — every API route (incl. kill switch, settings, telegram connect) is unauthenticated. `next-auth` is a dependency but unused.
2. **No durable workflow engine** — `runCommittee` is one long in-process function; a restart mid-session strands the session in RUNNING forever. No retries, no task attempts, no workflow event log, no decision lifecycle table.
3. **Evidence is embedded, not ledgered** — evidence lives inside message/recommendation JSON blobs; no provenance chain (source URL, retrieval ts, freshness, calculation method, model/prompt version) as first-class rows.
4. **12 employees, not 15** — no Data Quality Officer, Performance Analyst, Operations Manager, Executive Assistant; fundamentals analyst exists but has only mock data to work with.
5. **Outcome tracking is direction-only** — AgentPrediction resolves UP/DOWN; no immutable decision snapshots, no counterfactual review, no confidence-calibration measurement.
6. **Champion–challenger is a scaffold** — StrategyRecord table + tournament view, no walk-forward gate, no promotion approval flow.
7. **Observability is minimal** — health endpoint + provider status + audit log; no queue depth, task-duration, token-consumption, disk/CPU metrics; no dead-letter handling.
8. **SQLite in-process deployment** — fine for single-node v1 (documented decision), but no Postgres/Redis option exercised; scheduler and bus die with the process (state survives, in-flight work does not).
9. **Telegram is outbound-only** — no inbox, no owner verification, no interactive queries.
