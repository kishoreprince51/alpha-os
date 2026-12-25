# F&O Intelligence Centre Design (Module B)

## 1. What existed before

- `engine/alpha/fno.py`: European Black-Scholes `bs_greeks` (price, delta, gamma, vega, theta, rho), `chain_metrics` (PCR, max call/put OI strikes, ATM IV, OI interpretation), `validate_liquidity`, `payoff` (portfolio-level curve, breakevens, max profit/loss in range, defined-risk warnings, quantity), `iv_analytics`.
- `engine/alpha/trade_decision/fno_strategy.py`: templates LONG_CALL, LONG_PUT, COVERED_CALL, PROTECTIVE_PUT, BULL_CALL_SPREAD, BEAR_PUT_SPREAD, BULL_PUT_SPREAD, BEAR_CALL_SPREAD, IRON_CONDOR, IRON_BUTTERFLY, CALENDAR_SPREAD; `validate_legs`, `portfolio_greeks`, `margin_estimate`, `evaluate_strategy`.
- `engine/alpha/mockgen.py::generate_chain`: deterministic SIMULATED chain around the latest labeled spot.
- APIs: `GET/POST /api/fno` (chain + metrics + liquidity / payoff) and `POST /api/fno/analyze` (strategy, iv, margin, greeks modes).
- Frontend `FnoResearch` ("lite"): chain metrics summary, manual leg rows, single payoff compute; no chain table, no expiry select, no strategy templates, no max pain, no OI buildup, no graph.

## 2. What was added

### Engine
- `fno.max_pain(chain)`: for every strike `S` in the chain, computes total writer payout `Σ max(S−K,0)·OI_call(K) + Σ max(K−S,0)·OI_put(K)`; the max-pain strike is the minimiser. Returns `pain_table`, `method`, `source: "DERIVED_FROM_CHAIN_OI"`, and a note that it is an OI-based estimate, not an exchange value or price target.
- `fno.oi_buildup(chain)`: classifies each contract from ΔOI (needs `oi` and `oi_prev`) and price change (needs `ltp` and `ltp_prev` or `price_change`):
  - price ↑ & OI ↑ → `LONG_BUILDUP`
  - price ↓ & OI ↑ → `SHORT_BUILDUP`
  - price ↑ & OI ↓ → `SHORT_COVERING`
  - price ↓ & OI ↓ → `LONG_UNWINDING`
  - either unchanged → `NEUTRAL`; missing input → `UNKNOWN`
  Returns `summary` counts, `by_option` counts/dominant per CE/PE (excluding UNKNOWN), `rows`, method and note.
- `mockgen.generate_chain`: each row now carries a deterministic `ltp_prev` so OI buildup has a prior price; it is still labelled mock/SIMULATED.
- `fno_strategy`: added `STRADDLE`, `STRANGLE`, `BUTTERFLY` templates (now 13 templates; 10 exposed in the UI); `evaluate_strategy` now returns `scenarios` (at-expiry P&L at −10%, −5%, −2%, 0, +2%, +5%, +10% spot shocks using the same payoff engine) and `scenario_note`; fixed IV lookup in `portfolio_greeks` so `"CE:100"` keys match float and integer strikes.
- CLI: `fno.max_pain`, `fno.oi_buildup`, `fno.strategy_catalog`.

### API `GET /api/fno`
- Optional `expiry` query parameter (exact ISO or date prefix `YYYY-MM-DD`); returns `expiries`, `selectedExpiry`; unknown expiry → `404 NO_EXPIRY` listing available ones.
- Runs `fno.chain_metrics` on the filtered chain, then in parallel `fno.liquidity`, `fno.max_pain`, `fno.oi_buildup`, `fno.iv_stats(current_atm_iv, chain)`.
- Labels: `label: "SIMULATED"` when `mock.chain` returns `MOCK`; `dataSourceClass: "SIMULATED"`; `source` retained.

