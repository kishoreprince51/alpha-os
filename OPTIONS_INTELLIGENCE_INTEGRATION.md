# Options Intelligence Integration

## 1. Engine functions used

- `mock.chain` — labelled MOCK option chain.
- `fno.chain_metrics` — PCR, max pain, ATM IV.
- `fno.payoff` — payoff curve, breakevens, max profit, max loss.
- `fno.liquidity`, `fno.greeks`, `fno.iv_stats`, `fno.margin`, `fno.strategy`.

## 2. Options candidate (Chief Trading Agent)

- `buildOptionsCandidate` in `src/lib/chief/candidates.ts`.
- Built only when the instrument has F&O and a directional signal (LONG or SHORT) exists.
- LONG → Bull Call Spread. SHORT → Bear Put Spread.
- Uses `mock.chain` (labelled MOCK) and `fno.payoff`.
- Liquidity check: bid-ask spread ≤ 5% and open interest > 0.
- Max loss is bounded (debit spread). Naked short options are rejected by the Capital Enforcement Engine.

## 3. Determinism

- All arithmetic is done by the Python engine, not by an LLM.
- Payoff max loss and max profit are computed deterministically.
- Short leg is covered by the long leg (no naked short).

## 4. Risk review

- `independentRiskReview` adds checks: `CAPITAL_ENGINE`, `OPTIONS_PAYOFF_DEFINED`, `OPTIONS_LIQUIDITY`, `POSITION_SIZE`.
- Options candidate starts with `capitalFits: false` and is updated by the capital engine.

## 5. Strategies supported

The engine supports Long Call, Long Put, Bull Call Spread, Bear Put Spread, Iron Condor, Iron Butterfly, Straddle, Strangle, Covered Call, Protective Put, and other strategies supported by the existing engine. The Chief candidate layer currently generates debit spreads; other strategies can be added without changing the hierarchy.
