# 09 — SENIOR TRADER DECISION ENGINE QA (PHASE G)

**Verdict:** The orchestration, NO_TRADE discipline, stop/sizing/risk math and plan persistence are implemented and partly executed. A **positive trade authorization could not be produced** on the available MOCK data, so the full entry→stop→target→sizing→execution path is only unit-verified, not observed end-to-end.

## 1. Live decision evidence

```
POST /api/decision/evaluate {"symbol":"RELIANCE"} → 200
verdict: NO_TRADE
reason_code: NO_VALID_SETUP
reason: "no setup candidate met the evidence rules"
stages_completed: market_analysis, regime, setup_detection
```

The response carried evidence for market analysis (`bars_used: 260`, SIDEWAYS direction, 5d −0.72%, 20d −1.24%, 60d −10.34%, volatility CONTRACTION, ADX 13.6, EMA alignment BEARISH). NO_TRADE was returned as a first-class 200 outcome with `x-decision-verdict`, not an error. One `TradePlan` row was persisted, and `GET /api/decision/evaluate` exposes the decision ledger.

## 2. Implemented components (source + tests)

| Component | Implementation | Test evidence |
|---|---|---|
| Market analysis / regime | `engine/alpha/trade_decision/market_regime.py`, indicators (EMA/SMA, RSI, MACD, ADX, ATR, VWAP, Supertrend, swing levels) | `test_trade_decision_core.py`, indicators tests |
| Setup detection / entry planner | `entry_planner.py` — breakout/retest/pullback/reversal, invalidation, order type | `test_trade_decision_flow.py` |
| Stops | fixed/percent/ATR/swing/structure/trailing/chandelier/time/emergency in decision + position management | `test_trade_decision_core.py`, targeted 150-test run |
| Targets | T1/T2/T3, partial booking, trailing remainder, thesis invalidation | unit tests |
| Position sizing | risk budget, capital, stop distance, lot size, fees, slippage, margin, liquidity, existing exposure | `decision/sizing`, unit tests |
| Decision validation | deterministic checklist; LLM cannot authorize by itself | `decision_validator.py` |
| NO_TRADE | explicit reason codes (NO_VALID_SETUP, ENTITLEMENT_MISSING, SPREAD_EXCEEDS_LIMIT, PORTFOLIO_EXPOSURE, EXECUTION_DISCONNECTED, …) | live + unit |
| Trade plan completeness | plan requires entry, stop, target, invalidation, risk and size before candidate status | source + tests |

The targeted suite (`test_trade_decision_flow.py`, `test_trade_decision_fno.py`, `test_risk_hardening.py`, `test_cost_golden.py`) passed **150/150**.

## 3. What was not observed

- No `TRADE_CANDIDATE`/authorized plan was generated: MOCK RELIANCE in a contraction had no qualifying setup. Consequently the full **entry zone → confirmation → order type → risk approval** path was not run through the API.
- MAE/MFE, expectancy and time-in-trade analytics were not exercised on real trades (no closed real/paper trade yet).
- Overnight gap risk, event-risk blocking and consecutive-loss halts are implemented in risk config/engine but not induced live.

## 4. Defects / risks

| ID | Severity | Finding |
|---|---|---|
| ST-01 | Medium | Positive decision path unverified end-to-end; only NO_TRADE observed. A release claim must not rely on unit tests alone. |
| ST-02 | Medium | Setup detection produced zero candidates across RELIANCE/MOCK conditions; thresholds may be too strict or the mock regime unsuitable. Needs a fixture that deterministically yields a candidate. |
| ST-03 | Low | Decision plan persistence is evidenced by a single row; plan lifecycle (approve→execute→close) not tested through the decision API. |

## 5. Classification

| Area | Status |
|---|---|
| Market analysis / regime | PASS |
| Stops/targets/sizing math | PASS (unit) |
| NO_TRADE discipline | PASS |
| Positive trade authorization | NOT_TESTED |
| Plan completeness + persistence | PARTIAL |
| Portfolio-impact integration | PARTIAL |
