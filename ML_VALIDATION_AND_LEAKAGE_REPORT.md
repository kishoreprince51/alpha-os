# ML VALIDATION AND LEAKAGE REPORT — Phase 3

Date: 2026-12-21. Modules: `engine/alpha/strategy_validation/ml_validation.py`, `engine/alpha/quant.py`, `alpha_strategy_intelligence/{validation,registry}.py`. **No model was promoted. No model can approve itself. No live trading.**

## 1. Implemented checks (Stage 11)

| Check | What is proved | Evidence |
|---|---|---|
| Feature no-lookahead | Mutating future bars does not change past feature rows | `_no_lookahead_features`; passes on 800-bar fixture run; synthetic future-peek signal is caught by Stage 3/4 tests |
| Target leakage | `label/fwd/target/future_return/forward_return/next_close` are never features | feature-list intersection; monkeypatch test fails the stage |
| Chronological purged split | Train timestamps always precede test; purge/embargo arithmetic reported | `purged_walk_forward` + `quant.walk_forward` (horizon purge + optional embargo) |
| Class balance | Minority rows reported; <10 minority rows fails with `INSUFFICIENT_ML_DATA`/class-imbalance reason | real fixture test |
| Simple baselines | Majority-class baseline accuracy is computed and reported | `quant.walk_forward` |
| Calibration | Expected Calibration Error + decile reliability table | ECE gate default 0.15 |
| Metrics beyond accuracy | precision, recall, F1, ROC-AUC, PR-AUC, Brier, confusion matrix, fold accuracies | per-model summary |
| Generalisation | Walk-forward OOS only; no random shuffle; no test-tuned model | `walk_forward` |
| Reproducibility | Identical data/config run twice must produce identical accuracy/precision/recall/F1/Brier/ECE | `deterministic_reproducible`; flaky-model test fails |
| Model/dataset versioning | `dataset_fingerprint`, feature schema, target definition, train/validation period, hyperparameters, seed, family, model ID hash | `alpha_strategy_intelligence.registry.model_entry` |
| Drift | Fold-accuracy stability is recorded; drift tooling remains manual, no production alerting | metric `fold_stability_std`; warning |
| No self-approval | Registry entries are `EXPERIMENTAL`, require human approval, `automatic_promotion=false` | test asserts all entries EXPERIMENTAL |
| Economic significance | Explicitly **not** established by ML metrics; costs/risk must be proved by backtest and paper stages | `net_performance_after_costs_established: false` |

## 2. Test evidence

- `test_ml_validation_pass_path_and_no_self_approval`: deterministic fake evidence → PASSED; all required check names present; registry entries EXPERIMENTAL.
- `test_ml_validation_rejects_poor_calibration_and_no_edge`: ECE 0.30 fails; edge below 0.02 fails.
- `test_ml_validation_reproducibility_detects_mismatch`: different second-run accuracy → FAILED.
- `test_ml_validation_insufficient_data_blocked`: short history → BLOCKED.
- `test_ml_validation_real_sklearn_run`: real sklearn walk-forward on 800 fixture bars executes; all leakage checks pass; status may be PASSED or FAILED depending on model edge (recorded honestly); automatic promotion stays false.
- `test_stage11_non_ml_skips_and_ml_routes_to_validation`: rule strategies record `NOT_ML_BASED`; ML strategies route to the independent validator.
- Full engine suite: **546 passed**; Phase 3 TS suite: **88 passed**.

## 3. Results on the synthetic fixture

- No production ML model exists for the fixture strategy; the baseline strategy is rule-based (`uses_ml=false`), so a real preset run stops before any ML claim (Stage 10 review or earlier).
- The direct ML validation exercise on 800 bars verifies the machinery, not a tradeable edge. Model outputs are not used to approve paper or live trading.
- There is no paper-trading or ML evidence for a genuine model. ML quality status: **machinery TESTED; model quality UNPROVEN**.

## 4. Limitations

- Fixture data is synthetic; models trained on it prove pipeline behaviour only.
- HMM regime models and some QuantDinger indicators remain optional/not installed; not claimed.
- Drift monitoring is recorded in metadata and fold stability, not an automated production alert.
- No independent ML reviewer exists in this environment; Stage 13 requires an independent role before any qualification.
- ML agents cannot override failed gates; Stage 13 blocks on earlier failures regardless of model metrics.
