# PHASE 3 TEST REPORT

Date: 2026-12-21. Environment: Windows, Git Bash, isolated engine venv `experiments/alpha_engine_venv` (Python 3.11, numpy/pandas/scikit-learn). **SIMULATION / PAPER QUALIFICATION ONLY.**

## 1. Summary

| Check | Command | Result |
|---|---|---|
| Phase 3 Python tests (48) | `experiments/alpha_engine_venv/Scripts/python.exe -m pytest engine/tests/test_strategy_validation.py -q` | **48 passed** |
| Complete engine regression | `experiments/alpha_engine_venv/Scripts/python.exe -m pytest engine/tests -q` | **546 passed in 352 s**, exit 0 |
| Phase 3 TS + real engine run | `bun run scripts/test_strategy_validation.ts` | **88 passed, 0 failed**, exit 0 |
| Backtest verdict regression | `bun scripts/test_backtest_verdict.ts` | **32 passed**, exit 0 |
| TypeScript typecheck | `bunx tsc --noEmit` | **exit 0** |
| Production build | `bun run build` | see §2 |
| Live API/browser checks | not run | route not exercised under a running server; dashboard not viewed |

Raw logs: `experiments/validation/out/`.

## 2. Build result

`bun run build` completed with **exit code 0** (log: `experiments/validation/out/build.txt`, `BUILD_EXIT=0`). One Turbopack warning remains: `runner.ts` uses dynamic filesystem access to resolve the Python executable, so Turbopack traces the whole project. This is a deployment-size concern only; it does not add authority or expose data.

## 3. Real engine results (TEST_ONLY preset)

`BREAKOUT_10_LS`, 2,168 synthetic daily bars, config `min_trades=10`, `min_regime_samples=5`, 70/30 split:

| Stage | Status |
|---|---|
| 1 Strategy Definition | PASSED |
| 2 Source/Data Verification | PASSED (TEST_ONLY; `qualification_data_eligible=false`) |
| 3 Logic Verification | PASSED |
| 4 Bias/Leakage | PASSED |
| 5 Historical Backtest | PASSED (10 OOS trades, +11.185% net, PF 8.05, DD 2.06%) |
| 6 Costs/Execution | PASSED (statutory costs and slippage applied; stress behaves) |
| 7 Robustness | PASSED (80 full-period trades, ruin ≤ limit, bootstrap CI > 0, stable parameter grid) |
| 8 Walk-Forward/OOS | PASSED (OOS trades 10, divergence 36.4 pp, folds positive) |
| 9 Regimes | PASSED at min sample 5 (all four cells); **with default 10 → REQUIRES_REVIEW** (bull 7, bear 6) |
| 10 Engine Comparison | REQUIRES_REVIEW — no Nautilus evidence for this dataset/config |
| 11 ML | BLOCKED by stage 10 (no bypass) |
| 12 Paper Qualification | BLOCKED |
| 13 Independent Review | BLOCKED |
| Final decision | `INSUFFICIENT_EVIDENCE`; `live_trading_authorized=false` |

This is the intended honest outcome. No synthetic run can reach paper eligibility.

## 4. What was fixed during testing

1. Tuple-unpack bug in Stages 2 and 6 (`criteria, reasons, warnings = [], []`) — fixed, engine error replaced by real stage criteria.
2. Equity corporate-action gate incorrectly failed non-equity instruments — fixed to apply only to verified equity.
3. Stage 4 survivorship check made applicable only when universe selection is declared; single fixed instrument passes with a NOT_APPLICABLE warning.
4. Stage 3 signal causality loop was O(n²) and slow — replaced with sampled evaluation; full pipeline dropped from ~34 s to ~2 s for the preset.
5. Stage 13 committee recommendation REJECT now overrides a positive review to `REJECTED`; no committee bypass of earlier gates.
6. Stage 10 dataset identity now uses the run's dataset fingerprint correctly in tests.
7. Indicator audit corrected to the real SuperTrend `level` key and to test the RSI entry signal (not raw fallback values).
8. TypeScript route typecheck error from Phase 2B helper exports fixed by making them module-private; `tsc` now exits 0.

## 5. Gaps / unverified items

- No visual review of the dashboard; no click-through of API actions in a running Next.js server.
- No genuine verified dataset, no real paper records, no independent reviewer.
- Stage 10 comparison not produced for the fixture.
- Property-based testing uses seeded random loops (no `hypothesis`).
- Slow full engine suite (≈6 minutes) under low host memory.

## 6. Conclusion

All executable safety and stage logic tests pass: **546 engine tests, 88 TS tests, 32 verdict tests, typecheck 0**. The remaining gaps are evidence and human-review gaps, not test failures. Phase 3 cannot qualify any strategy from this environment.
