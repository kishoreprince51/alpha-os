# options-strategy-validation

## Description
Validate options strategies with independent numerical checks (greeks, IV, payoff, breakeven, max profit/loss).

## Trigger conditions
- An options strategy or greeks calculation needs validation.
- An options payoff/risk analysis is requested.

## Technical workflow
1. Compute BS price/greeks (TS `src/lib/market-data/greeks.ts` or Python `engine/alpha/fno.py`).
2. Validate delta/gamma/vega/theta/rho with finite differences.
3. Validate IV solver convergence and invalid inputs.
4. Check payoff, breakeven, max profit/loss, lot size, expiry.
5. Classify estimates vs exchange/broker-reported values.

## Repository references
- `scripts/test_greeks_validation.ts`
- `engine/tests/test_greeks_validation.py`
- `engine/alpha/fno.py`
- `src/lib/market-data/greeks.ts`
- `OPTIONS_MATHEMATICS.md` (to create)

## Input / output schema
- Input: spot, strike, expiry, vol/price, option type, legs.
- Output: price, greeks, payoff metrics, validation report.

## Data integrity rules
- Derived values labelled derived; never fabricated.
- Use Asia/Kolkata expiry conventions and lot sizes.

## Financial calculations
Black-Scholes, finite-difference checks, put-call parity, IV; no LLM arithmetic.

## Licensing restrictions
Options Strategy Radar has no license — re-implement math independently.

## Testing procedures
- `bun scripts/test_greeks_validation.ts` (15/15)
- `python -m pytest engine/tests/test_greeks_validation.py -q` (6/6)

## Expected deliverables
Validated options analysis report.

## Evaluation prompts
1. "Validate these greeks against finite differences."
2. "Check the IV solver on this option price."
3. "Compute payoff and breakeven for this spread."
