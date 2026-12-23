# backtest-cost-modeling

## Description
Model Indian trading transaction costs in backtests and stress them.

## Trigger conditions
- A backtest needs realistic costs.
- Cost sensitivity must be checked.

## Technical workflow
1. Apply historically applicable Indian fee schedules: brokerage, exchange charges, STT, GST, SEBI charges, stamp duty.
2. Add slippage and bid-ask spread.
3. Stress costs (e.g., 2x) to test robustness.
4. Never report gross profit as net.

## Repository references
- `engine/alpha/backtest.py`
- `engine/tests/test_cost_golden.py`
- `engine/alpha/risk.py`

## Input / output schema
- Input: trade list + segment + date.
- Output: cost breakdown + net performance.

## Data integrity rules
- Use effective-dated schedules; no look-ahead costing.

## Financial calculations
Per-leg brokerage, STT (delivery vs intraday), exchange txn, GST 18%, SEBI, stamp duty, DP charges, slippage, spread.

## Licensing restrictions
Project code.

## Testing procedures
- `engine/tests/test_cost_golden.py`.

## Expected deliverables
Net-of-cost backtest report.

## Evaluation prompts
1. "Apply Indian option costs to this strategy."
2. "What is the net return after all charges?"
3. "Stress the backtest at double costs."
