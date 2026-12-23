# STRATEGY_REGISTRY_DESIGN.md

Audit date: 2026-12-18.

## Implementation

- Unified registry: `engine/alpha/strategy_registry.py` (`StrategyRegistry`).
- QuantDinger adapter: `engine/alpha/quantdinger_adapter.py` (`inventory`, `register_strategies`, `adapt_strategy_to_india`).

## Registered strategy fields

strategy_id, name, family (18 allowed families), source_repository, source_url, author, commit_sha, license, attribution_requirements, target_market (NSE/BSE/NSE_FNO/CRYPTO_PERP/OTHER), asset_class, timeframe, supported_timeframes, indicator_dependencies, entry/exit conditions, stop-loss rules, position sizing, strategy_parameters, source_code_location, converted_code_location, compiler_status, backtest_status, walk_forward_status, ml_status, paper_status, live_approval_status, risk_level, version_history, signal_signature.

## QuantDinger import result

- 205 strategies discovered from `vendor/quantdinger/library/strategies`.
- Registered as `QD-STRAT-001` … `QD-STRAT-205` in state `DISCOVERED`.
- All 205 carry `target_market=CRYPTO_PERP`, `original_market=CRYPTO_PERP`, `needs_india_adaptation=true`, `license=Apache-2.0`, pinned commit SHA.
- Family mapping from upstream `strategy_family` to Alpha OS families; original family preserved in `raw_family`.
- Parameters parsed from `# @param` lines (name/type/default/range/values).
- No source code was executed; files are only read as text.

## Lifecycle

`DISCOVERED → LICENSE_VERIFIED → IMPORTED → NORMALIZED → COMPILED → BACKTESTED → WALK_FORWARD_VALIDATED → ML_EVALUATED → PAPER_TESTED → APPROVED_FOR_REVIEW` (+ REJECTED). Illegal skips are refused. Live eligibility is separate and disabled by default.

## Adaptation

`adapt_strategy_to_india()` creates a separate adapted version and preserves an immutable original snapshot. Original is never overwritten.

## Tests

`engine/tests/test_quantdinger_adapter.py` — 7/7 passed (counts, params, chart-only, idempotent registration, adaptation preservation).