### Frontend `FnoResearch` (`src/components/alpha/fno-research.tsx`)
- Symbol input + load, expiry selector, SIMULATED badge.
- Cards: underlying/expiry/source/label, PCR + max CE/PE OI, max pain (derived), ATM IV + IV rank/percentile (UNAVAILABLE without history).
- Full strike-wise chain table: CE OI, CE ΔOI, CE volume, CE IV, CE bid/ask, CE LTP | Strike (ATM highlighted) | PE LTP, PE bid/ask, PE IV, PE volume, PE ΔOI, PE OI.
- OI buildup summary badges and CE/PE dominant states.
- Strategy laboratory: 10 strategy templates (Long call, Long put, Covered call, Protective put, Bull call spread, Bear put spread, Iron condor, Straddle, Strangle, Butterfly); template legs built from the loaded chain at ATM ± n strikes (lot size from chain rows); auto re-analysis when the chain or strategy changes; payoff SVG; max profit/loss in range; breakevens; warnings; portfolio greeks (delta, gamma, theta/day, vega per 1% IV); approximate margin with warning; IV analytics; expiry risk; scenario table.

## 3. Greeks methodology and assumptions

- Model: European Black-Scholes (existing `fno.bs_greeks`), applied per option leg with `T = dte_days / 365` (daily bars / calendar days to the selected expiry; minimum 1 day), default risk-free rate `r = 0.065`, **no dividend yield** (documented simplification).
- `theta` is per calendar day in the existing implementation; `vega` is per 1% IV change; portfolio values are multiplied by `lot_size × lots × sign` and aggregated across legs.
- Legs without IV are excluded and listed in `legs_missing_iv` — they are never assumed flat. The UI supplies IV per leg from the chain's mock IV.
- Indian conventions: index options are European (cash settled); stock F&O is physically settled — the expiry-risk block states the delivery obligation. Calendar spread, dividend yield, early exercise and American pricing are not modelled.
- Rho is returned by `fno.bs_greeks` and available via `/api/fno/analyze` greeks mode, but is not aggregated in `portfolio_greeks`/UI (documented gap).

## 4. Payoff and margin

- Payoff: portfolio-level sum over spot grid via `fno.payoff` (not leg-by-leg sums); max profit/loss reported **in range** (the evaluated spot grid); `max_profit_defined` is false when a short option has no same-type long leg or short futures exists, with an explicit warning. Futures legs use strike = entry price, premium = 0.
- Margin: `margin_estimate` approximation only — short option `max(premium + 6% notional, 4% notional)`, short futures 12% notional, 70% defined-risk benefit for spread structures, plus premium paid. Labels `approximation: true` and warning are mandatory and shown in the UI. Real SPAN/exposure margin needs exchange scenario files and broker margin engine: **NOT IMPLEMENTED**.

## 5. IV analytics

- `iv_analytics(atm_iv_history, current_atm_iv, chain)` returns ATM IV, skew, and IV rank/percentile only with sufficient history (`IV_HISTORY_MIN_DAYS`, 60).
- Alpha OS stores no ATM IV history, so rank/percentile are `null` and the UI shows `UNAVAILABLE — needs ≥60 days of ATM IV history`. Skew and current ATM IV are shown when derivable from the chain.

## 6. Expiry handling

- `mock.chain` produces a single expiry per symbol; `/api/fno` computes `expiries` from the chain and filters. Multi-expiry comparison and calendar spreads are **BLOCKED BY DATA SOURCE** (no real chain / term structure).
- DTE for greeks uses the selected expiry timestamp; if unparseable, the UI falls back to 7 days and the expiry-risk block reflects that DTE.

## 7. Data integrity

- The chain is generated deterministically from `mock.chain` around the last labeled spot. Every layer labels it SIMULATED (`label`, `dataSourceClass`, UI badge, page notice).
- No free, legally accessible live NSE option-chain source is integrated; no scraping or reverse-engineered private API is used. Historical option chains are not stored.
- Max pain, OI buildup, PCR, greeks and IV are mathematical derivations, explicitly distinguished from exchange-published values (max pain `source: DERIVED_FROM_CHAIN_OI`; OI buildup note: snapshot-only positioning, not a directional signal).

## 8. Tests

`engine/tests/test_phoenix_upgrade.py` covers: max-pain strike and pain table consistency; OI buildup classification with a hand-built chain including UNKNOWN; all UI strategy templates validate; scenario count and structure; IV key lookup for integer/float strike keys.
