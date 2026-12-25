# Option Analytics Documentation — Alpha OS Phase 3

**Component:** `src/components/alpha/fno-research.tsx`
**API:** `/api/fno`, `/api/fno/analyze`
**Engine:** `fno.*` commands (11 commands)
**Last updated:** December 25, 2026

---

## 1. Option Chain

### 1.1 Data Source

- **Source:** Deterministic MOCK generator (simulated)
- **Label:** SIMULATED (never presented as live)
- **Reason:** No free, legally accessible live NSE option chain source available
- **Underlying:** Latest labeled spot price from stored bars

### 1.2 Chain Fields

| Field | Description | Source |
|---|---|---|
| underlying | Symbol (NIFTY50, BANKNIFTY, etc.) | Instrument master |
| expiry | Selected expiry date | Mock generator |
| strike | Strike price | Mock generator |
| option | CE (call) or PE (put) | Mock generator |
| bid | Bid price | Mock generator |
| ask | Ask price | Mock generator |
| ltp | Last traded price | Mock generator |
| volume | Trading volume | Mock generator |
| oi | Open interest | Mock generator |
| oi_prev | Previous OI (for change calc) | Mock generator |
| iv | Implied volatility | Mock generator |
| lotSize | Contract lot size | Instrument master |
| data timestamp | Generation timestamp | Server clock |
| source | Data source label | MOCK |
| freshness | Data freshness label | SIMULATED |

### 1.3 Supported Underlyings

F&O-eligible instruments from the instrument master (hasFno=true). Examples: NIFTY50, BANKNIFTY, RELIANCE, etc.

---

## 2. Options Analytics

### 2.1 Put-Call Ratio (PCR)

- **Formula:** Total Put OI / Total Call OI
- **Interpretation:** >1.0 = bearish sentiment, <1.0 = bullish sentiment
- **Source:** Calculated from mock chain OI

### 2.2 Open Interest Analysis

- **Max Call OI strike:** Strike with highest call OI (resistance level)
- **Max Put OI strike:** Strike with highest put OI (support level)
- **OI change:** Current OI - Previous OI (buildup/unwinding)

### 2.3 OI Buildup Classification

Classifies each strike based on price direction × OI direction:

| Classification | Price | OI | Interpretation |
|---|---|---|---|
| Long Buildup | Up | Up | Bullish |
| Short Buildup | Down | Up | Bearish |
| Short Covering | Up | Down | Bullish (shorts exiting) |
| Long Unwinding | Down | Down | Bearish (longs exiting) |

### 2.4 IV Analysis

- **ATM IV:** Implied volatility at at-the-money strike
- **IV skew:** Difference between OTM put IV and OTM call IV
- **IV rank:** Current IV percentile over historical range (requires ≥60 days)
- **IV percentile:** Current IV position in historical distribution

### 2.5 Max Pain

- **Method:** OI-derived (not exchange-provided)
- **Calculation:** Sum of (strike - spot) × OI for all strikes; find strike minimizing total pain
- **Interpretation:** The strike where option writers (sellers) have minimum payout
- **Disclaimer:** Derived from chain OI, not an exchange value or price target

### 2.6 Strike-wise Activity

Per-strike metrics: CE/PE LTP, OI, OI change, volume, IV, bid/ask. Displayed in tabular format with ATM highlighting.

---

## 3. Greeks (Black-Scholes)

### 3.1 Model

- **Model:** European Black-Scholes
- **Risk-free rate (r):** 6.5% (Indian 10-year government bond yield approximation)
- **Dividend yield (q):** 0% (no dividend adjustment)
- **Volatility (σ):** From chain IV (ATM IV used as default)
- **Time to expiry (T):** Days to expiry / 365

### 3.2 Supported Greeks

| Greek | Formula | Interpretation |
|---|---|---|
| Delta (Δ) | ∂V/∂S | Price sensitivity to underlying |
| Gamma (Γ) | ∂²V/∂S² | Delta sensitivity to underlying |
| Theta (Θ) | ∂V/∂T | Time decay per day |
| Vega (ν) | ∂V/∂σ | Sensitivity to volatility (per 1% IV change) |
| Rho (ρ) | ∂V/∂r | Sensitivity to interest rate |

### 3.3 Assumptions & Limitations

1. European-style exercise (index options are European; stock options are physically settled)
2. No dividend yield adjustment
3. Constant volatility (no volatility smile/skew modeling)
4. Risk-free rate is a static approximation, not a live yield curve
5. Greeks are theoretical model outputs, NOT exchange-provided values
6. No early exercise premium for American options

### 3.4 Portfolio Greeks

Aggregates Greeks across all legs of a multi-leg strategy:
- Delta: Sum of leg deltas × quantity × lot size
- Gamma: Sum of leg gammas × quantity × lot size
- Theta: Sum of leg thetas × quantity × lot size (per day)
- Vega: Sum of leg vegas × quantity × lot size (per 1% IV)

---

## 4. Multi-Leg Strategy Laboratory

### 4.1 Supported Strategies

