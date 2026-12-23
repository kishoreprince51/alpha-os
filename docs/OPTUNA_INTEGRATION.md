# Optuna Integration — Alpha OS

Status (2026-12-23): **rewritten and verified.** Module: `src/lib/optuna_integration.py`.
Tests: `engine/tests/test_optuna_integration.py` (12 tests).

Optuna is a controlled hyperparameter search that proposes research candidates.
It cannot activate a strategy, change risk limits, place orders, or approve
anything.

## Dependencies

- `optuna>=4.0` in `engine/requirements.txt` (installed in `.venv`).

## What changed in the rewrite

| Previous behaviour | Current behaviour |
|--------------------|-------------------|
| Returned `-100.0` on exceptions, which looked like a valid completed score | Exceptions are recorded in `trial.user_attrs` (`error`, `error_type`) and the trial ends in `FAIL`; validation-gate failures end in `PRUNED` (`TrialPruned`) with `prune_reason` |
| No real dataset checks | `validate_dataset` rejects missing metadata, `MOCK` / `UNVERIFIED` / `TEST_ONLY` data, short series, unsorted timestamps, duplicates, and bad OHLCV rows |
| Open parameter space | `validate_param_space` bounds every tuned parameter to strategy safety ranges; unknown parameters are rejected |
| Same data used for search and validation | `chronological_split` builds train / validation / test segments with an embargo; the optimizer sees only the fit window; the held-out segment is never used in the objective |
| No independent gate | `validate_best_trial` runs the full independent Alpha OS strategy validation on the best candidate using the untouched holdout |
| No provenance | Summary records engine/strategy version, seed, parameter space, config, dataset fingerprint, split sizes, storage path and timestamp |
| No failure disclosure | Summary contains explicit counts: `complete_trials`, `pruned_trials`, `failed_trials`, `passed_validation_trials`; `recommendation` never claims approval |

## Safety invariants (recorded in every summary)

- `automatic_promotion: false`
- `live_trading_authorized: false`
- `risk_limits_changed: false`
- `orders_placed: false`
- `requires_owner_review: true`

## Flow

1. Load real bars (`load_bars_csv` + metadata, or `load_bars_from_duckdb` for
   stored real bars) — the CLI requires `--csv` or `--symbol`; there is no
   synthetic fallback.
2. Validate the dataset and parameter space.
3. Split chronologically into fit (train + validation) and holdout with an
   embargo. `fixed_params` (e.g. `allow_short`) are never tuned.
4. Run a seeded TPE study (`TPESampler(seed=...)`) with SQLite persistence and
   resume support. Each trial builds the strategy, runs the Alpha OS strategy
   validation, and scores only finite `net_return_pct` values.
5. Validation-gate failures prune the trial with a reason; exceptions fail the
   trial with the error type/message stored.
6. Run independent validation of the best trial on the untouched holdout.
7. Write **overfitting diagnostics**: number of trials, multiplicity disclosure
   (every trial is another test on the same data), holdout metric when
   reported, `selection_minus_holdout_gap_pct`, and a degradation flag.

## Usage (CLI)

```bash
.venv/Scripts/python.exe src/lib/optuna_integration.py \
  --csv experiments/validation/fixtures/test_only_regime_daily.csv \
  --strategy breakout --n-trials 5 --output data/optuna_summary.json
```

The bundled CSV fixture is labelled `TEST_ONLY`; it is used only by the test
suite, not as a production dataset.

## Test evidence

`engine/tests/test_optuna_integration.py` (12 tests, passed with the DuckDB
suite: **23 passed**; full-suite result is in
`docs/audit/FINAL_TEST_AND_COVERAGE_REPORT.md`):

- invalid / missing / MOCK / UNVERIFIED datasets rejected
- parameter bounds enforced
- failed trials recorded as `FAIL` with error info (no `-100.0` score)
- pruned trials carry a `prune_reason`
- study persistence and resume on SQLite
- deterministic seed behaviour
- chronological split with embargo; holdout excluded from objective
- holdout validation of best trial
- summary safety flags false and `requires_owner_review: true`
- overfitting diagnostics present

## Limitations

- There is no HTTP endpoint or UI for Optuna yet; it is a Python module/CLI.
- The search is CPU-bound and can take minutes; tests use a small fixture.
- A passed validation is a research candidate only. Owner review is required.
- PyPortfolioOpt is still unavailable in this environment (`cvxpy`); see
  `docs/PORTFOLIO_OPTIMIZATION.md`.
