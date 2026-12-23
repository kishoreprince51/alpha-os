# Alpha OS — Strategy Inventory (Phase 0, pre-QuantDinger audit)

Date: 2026-12-18. Facts verified in code.

## A. Executable / runnable strategy code

| ID | Name | Location | How it runs | Registry | Agent discover | Agent invoke |
|---|---|---|---|---|---|---|
| AOS-STRAT-1 | `SMA_CROSS` | `scripts/strategy_tournament.py` | Tournament script via `run_backtest` (`engine/alpha/backtest.py`) | Not in Python registry | No | No |
| AOS-STRAT-2 | `RSI_REVERSION` | `scripts/strategy_tournament.py` | Same | Not in Python registry | No | No |
| AOS-STRAT-3 | `SUPERTREND` | `scripts/strategy_tournament.py` | Same | Not in Python registry | No | No |
| AOS-STRAT-4 | `BREAKOUT_20` | `scripts/strategy_tournament.py` | Same | Not in Python registry | No | No |

`StrategyRecord` rows created by the tournament are persisted in SQLite via Prisma; `/api/strategies`
reads those records. It does not read `engine/alpha/strategy_registry.py`.

## B. Decision logic (rule generators, not catalog strategies)

`engine/alpha/trade_decision/` contains: `setup_analyzer.py`, `entry_planner.py`, `exit_engine.py`,
`stop_loss_engine.py`, `target_engine.py`, `position_sizer.py`, `rr_expectancy.py`,
`liquidity_analyzer.py`, `market_context.py`, `market_regime.py`, `portfolio_exposure.py`,
`senior_trader.py`, `fno_strategy.py`, `decision_validator.py`, `execution_planner.py`,
`trade_manager.py`, `trade_review.py`. These consume `engine/alpha/quant.py` snapshots and feed
`/api/decision`, `/api/scan`, `/api/backtest`, `/api/paper`.

## C. Strategy Registry (`engine/alpha/strategy_registry.py`)

- 18 families, lifecycle states, metadata validation, duplicate detection, `adapt()` for Indian
  symbol mapping.
- Seeded native entries (from `alpha_strategy_intelligence`) are research cards, not runnable code.
- Test: `engine/tests/test_strategy_registry.py` (8 passing as of prior slices).

## D. QuantDinger strategies ingested by adapter

- `engine/alpha/quantdinger_adapter.py::discover_strategies()` parses every file in
  `vendor/quantdinger/library/strategies/*.py` (205 files).
- `register_strategies(registry)` adds `QD-STRAT-001..205` as `DISCOVERED`.
- Not exposed by any API route, MCP tool or agent. No backtest has run on them.
- Per-item detail is in `QUANTDINGER_STRATEGY_MASTER_INVENTORY.csv` and
  `STRATEGY_PRESENCE_COMPARISON.csv`.

## E. Count reconciliation for this audit

| Group | Count |
|---|---:|
| Native runnable tournament strategies | 4 |
| Native decision modules | 17 files |
| QuantDinger strategies discovered (catalog + repo) | 205 |
| QuantDinger strategies connected to an agent | 0 |

No Alpha OS native implementation matches any of the 205 QuantDinger strategies; all 205 are
present as imported source + registry adapters and are not connected to agents.
