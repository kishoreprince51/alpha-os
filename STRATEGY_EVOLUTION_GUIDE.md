# STRATEGY_EVOLUTION_GUIDE.md

Audit date: 2026-12-18.

## Principle

Do not build a competing optimization engine. Reuse QuantDinger Factor Lab / Strategy Evolution where available and existing Alpha OS experiments. Only implement missing pieces.

## Available now in Alpha OS

- Single-variable experiments: `engine/alpha/learning/experiments.py` (STRATEGY_FILTER, STOP_METHOD, EXIT_RULE, SIZING) with paired bootstrap, pre-declared verdict rules, and no strategy-change authority.
- Strategy variants and registry: `engine/alpha/strategy_registry.py` `adapt()` records parent strategy ID, changes, research hypothesis, and a version history. Original source is never overwritten.
- Robustness: `engine/alpha/robustness.py`, `reports/BACKTEST_VERDICT_REMEDIATION.md`.
- Tournament: `scripts/strategy_tournament.py`.

## Required fitness evaluation

Net profit after costs, max drawdown, Sharpe, Sortino, profit factor, expectancy, turnover, trade count, stability across periods, out-of-sample performance, cost sensitivity, regime robustness, correlation to existing strategies, capacity/liquidity.

## Multi-testing controls

Prefer PBO, Deflated Sharpe, false-discovery controls and block-bootstrap Monte Carlo (QuantDinger diagnostics when integrated; otherwise existing bootstrap in experiments). A better in-sample score alone never approves a strategy.

## Experiment reproducibility

Every variant stores: parent strategy ID, parameter changes, changed entry/exit, new indicator combinations, experiment ID, research hypothesis, validation report. Experiments are seeded and deterministic.

## State

- Optimization reuse from QuantDinger: NOT INTEGRATED (repo not cloned).
- Native single-variable experiments: IMPLEMENTED.
- Variant tracking: IMPLEMENTED (registry.adapt).
