# API_DOCUMENTATION.md — Project Alpha v1

Base URL: `http://localhost:3000/api` (dev). All responses: `{"ok": true, "data": …}` or `{"ok": false, "error": CODE, "detail": "…"}`. Error codes are stable identifiers (e.g. `INSUFFICIENT_DATA`, `KILL_SWITCH_ENGAGED`, `RISK_BLOCKED`, `CONFIRMATION_REQUIRED`, `DATA_SOURCE_UNAVAILABLE`).

**Security model (v1):** single-operator, localhost deployment. A public deployment MUST add authentication first. Secrets are never returned by any endpoint (provider status shows presence, not values).

---

## System

### GET /health
Overall status. → `{status, engine:{version,python,libs}|{error}, llm:{provider,breakerOpen,consecutiveFailures}, risk:{tradingEnabled,killSwitch,killSwitchReason,capital}, providers:[{provider,mode,status}], sessions}`

### POST /health `{action:"engine_ping"}`
Transport-level engine probe (used by QA). → `{ok, engine_version, python, libs}`

## Market data

### GET /market/monitor
Watchlist + indices with SIMULATED per-minute ticks around the last labeled close. → `{rows:[{symbol,name,price,basePrice,prevClose,changePct,dayHigh,dayLow,source,label:"MOCK",simulatedTicks:true,barTs}], vix, marketStatus, note}`

### POST /market/monitor `{symbol}`
Fetch an **UNOFFICIAL** Yahoo quote (informational). Yahoo 429/blocked → `DATA_SOURCE_UNAVAILABLE` (503) and provider status degrades — the UI shows DATA UNAVAILABLE, never invented prices.

### GET /instruments?q=RELIANCE
Instrument search. → `{instruments:[…], count}`

### GET /instruments/{symbol}?tf=1d|1w|5m
Instrument detail + bars + indicator snapshot + news. → `{instrument, bars, indicators, news, label:"MOCK"}`

## Scanner

### POST /scan `{topN?, breakoutLookback?, breakoutMinVolRatio?, weights?}`
Runs the discovery engine over all seeded equities. → `{runId, results:[{symbol,close,composite,components,flags,metrics,…}], all_count, skipped, weights, note}` (note: score is attention priority, NOT a profit probability)
### GET /scan → latest stored run.

## Committee

### POST /committee `{symbol}`
Runs the full committee graph (typical 8–25 s). Blocked while kill switch engaged (423). → `{sessionId, recommendationId, decision}`
### GET /committee → last 30 sessions (id, symbol, status, mode, decision, llmCalls, durationMs).
### GET /committee/{id}
→ `{session, messages:[{seq,role,name,phase,round,content,verdict,confidence,evidence}], recommendation:{payload: §10-JSON, status}}`

## Recommendations & approval

### GET /recommendations?status= → list with §10 payload summary + compliance disclaimer.
### POST /recommendations/{id}/approve `{confirm:true}`
Fresh deterministic risk gate → simulated fill. Errors: 428 (missing confirm), 409 `DUPLICATE_ORDER` (idem key), 422 `RISK_BLOCKED` (per-check details), 423 kill switch, 400 `NOT_ACTIONABLE`. Success → `{order, fill:{fill_price,slippage_rs,charges}, risk:{position_size,max_loss_estimate,checks}}`.
### POST /recommendations/{id}/reject `{note?}` → status REJECTED_BY_USER + audit.

## Paper trading

