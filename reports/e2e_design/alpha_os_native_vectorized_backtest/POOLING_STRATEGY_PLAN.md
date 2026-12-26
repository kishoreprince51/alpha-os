# Thread Pool Design Meeting — 2026-12-26

Attendees: Engineering lead, Python runtime owner, Next.js frontend owner, test owner.
Topic: Add an Alpha OS native vectorized backtesting subsystem without introducing VectorBT.

## Objective

Design the smallest native vectorized research engine that fits inside `engine/alpha/` and `src/app/api/`, reuses existing Alpha OS indicators where correct, and remains a separate research path from the existing standard backtester.

Decision today: Do not clone, submodule, vendor, or install VectorBT. Keep the implementation original and native.

## Scope for this meeting

1. Core module locations.
2. Computation model: pandas-heavy vs NumPy-heavy, chunking, reuse of intermediate results.
3. Portfolio simulation boundary: reuse existing `paper-orders` and `capital` logic vs a new lightweight simulation.
4. Persistence: new DB models or reuse existing backtest tables.
5. API design and background/async strategy for heavy jobs.
6. Frontend integration surface in Strategy Lab.
7. Risk integration: how the ₹1,000 owner constitution and live-execution guard interact with research.
8. First vertical slice and measurement plan.

## Principles

- Original Alpha OS implementation.
- Optional NumPy/pandas only if justified by the existing stack.
- Bounded memory and CPU-first on constrained Windows hardware.
- Research only: a good backtest never authorizes live orders.
- Honest cost model for Indian instruments; distinguish historical assumptions from verified current rates.
- No look-ahead, no data leakage, no survivorship bias.

## Questions to resolve

1. Should the vectorized engine live in a new `engine/alpha/vectorbt_like/` subtree, or in `engine/alpha/backtest/` with a new `vectorized` module?
2. How much of existing `engine/alpha/indicators.py` do we reuse directly, and what needs vectorized rewrites?
3. Do we store vectorized experiments in new Prisma models, or extend `BacktestRun`?
4. Will the API run heavy jobs synchronously with timeouts, or as out-of-process/background jobs?
5. Which frontend page owns the vectorized backtest UI: existing `/lab` or a new `/lab/vectorized` route?

## Constraints mentioned

- Windows-first local hardware.
- Keep live trading disabled by default.
- Owner-level capital limit must be considered in risk integration.
- Need a reproducible benchmark against the existing native backtester on identical data and assumptions.

## Next step

Agree on the module boundaries and first vertical slice, then implement Phase 1 gap analysis and a small native vectorized indicator + signal + single-symbol backtest path with tests.