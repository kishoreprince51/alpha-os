# STRATEGY VALIDATION — 13-STAGE IMPLEMENTATION

Date: 2026-12-21. **RESEARCH / PAPER QUALIFICATION ONLY. Live trading is never authorised by this pipeline.**

## 1. Architecture

```
Owner (UI / API) → ownerGuard → src/app/api/validation/strategy/route.ts
  → src/lib/validation/request-validator.ts (fields, floors, forbidden live keys)
  → src/lib/validation/runner.ts (isolated venv Python, JSON stdin/stdout, output shape fail-closed)
  → engine/alpha/strategy_validation/pipeline.py  (deterministic 13-stage orchestrator)
       core.py          stages 1–6
       robustness_ml.py stages 7–11
       ml_validation.py stage 11 ML evidence
       qualification.py stages 12–13 + final decision precedence
       indicators_audit.py indicator/combination evidence
  → src/lib/validation/service.ts (PipelineRun/PipelineStage/EvidenceRecord/ResearchExperiment/AuditLog)
  → src/lib/validation/revalidation.ts (material-change triggers, stale evidence)
  → src/components/validation/strategy-validation-dashboard.tsx (mounted in Pipeline Center)
```

No new agent role, DB model, ledger, OMS, risk engine or paper system was created.

## 2. Stage implementation and mandatory criteria

Statuses: `NOT_STARTED`, `RUNNING`, `PASSED`, `FAILED`, `BLOCKED`, `REQUIRES_REVIEW`. Only `PASSED` counts as a pass. A failed/blocked/review stage before 12 blocks all later stages in the orchestrator; Stage 12 requires 1–11 PASSED; Stage 13 requires Stage 12 PASSED.

| # | Stage (key preserved) | Code | Explicit criteria (examples) |
|---|---|---|---|
| 1 | Strategy Definition `STRATEGY_DEFINITION` | `core.stage_1_strategy_definition` | all required fields non-empty/meaningful; pinned version; supported engine strategy and 1D timeframe; indicators, sizing, stop-loss, risk rules declared |
| 2 | Source and Data Verification `SOURCE_AND_DATA_VERIFICATION` | `core.stage_2_data_verification` | provider/exchange/instrument/period/licence/provenance present; known classification; ≥250 bars; timestamps valid, strictly increasing, unique; valid OHLC; zero-volume and calendar-gap warnings; instrument mapping; corporate actions for verified equity; MOCK/UNVERIFIED fail; TEST_ONLY passes with warning and `qualification_data_eligible=false` |
| 3 | Strategy Logic Verification `STRATEGY_LOGIC_VERIFICATION` | `core.stage_3_logic_verification` | parameter bounds; indicator values valid (RSI 0–100, ATR>0); sampled signals well formed; repeated signal stable; no conflicting direction; **future-bar mutation must not change past signals**; sizing rule present |
| 4 | Bias and Leakage Detection `BIAS_AND_LEAKAGE_DETECTION` | `core.stage_4_leakage` | backtest equity causality; feature no-lookahead (future bars cannot change past features); no target/label column used as feature; chronological purged splits; timestamp alignment; overlapping-window purge; survivorship check (required when universe selection is declared) |
| 5 | Historical Backtesting `HISTORICAL_BACKTESTING` | `core.stage_5_backtest` | out-of-sample trade sample ≥ `min_trades`; positive net after costs; profit factor ≥ gate; max drawdown ≤ gate; finite/consistent metrics; positive returns alone are not enough |
| 6 | Cost and Execution Modelling `COST_AND_EXECUTION_MODELLING` | `core.stage_6_costs` | statutory schedule applied with effective date; costs non-zero when trades exist; slippage applied when spread > 0; execution assumptions recorded; doubled-spread stress cannot improve net |
| 7 | Robustness and Parameter Sensitivity `ROBUSTNESS_AND_PARAMETER_SENSITIVITY` | `robustness_ml.stage_7_robustness` | ≥ floor trade sample; Monte Carlo ruin probability ≤ limit; bootstrap mean-return CI lower bound > 0; parameter grid (max 3 values/param) must be stable, not fragile |
| 8 | Walk-Forward and Out-of-Sample `WALK_FORWARD_AND_OOS_VALIDATION` | `robustness_ml.stage_8_walk_forward` | chronological train/test; OOS trade sample ≥ gate; OOS net > 0 and profit factor ≥ gate; train/OOS divergence limit; fold stability; parameters pre-committed, never selected on test; unique experiment fingerprint |
| 9 | Market-Regime Testing `MARKET_REGIME_TESTING` | `robustness_ml.stage_9_regimes` | point-in-time vol/trend regime labels (existing ASI detector); published cells need `min_regime_samples`; required regimes (bull/bear/sideways) must have enough samples; any published negative-expectancy required cell fails; untested regimes reported → `REQUIRES_REVIEW`; no data manufacture; conditions not observable on daily OHLC listed |
| 10 | Independent Simulation Comparison `INDEPENDENT_SIMULATION_COMPARISON` | `robustness_ml.stage_10_engine_comparison` | same dataset fingerprint, same strategy/config hash, same initial capital; required metrics present for both engines; execution/ fee/ slippage differences explained; no unexplained discrepancy; approved engine only (NautilusTrader); missing evidence → `REQUIRES_REVIEW` |
| 11 | ML and Prediction Validation `ML_AND_PREDICTION_VALIDATION` | `robustness_ml.stage_11_ml` + `ml_validation.validate_ml` | non-ML strategies pass as `NOT_ML_BASED`; ML: feature/label leakage checks, chronological purged split, class balance, beats majority baseline by `min_ml_edge`, ECE ≤ `max_ece`, reproducible identical rerun, model/dataset versions in registry, all entries EXPERIMENTAL, no self-approval, automatic promotion false |
| 12 | Paper-Trading Qualification `PAPER_TRADING_QUALIFICATION` | `qualification.stage_12_paper_qualification` | stages 1–11 PASSED; pre-registered plan before start with justified minimum days/trades above floors; verified data only; complete signal/order/fill/rejection/stale-feed records; every order risk-approved and inside owner-assigned capital; no broker live permission; expected-vs-simulated slippage within tolerance; positive paper net and drawdown within limit. No records → `REQUIRES_REVIEW` (paper not started) |
| 13 | Final Independent Review `FINAL_INDEPENDENT_REVIEW` | `qualification.stage_13_final_review` | stages 1–12 PASSED; independent reviewer (not author/implementer); all required evidence roles; strengths, weaknesses, unresolved risks, untested conditions, statistical uncertainty, operational limitations reported; no unresolved failed tests; committee votes recorded; committee rejection cannot be bypassed; decision from allowed list |