### GET /paper/portfolio → `{account:{capital,cash,marketValue,equity,realizedToDate,unrealizedPnl,todayPnl,weekPnl,consecutiveLossDays,priceUnavailable}, positions, equityCurve, label:"SIMULATED…"}`
### POST /paper/portfolio → evaluates SL/TP exit triggers on labeled prices, then snapshots. → `{triggersEvaluated}`
### GET /paper/orders → last 50 orders with charges breakdown (`SIMULATED` notice).
### POST /paper/orders `{symbol, side:BUY|SELL, qty}` — manual risk-gated order (422 when blocked; no bypass path exists).
### GET /paper/positions · POST /paper/positions `{symbol, reason:MANUAL|TARGET|STOP|TIME}` — simulated exit + PaperTrade journal row (+ forensics for recommendation-originated trades).
### GET /paper/journal → closed trades + stats `{winRate, profitFactor, netPnl, totalCharges}` + simulation notice.

## Risk

### GET /risk → `{config, account, capitalSurvival, riskEvents[]}`
### PUT /risk/config `{capital?, maxRiskPerTradePct?, dailyLossLimitPct?, weeklyDdLimitPct?, maxSingleStockPct?, maxSectorPct?, maxOpenPositions?, maxDailyOrders?, consecutiveLossDaysHalt?, minRiskReward?, eventBlockHoursBefore?, tradingEnabled?}` — validated ranges; `leverageEnabled:true` → 403 `LEVERAGE_PROHIBITED` (audited).
### POST /risk/kill `{engage:true, reason}` / `{engage:false, confirm:true}` — engage/lift; engage cancels pending approvals; all audited.
### POST /risk/evaluate `{symbol, side, entry, stop, target1?, event_within_hours?}` — **dry run**, never places anything. → engine verdict with per-check details + auto-halt list.

## Intelligence

### GET /leaderboard → settles matured predictions then `{agents:[{role,predictions,hits,hitRate,shrunkHitRate,avgConfidence,calibrationError,brier,pnlAttributed,calibrationBuckets,lowSample,score,weight,weightApplied}], formula, resolvedNow}`
### GET /models → ModelRun artifacts with full walk-forward metrics. POST /models `{symbol, horizon?}` — runs walk-forward validation, stores immutable artifact.
### GET /regime → regime classification + strategy-fit + auditable reasons.
### GET /fno?symbol=NIFTY50 → labeled synthetic chain + metrics + liquidity validation. POST /fno `{legs:[…]}` → payoff curve, breakevens, max profit/loss, UNDEFINED-RISK warnings.
### GET /events → upcoming economic events with gap-risk notes.
### GET /strategies → tournament scaffold records (real DB rows).

## System admin

### GET /providers → provider statuses + engine transport health + freshness rules. POST /providers `{action:"test_yahoo", symbol?}` — labeled probe, status updated either way.
### GET /audit?limit&actor → append-only audit entries.
### GET /settings · PUT /settings `{llm_provider: zai|ollama|none, yahoo_enabled, watchlist, llm_max_calls_per_session}` — live trading is never a setting (disabled in code).

---

## 2026-12-06 API Changes

- `GET /api/market-data/consume?kind=bars&purpose=…` — **real purpose enforcement**: rows are filtered by each row's source permission; response includes `permissionEnforcement` (rows permitted/withheld, blocked sources, fail-closed flag, blocked reason), `sourcePermissions`, `purposesVocabulary`, `permissionBasis`. Purposes now include `DISPLAY`, `RESEARCH`, `MODEL_TRAINING`, `NON_DISPLAY_EXECUTION`, `HISTORICAL_REPLAY`, `EXPORT` alongside the original departmental purposes. Unknown sources permit nothing.
- `POST /api/backtest` — mixed-provider history is rejected with `MIXED_SOURCE_UNSUPPORTED` (422) unless `source` selects one provider; the engine result carries an `execution` block with data source/license lineage.
- `GET /api/paper/reconcile` — **new**: ledger reconciliation report (position↔fill consistency, filled-qty coherence, trade validity, uncertain orders). Report-only; repairs require an owner decision.
- Paper fills remain SIMULATED and labelled; the fill pipeline is transactional and idempotent (duplicate callbacks cannot double-apply a fill).
- Engine CLI additions: `backtest.portfolio` (multi-symbol), `risk.portfolio` (VaR/ES/exposure).

