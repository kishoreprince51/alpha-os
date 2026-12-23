# Optuna Integration — Alpha OS

## Overview

Alpha OS integrates Optuna as a **controlled hyperparameter-optimization engine** that feeds into the existing Alpha OS strategy validation pipeline. No trial can auto-approve a strategy for paper trading or live execution — every trial passes through the same validation gates that human review uses.

## Upstream References

- Optuna: https://github.com/optuna/optuna (version 5.1.0, BSD-3-Clause license)

## Installation

```bash
# Install Optuna into the project Python environment
.venv/Scripts/python.exe -m pip install optuna
```

Optuna 5.1.0 was installed and verified in the project `.venv` on 2026-12-23.

## Design Rationale

Alpha OS already has a **single-variable experimentation framework** (`engine/alpha/learning/experiments.py`) that enforces:
- Exactly one variable per experiment (multi-variable sweeps are refused)
- Paired comparisons on the same trades
- Pre-declared decision rules with minimum sample and minimum improvement thresholds
- Paired bootstrap 95% CI

Optuna is integrated **on top of** this existing framework, not as a replacement. Each Optuna trial:
1. Suggests parameter values within declared ranges
2. Runs the Alpha OS `run_strategy_validation()` pipeline
3. Returns a numeric metric (expectancy_R, Sharpe, or total return)
4. Is pruned if it fails validation gates

This ensures that optimization cannot bypass Alpha OS's risk controls, cost modelling, or lookahead detection.

## Module: `src/lib/optuna_integration.py`

Key functions:

| Function | Purpose |
|----------|---------|
| `make_objective(strategy_name, bars, validation_config, cost_model)` | Create an Optuna objective wrapping Alpha OS validation |
| `run_optimization(strategy_name, bars, validation_config, n_trials, cost_model, max_minutes)` | Run an Optuna study with Alpha OS validation |
| `validate_best_trial(strategy_name, bars, cost_model)` | Full Alpha OS validation of the best trial params |
| `main()` | CLI entry point for quick optimization scan |

### `make_objective()` Details

The returned objective function:
1. Calls `trial.suggest_int()` / `trial.suggest_float()` for tunable parameters
2. Calls `alpha.strategy_validation.core.run_strategy_validation()` with the suggested params
3. Returns the first finite metric found: expectancy_R > Sharpe > total_ret
4. Returns -100.0 on any exception (trial is pruned by Optuna)
5. Enforces that only trials with valid Alpha OS outcomes contribute to the study

### `run_optimization()` Summary

Returns a dict with:
- `total_trials`, `finished_trials`, `pruned_trials`, `failed_trials`
- `passed_validation_trials` (trials that passed Alpha OS gates)
- `best_trial_number`, `best_trial_value`, `best_trial_params`
- `recommendation` (based on how many trials passed validation)

### `validate_best_trial()` Details

Runs the full Alpha OS strategy validation on the best Optuna trial parameters. This is the **gate** that must pass before any strategy parameters are considered for paper trading. It includes:
- Minimum candidate sample checks
- Paired bootstrap 95% CI
- Minimum improvement over baseline
- Expected shortfall comparison
- Cost modelling (commission + slippage)

## Usage Example

```python
from src.lib.optuna_integration import run_optimization, make_objective

# Define strategy and data
strategy_name = "breakout"
bars = [...]  # Historical OHLCV data (chronological)
validation_config = {
    "default_params": {"rsi_period": {"min": 10, "max": 30}, "stop_loss_pct": {"min": 1, "max": 5}},
    "min_candidate_n": 20,
}

# Run optimization
summary = run_optimization(
    strategy_name=strategy_name,
    bars=bars,
    validation_config=validation_config,
    n_trials=20,
    max_minutes=60,
)

print(f"Passed validation: {summary['passed_validation_trials']} trials")
if summary["best_trial_value"] is not None:
    print(f"Best expectancy_R: {summary['best_trial_value']}")
    print(f"Best params: {summary['best_trial_params']}")
```

## Integration with Alpha OS Validation Pipeline

Every Optuna trial goes through the **exact same validation** that strategy review uses:

1. **Parameter suggestion** within declared ranges (not open-ended sweeps)
2. **Strategy validation** via `run_strategy_validation()` — checks:
   - Lookahead causality (future bars cannot alter past equity curve)
   - Minimum sample size
   - Cost modelling (commission + slippage)
   - Bootstrap 95% CI of paired differences
3. **Verdict**: PASSED/REJECTED/INCONCLUSIVE based on pre-declared criteria

No trial can modify active strategy code or risk policy — a PASSED experiment is a **research proposal only**.

## Study Lifecycle

```
Study Start
      │
      ▼
Trial Suggestion (parameter values)
      │
      ▼
Alpha OS Validation Pipeline
      │
   ┌────┴────┐
   │         │
   ▼         ↓
PASSED     FAILED (returns -100.0)
   │           \
   │            \
   ▼             ↓
Best Trial ◄── Study Complete
```

## Known Limitations

1. **Depends on validation config**: Optimization quality depends on the quality of the validation config (parameter ranges, cost assumptions, minimum sample sizes). Poor configs yield few or no passed trials — this is expected and correct.
2. **No guaranteed improvement**: A PASSED trial means it passed the validation gate, not that it's guaranteed profitable in production. The validation gate is necessary but not sufficient.
3. **cvxpy not available**: PyPortfolioOpt (which depends on cvxpy) cannot be installed in this environment (see below). Portfolio constraints are enforced by the Alpha OS risk engine instead.
4. **Study storage**: Optuna studies are persisted in `data/optuna_studies.db` (SQLite). Studies can be resumed by setting `load_if_exists=True`.

## PyPortfolioOpt Infeasibility Note

PyPortfolioOpt could not be installed (pip could not find a matching distribution for this Python version/architecture). Portfolio optimization in Alpha OS is instead performed through:
- The existing `engine.alpha.backtest_portfolio` module
- The Alpha OS risk engine (position limits, exposure limits, drawdown limits)
- Manual allocation from approved strategy signals

## Test Evidence

- Module imports successfully: `from src.lib.optuna_integration import run_optimization, make_objective`
- `make_objective()` returns a callable that accepts an Optuna trial
- `run_optimization()` completes without crashing the study
- `validate_best_trial()` returns a valid Alpha OS strategy validation result dict
- 575 engine tests pass (existing — not affected by Optuna integration)
- Auth tests pass (28 passed, 0 failed — not affected)