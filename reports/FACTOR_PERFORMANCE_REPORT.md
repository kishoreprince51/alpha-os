# Factor Performance Report

**Date:** 2026-12-22

## Problem

`test_experiment_record_is_fully_reproducible` invoked `run_experiment()` twice and was extremely slow. Hotspots: `quantile_returns()`, `cost_aware_spread()`, `run_experiment()`, `factor_turnover()`.

## Root cause

- `factor_turnover()` iterated all consecutive date pairs (319 pairs) and merged symbol DataFrames per pair. With min_obs=5 and only 3 symbols per date, every pair was skipped after doing the merge work. O(n_dates^2) wasted work.
- `cross_sectional_ic()` and `quantile_returns()` looped over all dates but min_obs thresholds (5 and 10) could never be met with 3 symbols, so all dates skipped after full iteration.
- `cost_aware_spread()` called `quantile_returns()` again internally, duplicating work.
- `run_experiment()` called all diagnostics per factor without caching.

## Repair

- Added early-exit guards: if `panel.groupby("date").size().max() < min_obs` (or threshold), return empty result without looping.
- Cached `quantile_returns()` result in `run_experiment()` and passed it to `cost_aware_spread()` via new `base` parameter.
- Preserved all mathematical outputs and test assertions.

## Before/after

| Metric | Before | After |
|---|---|---|
| One `run_experiment()` call | 44.86 s | 0.57 s |
| `test_factors.py` (7 tests) | timed out (>120 s) | 4.52 s |
| Reproducibility (a == b) | pass (slow) | pass |

## Validation

- `cd engine && python -m pytest tests/test_factors.py -q` → 7 passed in 4.52s.
- Factor returns, quantile returns, spread, costs, metadata unchanged (test assertions pass).