| Strategy | Legs | Risk Profile |
|---|---|---|
| Long Call | 1 CE (buy) | Unlimited profit, limited loss |
| Long Put | 1 PE (buy) | Limited profit, limited loss |
| Covered Call | 1 FUT (buy) + 1 CE (sell) | Limited profit, unlimited loss |
| Protective Put | 1 FUT (buy) + 1 PE (buy) | Limited profit, limited loss |
| Bull Call Spread | 1 CE (buy, ATM) + 1 CE (sell, OTM) | Limited profit, limited loss |
| Bear Put Spread | 1 PE (buy, ATM) + 1 PE (sell, OTM) | Limited profit, limited loss |
| Bull Put Spread | Not implemented (spread variant) | — |
| Bear Call Spread | Not implemented (spread variant) | — |
| Iron Condor | 1 PE (sell) + 1 PE (buy) + 1 CE (sell) + 1 CE (buy) | Limited profit, limited loss |
| Straddle (long) | 1 CE (buy, ATM) + 1 PE (buy, ATM) | Unlimited profit, limited loss |
| Strangle (long) | 1 CE (buy, OTM) + 1 PE (buy, OTM) | Unlimited profit, limited loss |
| Butterfly (call) | 1 CE (buy) + 2 CE (sell) + 1 CE (buy) | Limited profit, limited loss |
| Calendar Spread | NOT IMPLEMENTED (requires multi-expiry data) | — |

### 4.2 Calculated Metrics

| Metric | Description |
|---|---|
| Max profit (range) | Maximum P&L within evaluated price range |
| Max loss (range) | Minimum P&L within evaluated price range |
| Breakevens | Underlying prices where P&L = 0 |
| Net premium | Total premium paid - total premium received |
| Payoff at expiry | P&L at each evaluated underlying price |
| Payoff curve | Array of {spot, pnl} for charting |
| Portfolio Greeks | Aggregated Δ, Γ, Θ, V |
| Margin estimate | Approximate margin (NOT SPAN) |
| Scenario analysis | P&L at ±5%, ±10%, ±15%, ±20% spot shocks |

### 4.3 Template Leg Construction

Legs are auto-constructed from the loaded chain:
- ATM strike identified by closest to spot
- OTM strikes selected at ±1, ±2 from ATM
- Premiums taken from chain LTP
- Lot size from chain metadata

### 4.4 Margin Estimate

- **Method:** Approximation (NOT SPAN margin)
- **Components:** Premium paid/received, notional exposure
- **Warning:** Displayed prominently as approximation
- **Limitation:** Does not include SPAN + exposure margin, extreme loss margin, or concentration risk

### 4.5 Payoff Calculation

- **Method:** At-expiry payoff (intrinsic value only)
- **No early exercise:** European-style evaluation
- **No transaction costs:** Payoff is gross (costs shown separately in backtest)
- **Price range:** Spot ± 20% in 1% increments

---

## 5. API Contracts

### 5.1 GET /api/fno

**Query:** `?symbol=NIFTY50&expiry=2027-01-29`

**Response:**
```json
{
  "symbol": "NIFTY50",
  "spot": 24500.00,
  "expiry": "2027-01-29",
  "selectedExpiry": "2027-01-29",
  "expiries": ["2027-01-29", "2027-02-26"],
  "chain": [
    {
      "strike": 24000,
      "option": "CE",
      "ltp": 520.50,
      "bid": 518.00,
      "ask": 523.00,
      "volume": 15000,
      "oi": 250000,
      "oi_prev": 240000,
      "iv": 0.15
    }
  ],
  "metrics": {
    "pcr": 1.15,
    "atm_iv": 0.15,
    "atm_strike": 24500,
    "oi_interpretation": "..."
  },
  "maxPain": { "max_pain_strike": 24500, "source": "OI-derived" },
  "oiBuildup": { "summary": {...}, "by_option": {...} },
  "source": "MOCK",
  "label": "SIMULATED",
  "notice": "..."
}
```

### 5.2 POST /api/fno/analyze

**Request:**
```json
{
  "mode": "strategy",
  "strategy": "BULL_CALL_SPREAD",
  "legs": [
    { "option": "CE", "side": "BUY", "strike": 24500, "premium": 200, "lot_size": 75, "lots": 1 },
    { "option": "CE", "side": "SELL", "strike": 24600, "premium": 120, "lot_size": 75, "lots": 1 }
  ],
  "spot": 24500,
  "t_years": 0.019,
  "dte_days": 7,
  "ivs": { "CE:24500": 0.15, "CE:24600": 0.14 },
  "spec": { "lot_size": 75, "strategy": "BULL_CALL_SPREAD", "atm_iv": 0.15, "chain": [...] }
}
```

**Response:**
```json
{
  "status": "OK",
  "payoff": {
    "max_profit_in_range": 5925,
    "max_loss_in_range": -5925,
    "breakevens": [24579.0],
    "curve": [...],
    "note": "...",
    "warnings": []
  },
  "greeks": {
    "portfolio_greeks": { "delta": 35.2, "gamma": 0.012, "theta": -12.5, "vega": 8.3 },
    "note": "..."
  },
  "margin": {
    "margin_total_approx": 5925,
    "net_premium": -5925,
    "premium_paid": 15000,
    "premium_received": 9000,
    "warning": "Approximation, not SPAN"
  },
  "iv_analytics": { "atm_iv": 0.15, "iv_skew": 0.02, "iv_rank": null, "iv_percentile": null, "note": "..." },
  "expiry_risk": { "dte_days": 7, "gamma_risk": "MODERATE", "theta_note": "...", "vol_crush": "...", "physical_settlement": "...", "rollover": "..." },
  "scenarios": [...],
  "scenario_note": "...",
  "margin_profile": "DEFINED_RISK",
  "defined_risk": true
}
```

---

## 6. Known Limitations

1. Option chain is SIMULATED (mock), not live exchange data
2. Greeks use European Black-Scholes with static r=6.5%, q=0%
3. No volatility smile/skew modeling
4. Margin is approximation, not SPAN
5. Calendar spread not implemented (requires multi-expiry data)
6. Bull/Bear put/call spread variants (beyond the 10 implemented) not available
7. IV rank/percentile requires ≥60 days of history (often unavailable)
8. No early exercise premium for American options
9. Payoff is at-expiry only (no early exit modeling)