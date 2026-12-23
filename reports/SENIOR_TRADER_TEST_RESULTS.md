# SENIOR TRADER DECISION ENGINE — FINAL TEST RESULTS

Date: 2026-12-07 · All numbers below are from actual runs in this session. Paper mode throughout.

## 1. Automated suites

| Suite | Command | Result |
|---|---|---|
| Engine Python battery (incl. decision engine) | `python -m pytest engine/tests -q` | **434 passed, 0 failed** (was 427 before this round; +8 regression, −1 net from consolidation) |
| ─ trade decision core | `tests/test_trade_decision_core.py` | 88 tests: stop geometry long/short, 11 methods, tick rounding, widening refusal, risk-authorization cap, stale-price freeze, sizing caps (lot/margin/cash/concentration/participation/freeze/costs), R:R ladders, partials sum+lot, checklist 20/20 answered |
| ─ trade decision flow | `tests/test_trade_decision_flow.py` | 65 tests: orchestrator gates (stale→DATA_STALE, unauthorized→ENTITLEMENT_MISSING, insufficient bars→DATA_MISSING), manager ladder, exit engine (mandatory vs advisory, kill switch, time stop, short geometry, expiry guard), exposure blocks, liquidity fail-closed set, review math + flags, JSON safety, **new pullback-distance + stop-chain regressions** |
| ─ trade decision F&O | `tests/test_trade_decision_fno.py` | 28 tests: leg validation (lot multiples, bad option type, negative premium, missing strike, mixed expiry annotation), Greek signs (long-call delta+, buy/sell cancel, short vega−, futures delta), IV rank/percentile/skew with honest-unknown, margin approximation labels, iron condor full evaluation, undefined-risk flagging, expiry progression, catalogue coverage |
| Paper ledger integrity | `DATABASE_URL=file:../db/test-pl.db bun --conditions=react-server scripts/test_paper_ledger.mjs` | **30 passed, 0 failed** (was 22; +8 for the PENDING_FILL state machine fix) |
| Market-data engineering | `DATABASE_URL=file:../db/test-md.db bun --conditions=react-server scripts/test_market_data.mjs` | **82 passed, 0 failed** |
| Investment office v4 | `DATABASE_URL=file:../db/test-v4.db LLM_PROVIDER=none bun --conditions=react-server scripts/test_office_v4.mjs` | **32/32 passed** |
| TypeScript compile | `npx tsc --noEmit` | **clean (exit 0)** |
| ESLint | `npx eslint src` | **0 errors, 0 warnings** (3 pre-existing unused-directive warnings auto-fixed) |
| Production build | `npm run build` | **success** — 48 static pages, all new routes compiled (`/api/decision/*`, `/api/trades*`, `/api/review`, `/api/risk/alerts`, `/api/risk/exposure`, `/api/fno/analyze`) |
| Engine probe | `python scripts/probe_decision_engine.py` | candidate produced (qty 34, risk ₹275.74, R:R 1.501, checklist 18 PASS); stale→NO_TRADE DATA_STALE; few bars→NO_TRADE DATA_MISSING; manage→ARM_BREAK_EVEN; time stop→EXIT_FULL; stop hit→EXIT_FULL mandatory; review R=1.9 with MAE/MFE; iron condor OK with defined risk |

## 2. Runtime end-to-end verification (dev server, real office DB, labeled MOCK data)

| Scenario | Expected | Observed |
|---|---|---|
| `POST /api/decision/evaluate` RELIANCE (flat data) | honest NO_TRADE, persisted plan | NO_TRADE / NO_VALID_SETUP, planId persisted |
| Same, TCS (resistance 6.28% away) | no geometrically broken plan | NO_VALID_SETUP after D1 fix (was STOP_NOT_CALCULABLE) |
| Same, HDFCBANK (policy max_freshness_minutes=60) | full candidate | TRADE_CANDIDATE — PULLBACK LONG, entry ₹1690, SR stop ₹1674.25, qty 59, checklist authorized |
| `POST /api/decision/checklist` HDFCBANK | 20 answers, real margin | authorized: True — 18 PASS / 1 WARNING (volume) / 1 N/A (events) — D8 fixed |
| `POST /api/decision/sizing` | engine numbers, caps visible | qty 995, risk ₹2985 (equity ₹10L, 0.3% risk) |
| Market order BUY 5 RELIANCE (stop 1300 > price 1280) | geometry refusal | RISK_BLOCKED "GEOMETRY: long: stop < entry < target" |
| Same with valid stop/target | fill + timeline | FILLED @ ₹1281; TRADE_CREATED → RISK_APPROVED → ENTRY events |
| Stop widen ₹1150 (stale feed) | refuse (R5 scope) | STOP_UPDATE REFUSED event persisted + audit |
| Stop tighten ₹1250 | allow | stop 1200 → 1250 persisted (D7 fixed) |
| Stop ₹1300 (> entry, LONG) | geometry refusal | GEOMETRY_VIOLATION persisted |
| `POST /api/trades/manage` | manager + exit check | MONITOR (no exit signal) |
| Manual full close (SELL 5) | FINAL_EXIT + auto review | FINAL_EXIT event; TradeReview created (net ₹-16.39, DISCRETIONARY_EXIT flag — no plan linked, honest) |
| Short round trip INFY | close → review | FILLED, FINAL_EXIT, review with flags |
| `GET /api/trades` | live desk rows + events | positions + 60-event timeline with audit fields |
| `GET /api/risk/exposure` · `GET /api/risk/alerts` · `GET /api/review` · `GET /api/trades/events` | engine/DB-driven | all ok:true, real rows |
| `POST /api/fno/analyze` iv (8-point history) | honest unknown | status UNKNOWN + "history has 8 points (<60) — rank/percentile withheld rather than fabricated" |
| Same, iron condor (bad leg schema) | fail-closed validation | REJECTED with per-leg errors (option must be CE/PE/FUT, lots must be positive integer) |
| Same, correct schema | full evaluation | status OK, defined_risk: true, payoff/greeks/margin/iv_analytics/expiry_risk blocks |
| Same, greeks 2-leg call spread | portfolio Greeks | portfolio delta 0.13, gamma 0.0506, theta −0.0251, vega 0.0459 + per-leg |
| Order BUY INFY stop 1500/target 1650 vs entry ~1620 | R:R gate | RISK_BLOCKED MIN_RISK_REWARD (R:R 0.64 < 1.2) + RISK_BLOCKED timeline event |

## 3. Defect regression coverage added this round

- `TestPullbackDistanceGate` (3): far level → no candidate; near level → candidate with enforced distance in evidence; policy-configurable limit honored.
- `TestStopMethodChain` (4): structure default stop for pullback setups; SWING→ATR fallback with `fallback_from`; misconfigured FIXED_PRICE raises loudly; orchestrator never ships wrong-side geometry.
- Ledger +8: PENDING_FILL registered; →FILLED/PARTIAL/CANCELLED/EXPIRED legal; FILLED→PENDING_FILL illegal; cancel-all covers pending-fill.

## 4. Not covered (honesty ledger)

- No broker/exchange integration tests (paper mode; no broker is connected).
- Multi-leg F&O margin is the labeled approximation, not SPAN — golden values intentionally not asserted beyond sanity labels.
- Real-time market-hours behavior (opening range, EOD stop policy firing at 15:20 IST) is unit-tested at engine level with injected session states, not wall-clock tested.
- The UI was verified via API contract + build compilation; pixel-level browser screenshots were not re-captured in this round.
