# FEATURES.md — Implementation Status Report

**Project Alpha v1.0 · compiled 2026-11-11 · delivery scope: "core depth" (per operator decision)**

Legend: **VERIFIED** = implemented AND exercised by passing automated tests (pytest / API integration / browser E2E) · **IMPLEMENTED** = working in code, spot-verified manually · **PARTIAL** = lite version ships, remainder documented as roadmap · **SCAFFOLD** = real DB records + designed contract, engine not built · **NOT STARTED**.

---

## A. Core modules (spec §1–§16)

| # | Module | Status | Evidence |
|---|---|---|---|
| 1 | Market-data abstraction (providers) | **PARTIAL → VERIFIED** | MockProvider (VERIFIED: monitor tests, labels), YahooProvider (VERIFIED live from sandbox: RELIANCE.NS quote test + 429→DATA UNAVAILABLE degrade path), Kite/Angel/Upstox adapters (IMPLEMENTED, inert without keys — by design) |
| 2 | Real-time WebSocket ingestion | **PARTIAL** | v1 uses labeled per-minute simulated ticks (documented); broker WS adapters coded but disabled without keys; roadmap: socket.io tick bus |
| 3 | Stock discovery engine (scanner) | **VERIFIED** | `engine/alpha/scanner.py` + 2 pytest tests + API test "scan returns ranked results with components" + UI run-through |
| 4 | Technical analysis (RSI/MACD/EMA/SMA/VWAP/Supertrend/Bollinger/ADX/S-R/patterns) | **VERIFIED** | 10 pytest tests (`test_indicators.py`) incl. Wilder RSI bounds, Supertrend flips, put-call parity in F&O |
| 5 | Fundamental analysis | **IMPLEMENTED** | Seeded fundamentals (mock-labeled), sector-median P/E comparison, ROE/D/E/growth scoring — exercised inside committee sessions |
| 6 | News & sentiment analysis | **IMPLEMENTED** | Weighted sentiment with reliability + staleness checks; verdict caps on stale/low-reliability sources |
| 7 | Quantitative research (§8-lite) | **VERIFIED** | LogReg + RandomForest + GradientBoosting, chronological walk-forward (no look-ahead), Brier/calibration/baselines; honest NO_EDGE verdicts; `test_quant_walk_forward_runs_and_reports_honestly`, `test_quant_predict_latest` |
| 8 | F&O research (§7-lite) | **PARTIAL → VERIFIED** | BS greeks (put-call parity test), chain metrics PCR/OI/IV, liquidity validator, exact payoff/breakeven/max-loss with UNDEFINED-RISK warnings (API tests green). NOT built: broker margin modeling, live chains, multi-leg margin |
| 9 | Multi-agent committee (§3, 11 agents) | **VERIFIED** | Full graph runs end-to-end (browser + API): 6 analysts → LLM bull/bear debate (4 GLM calls, mode=LLM observed) → risk gate → Red Team → Master; session FAIL path handled |
| 10 | Discussion room + traceable evidence | **VERIFIED** | CommitteeMessage transcript persisted per phase; evidence expanders in UI; API test asserts ≥10 messages incl. RED_TEAM + RISK_MANAGER |
| 11 | Deterministic risk engine (§9) | **VERIFIED** | 17 pytest tests: all limits, kill switch, halts, cap-adjusted sizing (never up), no-martingale assertion, geometry/R:R gates, capital-survival stress |
| 12 | Recommendation output (§10 JSON) | **VERIFIED** | Full §10 payload persisted (payloadJson) + status lifecycle (PROPOSED→APPROVED_PAPER/REJECTED_BY_USER/RISK_BLOCKED/EXPIRED); zod-shape enforced in API responses |
| 13 | Paper trading (§11) | **VERIFIED** | Simulated fills (seeded, deterministic), charge model (STT/GST/stamp/txn/SEBI/brokerage — pytest), slippage, positions, journal, snapshots, equity curve; API tests incl. close+journal |
| 14 | Human approval & broker gate (§12) | **VERIFIED (paper)** | Approve/reject endpoints require `{confirm:true}` (428 test), duplicate-order protection (idem key), audit logging; live path disabled in code (`leverageEnabled` PUT → 403 test; `LIVE_TRADING_ENABLED=false` design) |
| 15 | Memory & learning (§13) | **IMPLEMENTED** | Predictions/sessions/recommendations/journal persisted; reflection lessons via forensics suggestions; strategy changes gated (tournament scaffold) |
| 16 | Dashboard UX (§14) | **VERIFIED** | 20 navigable sections, dark/light ready via CSS vars, responsive (mobile verified), candlestick charts w/ TradingView attribution, live-ish monitor, badges everywhere; browser walk-through with zero console errors |

## B. Advanced features (§19) — status per acceptance criteria

