# 10 — FUTURES, OPTIONS AND F&O QA (PHASE H)

**Verdict:** Analytic Greeks, payoff and margin approximations are implemented and unit-tested; **no real options chain, OI, IV surface, margin file or expiry lifecycle was available**, so F&O is research-grade only.

## 1. Live API evidence

```
POST /api/fno/analyze
{"mode":"greeks","spot":24000,"t_years":0.05,
 "legs":[{"side":"BUY","type":"CE","strike":24000,"qty":75,"iv":0.14},
         {"side":"SELL","type":"CE","strike":24200,"qty":75,"iv":0.13}]}
→ 200
portfolio_greeks: delta 0.1107, gamma −0.000038, theta −1.0767, vega 0.1171
per_leg[0]: delta 0.5475, gamma 0.000527, theta −10.4332, vega 21.2572
legs_missing_iv: []
```

The endpoint returned per-leg and combined Greeks plus an interpretation. The engine's leg schema is `{option, side, strike, premium, lot_size, lots}` — **`qty` is ignored**, so the figures above are for 1 unit per leg, not 75. This silent-ignore behaviour is a usability/validation defect (FNO-01).

## 2. Implemented and tested

| Capability | Status | Evidence |
|---|---|---|
| Black-Scholes Greeks (delta/gamma/theta/vega) | PASS | Live API + `test_trade_decision_fno.py` |
| Portfolio Greeks across legs | PASS | Live API |
| IV rank / percentile / skew | PARTIAL — requires supplied ATM IV history; no market data | engine `fno.iv_stats` tests |
| Payoff at expiry / scenario spots | PASS (analytic) | `fno.strategy` + tests |
| Approximate margin | PARTIAL — explicitly labelled approximation, no SPAN scenario file | engine `fno.margin` |
| Multi-leg construction & validation | PASS (unit) | `test_trade_decision_fno.py` |
| Futures basis | NOT_TESTED (no futures quotes) | — |
| OI, change in OI, PCR, max pain | NOT_TESTED / needs chain | — |
| Expiry, lot size, quantity freeze, assignment/exercise/physical settlement | NOT_TESTED (spec inputs only; no lifecycle) | — |
| Rollover / short-option tail risk | NOT_TESTED | — |
| Real chain / broker margin | BLOCKED | no entitlement |

`engine/tests/test_trade_decision_fno.py` passed inside both the 453-test suite and the 150-test targeted run.

## 3. Defects and limitations

| ID | Severity | Finding |
|---|---|---|
| FNO-01 | Medium | Unknown leg fields (e.g. `qty`) are silently ignored; quantity scaling can be wrong without an error. Validate with a strict schema and reject unknown/ambiguous fields. |
| FNO-02 | **High** | No live option chain/OI/IV or SPAN margin: no multi-leg strategy can be validated against real Indian F&O conditions. |
| FNO-03 | Medium | Margin is approximate; it must never be presented as broker/exchange margin. The UI/API labels it as approximate (verified in code comments/response), which is correct. |
| FNO-04 | Medium | Physical settlement, assignment and expiry-day risk are not implemented/tested. |

## 4. Classification

| Area | Status |
|---|---|
| Analytic Greeks & payoff | PASS |
| Multi-leg combined Greeks | PASS |
| IV analytics with supplied history | PARTIAL |
| Margin | PARTIAL (approximation) |
| Real chain/OI/PCR/max pain | BLOCKED |
| Expiry/assignment/settlement | NOT_IMPLEMENTED / NOT_TESTED |
