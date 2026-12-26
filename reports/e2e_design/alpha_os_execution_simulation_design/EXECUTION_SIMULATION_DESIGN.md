# Execution Simulation Design — HftBacktest-inspired, Native Alpha OS

Date: 2026-12-26.
Base: `feature/alpha-os-futuristic-frontend` at `43fd2a6`, tracking `release/github-publication`.

## Decision

Study HftBacktest's documented execution simulation concepts, then independently implement the useful parts inside Alpha OS.

Do not:
- clone HftBacktest
- add it as a submodule
- vendor or copy source
- install the hftbacktest package
- add an external runtime dependency on it
- replace the existing backtester

## Existing audit highlights

Already verified this session:
- Native backtester: `engine/alpha/backtest.py` + `src/app/api/backtest/route.ts`.
- Indicators: `engine/alpha/indicators.py`.
- Order lifecycle: `src/lib/paper-orders.ts`.
- Capital enforcement: `src/lib/capital/ledger.ts`.
- SMC: `engine/alpha/smc.py`.

Still needed for execution simulation:
- Tick/trade event models and replay storage.
- Order-book snapshot and incremental update models.
- Simulation configuration and results storage.
- New backend APIs and Strategy Lab UI surfaces.

## Scope decision for the first slice

Start with a constrained, honest, CPU-first design:

1. Event-driven market engine skeleton with typed event enums and deterministic chronological processing.
2. Level-1 order book only for the first implementation: best bid, best ask, spread, mid-price.
3. A small matching simulator for market and marketable limit orders with explicit partial-fill and rejection support.
4. Synthetic test fixtures only, clearly labeled synthetic.
5. No Level-3 order tracking until real order-level data exists.

Defer:
- Level-2 depth.
- Level-3 order tracking.
- Queue-position estimation.
- Latency/slippage modeling with many scenarios.
- Full historical replay UI.

## Data fidelity ladder

The system must label what it can and cannot do:
- TRADE_ONLY
- LEVEL_1
- LEVEL_2
- LEVEL_3
- UNKNOWN

Rule: never fabricate Level-3 from Level-2 or tick-only data.

## Risk integration

All simulation uses the central risk model:
- ₹1,000 owner-level capital constitution is not bypassed.
- Paper-only defaults preserved.
- Live execution stays disabled.

A successful backtest is research, not authorization.

## First vertical slice

1. New engine module under `engine/alpha/execution_simulation/`.
2. Typed market events.
3. Level-1 book reconstruction from trades/bids/asks.
4. Simulation config DTO.
5. Synthetic tests with deterministic seeds.
6. API and DB models after module is stable.

## Testing plan

- Synthetic event-ordering tests.
- Order-book reconstruction tests.
- Order lifecycle state-transition tests.
- Partial fill tests.
- Risk-block tests.
- Deterministic seed tests.

No real proprietary tick data will be invented for these tests.

## Outputs for this thread

- This design document.
- A gap-analysis note listing existing vs missing components.
- A task list for Phase 1 audit and Phase 2 event engine skeleton.

## Open questions to answer before coding

1. Which Prisma models, if any, do we reuse for event datasets and replay sessions?
2. Do we add a new API tree under `/api/execution-simulation` or extend the existing backtest API?
3. Will heavy jobs run synchronously with timeouts, or as background jobs?
4. Which Strategy Lab view hosts execution simulation first?
5. What synthetic instrument and tick fixture should we use for the first tests?
