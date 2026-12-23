# ENGINE COMPARISON REPORT — Alpha OS vs NautilusTrader (Stage 10)

Date: 2026-12-21. **SIMULATION ONLY. No live trading.**

## 1. Existing Phase 2B comparison (accepted with conditions)

Phase 2B compared the Alpha OS engine with NautilusTrader 2.0.0rc11 on a 300-bar TEST_ONLY RELIANCE fixture, SMA 20/50, same capital and configuration:

| Metric | Alpha OS | NautilusTrader | Explanation |
|---|---|---|---|
| Net P&L | ₹2,106.73 | ₹1,112.70 | Different execution timing (Alpha next-open; Nautilus configured bar processing/latency), fee model and slippage assumptions |
| Orders / fills | Script-verified 3 orders | 3 orders / 3 fills | Both fill the same logical trades; exact price paths differ |
| Charges | Statutory Indian schedule | Configured per-fill fee | Alpha uses brokerage/STT/exchange/SEBI/IPFT/GST/stamp duty; Nautilus uses a generic fee |
| Open position | One position may remain open at end | Same | Mark-to-market treatment differs at the final bar |

These differences were documented, not hidden. Full artifact: `experiments/nautilus_poc/out/phase2b_comparison.json`; Phase 2B suite: **55/55 passed**.

## 2. Stage 10 implementation

`stage_10_engine_comparison` accepts an explicit comparison object with:

- approved engine (`nautilus_trader`);
- same dataset fingerprint, same strategy-parameter/config hash, same initial capital;
- required metrics for both engines: orders, filled orders, positions, gross P&L, net P&L, fees, drawdown, trade count;
- explanations that name execution, fee and slippage differences;
- no unexplained metric discrepancy.

A mismatched dataset/configuration, missing metrics, wrong engine, missing explanation or an unexplained difference **fails** the stage. Missing comparison evidence returns `REQUIRES_REVIEW`, never a pass.

## 3. What the fixture run shows

- The TEST_ONLY preset has **no independent-engine evidence** for its dataset and strategy (`BREAKOUT_10_LS`, 2,168 bars). Stage 10 therefore returns `REQUIRES_REVIEW`; stages 11–13 are blocked; decision `INSUFFICIENT_EVIDENCE`.
- This is correct: a Phase 2B artifact for a different dataset/config cannot be reused as evidence.
- Unit tests prove a valid same-dataset comparison passes, including an expected difference (fees/drawdown) with explanations.
- Two engines are not required to produce identical numbers. Every difference must be explained.

## 4. Conclusion

Stage 10 is implemented and tested. For any real strategy, Phase 3 requires a fresh NautilusTrader comparison on the exact validated dataset and configuration. Until then, engine-comparison evidence is **INSUFFICIENT** for the fixture and **absent** for production strategies.