## 3. Final decision precedence

`qualification.final_decision`:

1. Stage 1, 3 or 4 `FAILED` → `REJECTED`.
2. Stage 12 `FAILED` → `PAPER_TRADING_FAILED`.
3. Stage 13 `FAILED` → mapping of the recorded review decision: `REJECTED` / `PAPER_TRADING_FAILED` / `REQUIRES_REMEDIATION`; otherwise `REQUIRES_REMEDIATION`.
4. Any other failed stage: reason contains `INSUFFICIENT_` → `INSUFFICIENT_EVIDENCE`; else `REQUIRES_REMEDIATION`.
5. All 13 PASSED and review decision `QUALIFIED_FOR_SEPARATE_OWNER_REVIEW` → `QUALIFIED_FOR_SEPARATE_OWNER_REVIEW`.
6. Stages 1–11 PASSED, Stage 12 `REQUIRES_REVIEW` with valid admission → `PAPER_TRADING_ELIGIBLE`.
7. Otherwise `INSUFFICIENT_EVIDENCE`.

Every record carries `live_trading_authorized: false`, `automatic_promotion: false`, `owner_authority_required: true`. Qualification is not live authorisation.

## 4. Gates and floors

Defaults: `min_trades=20`, `min_profit_factor=1.2`, `max_drawdown_pct=30`, `min_regime_samples=10`, `max_ece=0.15`, `min_ml_edge=0.02`, `paper_min_observation_days=60`, `paper_min_trades=20`.
Hard floors (request rejected below them): 10 / 1.0 / 5 / 5 / paper 30 / paper 10. ML CLI accepts a lower `min_regime_samples=5` for TEST_ONLY engine exercise; with the default 10 the synthetic fixture reports BULL/BEAR as untested (honest `REQUIRES_REVIEW`).

## 5. Persistence, evidence and revalidation

- One `PipelineRun` (`kind="STRATEGY_VALIDATION"`) per run with 13 `PipelineStage` rows. DB stage status maps to existing vocabulary (`COMPLETED`/`FAILED`/`SKIPPED`/`PENDING`); the exact Phase 3 status is kept in `detailJson.validation_status`.
- Evidence: one `EvidenceRecord` per stage + one overall record, `sourceType="VALIDATION"`, state `VERIFIED`/`REJECTED`/`UNVERIFIED`, full provenance and fingerprints. A `ResearchExperiment` row records the decision and metrics.
- Revalidation triggers: strategy logic, parameter, indicator, dataset, provider, instrument, execution model, ML model, performance deterioration, data-quality problem.
- On a material change, the previous run's affected evidence is marked `STALE`; old `PipelineRun`/`PipelineStage` rows are **not** mutated. The new record stores `invalidated_previous_run_ids` and trigger notes.
- No write to `StrategyRegistry`, capital ledger, paper orders/accounts, RiskConfig, OMS or broker records.

## 6. Differences from the old mapping document

- Old `STRATEGY_VALIDATION_13_STAGE_MAPPING.md` stage names are preserved.
- The old document implied optional progression; the implementation makes every stage mandatory and blocking.
- The old document did not define numeric gates, data-classification eligibility, revalidation invalidation or fail-closed output validation; those are added here.
- Nautilus comparison (Stage 10) is simulation-only and RC (2.0.0rc11); agreement is not forced.
- No independent human/agent reviewer exists in this environment. Stage 13 pass paths are implemented and tested with review evidence objects; a real run stays `BLOCKED`/`REQUIRES_REVIEW` until an independent reviewer supplies evidence.

## 7. Verification

- `experiments/alpha_engine_venv/Scripts/python.exe -m pytest engine/tests -q` → **546 passed** (includes 48 new Phase 3 tests).
- `bun run scripts/test_strategy_validation.ts` → **88 passed, 0 failed**, including a real engine run: stages 1–9 PASSED, stage 10 `REQUIRES_REVIEW` (no engine evidence), later stages BLOCKED, decision `INSUFFICIENT_EVIDENCE`.
- `bun scripts/test_backtest_verdict.ts` → **32 passed**.
- `bunx tsc --noEmit` → **exit 0**.
- Build status: see `PHASE_3_TEST_REPORT.md`.
