# STRATEGY VALIDATION TEST MATRIX

Date: 2026-12-21. Evidence files: `experiments/validation/out/{pytest_full.txt,ts_test.txt,verdict.txt,tsc.txt}`.

## 1. Automated suites

| Suite | Command | Result |
|---|---|---|
| Phase 3 Python tests | `experiments/alpha_engine_venv/Scripts/python.exe -m pytest engine/tests/test_strategy_validation.py -q` | **48 passed** |
| Full engine regression (existing + Phase 3) | `experiments/alpha_engine_venv/Scripts/python.exe -m pytest engine/tests -q` | **546 passed in 352 s** |
| Phase 3 TS + real engine run | `bun run scripts/test_strategy_validation.ts` | **88 passed, 0 failed** |
| Backtest verdict regression | `bun scripts/test_backtest_verdict.ts` | **32 passed** |
| TypeScript typecheck | `bunx tsc --noEmit` | **exit 0** |
| Production build | `bun run build` | see `PHASE_3_TEST_REPORT.md` |
| UI visual/browser test | not run | dashboard compiled, but not viewed in a browser |

## 2. Requirement → test coverage

| Requirement | Test evidence | Status |
|---|---|---|
| Every pipeline stage has explicit pass/fail criteria | `test_pipeline_has_13_stages_and_fail_closed_flags` (criteria non-empty for all 13) | PASS |
| Every state transition / blocking | baseline test: stages 10–13 BLOCKED after stage 10 review; stage 5/8 threshold tests assert all later blocked; property test | PASS |
| Failed stages cannot be bypassed | stage 5 threshold, stage 8 insufficient OOS, stage 13 prerequisite test; TS checks `PREREQUISITE_STAGE_NOT_PASSED` behaviour | PASS |
| Strategy-version / parameter changes | `test_fingerprints_and_revalidation_snapshot_fields`; TS hash-change checks and revalidation parameter trigger | PASS |
| Dataset-version changes | Python dataset-provider fingerprint change; TS dataset/provider trigger matrix | PASS |
| Data leakage / look-ahead | `test_stage3_detects_future_peeking_signal`, `test_stage4_detects_lookahead_backtest_via_signal`, `test_stage4_target_leakage_in_features_detected`, `test_ml_validation_*` | PASS |
| Missing historical data | stage 2 short history and duplicate timestamps; ML insufficient data | PASS |
| Cost calculations | stage 6 statutory buy/sell > 0 and schedule effective date; omitted-cost failure; stress monotonic | PASS |
| Capital restrictions / position limits | stage 12 owner capital, risk approval and order notional limit tests | PASS |
| Multi-strategy exposure | not added in Phase 3 (no new capital authority); existing central risk/portfolio tests remain in the 546-test suite | NOT APPLICABLE / existing |
| Risk rejection | stage 12 rejects orders without `risk_approved` or above owner capital; existing risk tests pass | PASS |
| Paper-trading order lifecycle | stage 12 complete-records pass; status history, fills, rejection reasons required; broker-live-permission failure | PASS |
| Feed disconnection / stale data | stage 12 `stale_feed_monitoring` + unhandled stale event failure | PASS |
| Agent disagreement | stage 13 dissenting vote recorded in warnings/metrics | PASS |
| Committee rejection | stage 13 committee recommendation REJECT → FAILED → final `REJECTED` | PASS |
| Audit-record completeness | baseline audit has every stage event + FINAL_DECISION; stage 12 completeness; TS audit assertion | PASS |
| ML reproducibility | real sklearn run and deterministic rerun test; TS engine rerun identical hashes/statuses | PASS |
| ML leakage / calibration / baseline / no self-approval | `test_ml_validation_pass_path_and_no_self_approval`, poor calibration, no-edge, reproducibility, insufficient-data, real sklearn tests | PASS |
| Indicator formulas / warm-up / missing data | `test_indicator_audit_covers_core_indicators_and_never_claims_profit` | PASS (core 9 indicators only) |
| Property-style checks | 400 randomised decision combinations (`test_final_decision_property_invariants`) and threshold monotonicity | PASS |
| Frontend stage display | static UI checks: statuses, sections, drill-down, no live control, mounted in Pipeline Center | PASS (static); visual not viewed |
| No live trading / security boundary | TS static checks + Python package scan: no broker/live/DB/network code; output validator fails closed on live claim | PASS |
| Revalidation invalidation | TS trigger matrix (10 triggers), service static checks for STALE + no mutation, Python snapshot changes | PASS (logic/static); DB persistence not exercised through live API |

## 3. Not tested / limits

- No live API call against a running Next.js server in this phase (memory constraints); route compiles and typechecks, engine runs separately.
- No browser screenshot or click-through of the dashboard.
- No genuine verified EOD dataset or independent reviewer available. Paper/qualification success paths use test doubles for verified data and paper records; the end-to-end preset ends at `INSUFFICIENT_EVIDENCE`.
- Stage 10 comparison evidence for the synthetic preset does not exist, so a real preset run stops at Stage 10 by design.
- NautilusTrader comparison remains RC and simulation-only.