---

## Senior Trader Decision Engine (2026-12-07)

All endpoints are owner-guarded and engine-backed — every figure comes from the deterministic Python decision engine; NO_TRADE is a first-class outcome (HTTP 200 with structured `reason_code`, never an error).

### Decision flow

- `POST /api/decision/evaluate` `{symbol, strategy?, policy?, decidedBy?, persist?}` → full decision document: verdict (`TRADE_CANDIDATE` | `NO_TRADE`), trade plan (method, entry zone, preferred entry, trigger, confirmations, invalidations, max entry deviation, order type, holding period, confidence, evidence), stop plan (method, price, risk/unit), target plan (T1-T3), sizing (qty, risk amount, caps applied), R:R + expectancy, liquidity verdict, portfolio-exposure check, execution plan, management policy, 20-question checklist, stage-by-stage evidence. Reason codes: `DATA_STALE`, `DATA_MISSING`, `ENTITLEMENT_MISSING`, `NO_VALID_SETUP`, `STOP_NOT_CALCULABLE`, `RR_UNACCEPTABLE`, `LIQUIDITY_INSUFFICIENT`, `SPREAD_EXCEEDS_LIMIT`, `PORTFOLIO_EXPOSURE`, `EXECUTION_DISCONNECTED`, `CHECKLIST_CRITICAL_FAIL`, `INVALID_QTY_OR_MARGIN`, …
- `POST /api/decision/checklist` — either `{inputs, policy}` for an explicit proposal or `{symbol, policy}` to run the stored decision's checklist; returns 20 items (`no, question, state: PASS|FAIL|WARNING|NOT_APPLICABLE, critical, evidence`), summary, critical failures, warnings.
- `POST /api/decision/sizing` — deterministic calculator; defaults (equity, risk fraction) come from the live RiskConfig.

### Trade management

- `GET /api/trades` — per-position: entry/current price, qty, direction, initial+current stop, T1-T3 with hit state, unrealized P&L, initial risk, current R-multiple, risk remaining, next target, time in trade, management policy; plus recent timeline events.
- `POST /api/trades` `{action:"STOP", positionId, newStop, reason, actor?}` | `{action:"MANAGE", positionId, actor?}` — stop changes pass the engine's no-widening gate (geometry, tick, risk-authorization, stale-price rules); refusals return 422 with the structured code and are persisted as blocked `TradeEvent`s.
- `POST /api/trades/stop` / `POST /api/trades/manage` — dedicated variants of the same two operations.
- `GET /api/trades/events?symbol|orderId|planId&take` — lifecycle timeline (`TRADE_CREATED → RISK_APPROVED/RISK_BLOCKED → ENTRY → STOP_UPDATE → PARTIAL_EXIT/TRAILING → FINAL_EXIT → REVIEW`) with actor, old/new value, reason.

### Review, exposure, alerts, F&O

- `GET /api/review?take` · `POST /api/review {tradeId}` — post-trade reviews (gross/net, costs, R-multiple, MAE/MFE, slippage, holding time, entry/exit quality, rule-violation flags). Auto-generated on every full position close.
- `GET /api/risk/exposure` — gross/net/long/short/sector/correlation/strategy exposure + per-position risk share (engine-computed from labeled prices).
- `GET /api/risk/alerts` — alert centre: breaches, kill-switch state, exposure summary, recent risk events.
- `POST /api/fno/analyze` — `mode=strategy` `{strategy, legs[], spec, spot, dte_days}` full evaluation (validation, payoff, portfolio Greeks, APPROXIMATE margin, IV analytics, expiry risk, defined/undefined-risk verdict); `mode=iv` (IV rank/percentile/skew — withheld below 60 samples with the reason attached); `mode=margin`; `mode=greeks`. Leg schema: `{kind, option: CE|PE|FUT, strike, side: BUY|SELL, lots, premium?, iv?}`.
