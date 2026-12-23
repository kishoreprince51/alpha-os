# STRATEGY_DRIFT_REPORT.md

Audit date: 2026-12-18.

## Drift capability

- Model drift: `engine/alpha/learning/registry.py` `drift()` — feature PSI (watch 0.1, drift 0.25) and primary-metric degradation → STABLE / WATCH / DRIFT with explicit action.
- Bridge: `alpha_strategy_intelligence/registry.py` `drift()`.
- Strategy performance drift across regimes: `regime.strategy_regime_performance` with minimum sample.

## Current drift findings

No production model or imported strategy was evaluated this cycle, so no drift conclusion is published. Reporting a drift status without data would be fabrication.

## Monitoring plan

On each retraining/evaluation cycle: store reference feature distributions + metrics; compare recent window; WATCH → schedule retraining review; DRIFT → open retraining review while champion stays until a validated challenger passes the gate. Retraining is explicit, reproducible and auditable.

## Status

Drift method: IMPLEMENTED (existing kernel), TESTED there. Live drift report: PENDING data.