| Feature | Status | What ships | Evidence / honest gap |
|---|---|---|---|
| 1. Agent Performance Leaderboard | **VERIFIED** | Prediction settle job (HIT/MISS vs labeled outcome), Bayesian-shrunk hit rate, calibration error + buckets, Brier, P&L attribution, transparent score→weight formula, LOW-SAMPLE cap, audited weight updates | API tests: 12 profiles + formula text; resolution path unit-exercised via leaderboard read |
| 2. Market Regime Detection | **PARTIAL (lite, VERIFIED for what ships)** | Transparent statistical classifier (EMA50/200, 60d ret, VIX level+percentile) → 6 regimes + strategy-family fit; regime card on overview + dedicated page | `test_regime_classification` pytest; NOT built: ML/HMM classifier, regime-gated strategy disabling |
| 3. AI Red Team & Adversarial Review | **VERIFIED (in-committee)** | Grounding audit (ungrounded-number detection), staleness veto (>72h), consensus-without-evidence detector, NO_EDGE confidence caps, event-window objection, VETO authority over the draft | Observed VETO verdict in live session; API test asserts RED_TEAM message present |
| 4. Multi-Timeframe Confluence | **PARTIAL (lite, VERIFIED for what ships)** | Weekly/daily (+hourly when intraday bars exist) trend alignment score + conflict list inside committee evidence + UI note | `test_confluence_scores` pytest; NOT built: 1m/4h streams, entry-zone mapping across TFs |
| 5. Capital Survival Engine | **VERIFIED (lite)** | Daily/weekly budgets remaining, all-stops-hit stress, volatility-doubling stress, utilization, 10% emergency-reserve target, auto-kill-switch triggers | `test_capital_survival_report` pytest + risk page renders live report |
| 6. Event & Economic Calendar | **PARTIAL (lite, VERIFIED for what ships)** | Seeded calendar (RBI/CPI/GDP/expiries/earnings), proximity engine with sector matching, gap-risk flags, ≤4h new-entry block wired into risk engine | `test_event_proximity_flags_gap_risk` pytest; event block tested in dry-run |
| 7. Strategy Tournament | **SCAFFOLD** | StrategyRecord table + seeded candidates (real rows, PENDING) + UI page + designed walk-forward/cost-adjusted contract | Engine harness NOT built (roadmap in Backtesting Lab) |
| 8. Post-Trade Forensics | **PARTIAL (lite, VERIFIED for what ships)** | On close of recommendation-originated trades: expected-vs-actual, cost drag, thesis check, agent contributions, improvement suggestions (engine `forensic.report`) | `test_forensic_report_structure` pytest + crash/gap scenario test; journal shows forensics column |

## C. Deliverables (§18)

| Deliverable | Status |
|---|---|
| Complete working source code | ✅ VERIFIED (runs; golden path browser-tested) |
| Clean project structure | ✅ (see ARCHITECTURE.md §9) |
| README.md / GITHUB_RESEARCH.md / ARCHITECTURE.md / FEATURES.md / API_DOCUMENTATION.md / RISK_MANAGEMENT.md / COMPLIANCE_CHECKLIST.md / TESTING_REPORT.md | ✅ all present |
| `.env.example` | ✅ |
| Docker Compose configuration | ✅ (app + engine-http) |
| Database migrations | ✅ Prisma schema + `db push` flow (production migrate path documented) |
| Unit & integration tests | ✅ 52 pytest + 36-check API suite — all green |
| Windows installation script | ✅ `scripts/windows/install_windows.bat` |
| Startup script | ✅ `scripts/windows/start_windows.bat` |
| Sample paper-trading configuration | ✅ `docs/sample-paper-config.json` |
| MOCK data with visible label | ✅ enforced everywhere |
| No real API keys in repo | ✅ (env-only; `.env.example` placeholders) |

## D. What is deliberately NOT in v1 (honesty ledger)

1. Live trading / broker order placement — disabled in code (compliance gate, §12 checklist).
2. Postgres + Redis — SQLite chosen for zero-config Windows runs; storage isolated behind Prisma.
3. WebSocket tick bus — labeled simulated ticks instead; broker WS adapters dormant until keys.
4. Backtesting laboratory & tournament scoring — scaffolds with real candidate records.
5. ML-based regime classifier, 1m/4h timeframes, F&O margin model, multi-user auth — roadmap.
6. Profitability claims — **none**. No statistically meaningful forward-tested edge exists yet; the UI states this wherever performance is shown.

## Senior Trader Decision Engine (2026-12-07)

A connected decision system (not an indicator collection) now stands between every strategy/agent and the order gate:

- **Central decision flow** (`engine/alpha/trade_decision/`): market context → regime → setup detection (11 methods, evidence-backed) → entry plan → stop-loss engine (11 methods, no-widening, geometry/tick/stale rules R1–R8) → target engine (T1/T2/T3 + partials) → position sizer (risk-fraction, costs, lot/margin/participation/concentration caps, rounds down) → R:R + expectancy (real history only) → liquidity analyzer (fail-closed) → portfolio exposure check → execution plan → 20-question checklist.
- **NO_TRADE is first-class**: 17 structured reason codes, persisted as TradePlans, surfaced in the UI. A senior trader does not trade every opportunity.
- **Trade management**: break-even arming, profit-protection lock, ATR/swing/step/percentage trailing, partial booking, time stops; exit engine's mandatory signals (stop, target, regime, integrity, risk-limit, kill switch, EOD, expiry) outrank any actor including AI.
- **Trade lifecycle audit**: every plan/event/change is a DB row with actor, old/new value, reason — `TradePlan`, `TradeEvent`, `TradeReview`.
- **Post-trade review**: auto-generated on every full close — R-multiple, MAE/MFE, entry/exit quality, flags (stop moved incorrectly, late entry, unplanned averaging, excessive slippage, discretionary exit).
- **F&O analytics**: leg-level validation, portfolio Greeks, payoff, labeled-approximate margin, IV rank/percentile/skew (withheld below sample floor, never fabricated), expiry risk, defined/undefined-risk verdicts for iron condor, butterfly, calendars, spreads, covered/protective structures.
- **UI**: Senior Trader Desk (Decision / Checklist / Sizing / Trade Mgmt / Review / Exposure / Alerts / F&O) — all numbers engine-computed, no static demo values.
- **Agent safety**: committee approvals route through the decision engine; agents and users meet the identical stop gate; attempted violations are persisted and audited; the deterministic risk gateway remains the final authority.

Configurable per strategy: risk fraction, ATR multiples, min R:R, spread/ADV/freshness limits, partial plans, stop methods and fallbacks. No universal hardcoded thresholds.
