# PHASE_2A_BASELINE_AUDIT.md — Alpha OS baseline before NautilusTrader PoC

Date: 2026-12-20
Scope: inspection only; no production code changed.

## Environment
- OS: Windows (Git Bash); WSL2 Ubuntu 26.04 exists.
- Host: AMD Ryzen 5 3550H, 8 logical CPUs; 5.9 GB RAM total, ~0.3 GB free at audit time.
- Disk: D: 322 GB free.
- Python 3.11.9 is the production engine interpreter (`engine/`). Pytest in system Python fails collection with `ModuleNotFoundError: pandas` (pre-existing environment dependency gap, unrelated to Phase 2A).
- Git: folder is inside a parent git work tree; working tree had untracked `./` and sibling folders before changes. No commits made.
- Docker CLI: not found. WSL2 Ubuntu available (Python 3.14.4, 2.78 GiB RAM, 954 GB disk).

## Existing components and responsibilities
- Python deterministic kernel `engine/alpha/`: backtest.py, backtest_portfolio.py, paper.py, orders.py, risk.py, portfolio.py, robustness.py, india_market.py, fno.py, regime.py, indicators.py, mcp_registry.py, strategy_registry.py, learning/*.
- TypeScript app `src/lib/`: market-data (mcp-client.ts, mcp.ts, adapters/nse-mcp.ts, registry.ts, config.ts, workflows.ts), capital/ledger.ts, ledger.ts, paper.ts, paper-accounts.ts, paper-orders.ts, risklib.ts, backtest/verdict.ts, pipeline/research.ts, skills, office, orchestrator.
- Prisma `prisma/schema.prisma`: Instrument, PriceBar, MarketQuote, MarketDataIngest, MarketDataQualityReport, MarketDataQuarantine, FnoContract, PaperAccount/Order/Position/Trade, BacktestRun, RiskConfig, RiskEvent, CapitalChangeLog, AuditLog, PipelineRun/PipelineStage, EvidenceRecord, StrategyRegistry, IndicatorRegistry, OwnerApproval, Owner, MarketDataSource/FeedEvent, etc.

## Existing interfaces
- Universal market-data MCP facade: `src/lib/market-data/mcp.ts` + `src/app/api/mcp/market-data/route.ts`.
- NSE MCP client (Streamable HTTP) with two servers, tool discovery and session reuse: `src/lib/market-data/mcp-client.ts`.
- Alpha engine API: `engine/api.py`; services reached through `src/lib/engine.ts`.
- Paper trading and ledger models already in Prisma; single owner authority via `Owner` and `OwnerApproval`.

## Existing pipeline stages (as implemented)
- `RESEARCH_PIPELINE` in `src/lib/pipeline/research.ts` and `PipelineRun`/`PipelineStage` tables: DISCOVER → EVIDENCE → RESEARCH → VALIDATE → REGISTER.
- Backtest decision classification in `src/lib/backtest/verdict.ts` (absolute return, benchmark, expectancy, OOS stability; never returns EDGE on relative outperformance alone).
- Engine backtest has train/test, walk-forward folds, realistic costs, partial fills, next-open execution (see `engine/alpha/backtest.py` docstring).
- Robustness Lab: Monte Carlo reshuffle, bootstrap, parameter sensitivity (`engine/alpha/robustness.py`).
- No single 13-stage strategy validation pipeline exists as one object. Mapping and gaps are in `STRATEGY_VALIDATION_13_STAGE_MAPPING.md`.

## Existing tests
- Python unit tests: 29 files under `engine/tests/` (backtest, costs golden, risk, robustness, leakage, orders, paper, portfolio, mcp_registry, etc.).
- TS acceptance tests in `scripts/` (e.g., api_test.mjs, test_backtest_verdict.ts).
- System Python 3.11 lacks pandas/numpy in this machine image, so the engine pytest suite does not run here (collection errors). This is recorded as a pre-existing environment limitation, not a new defect.

## Existing known limitations
- No 13-stage unified validation state machine.
- No independent options-portfolio backtest engine; options chain is simulated/mock-labelled.
- No verified NSE broker live adapter; live trading disabled in code.
- NSE MCP data is informational/delayed/EOD only.
- NautilusTrader is not integrated in production, and Alpha OS has no Python 3.13 runtime in its main process.

## Protected code (not modified)
Python 3.11 kernel, Prisma trading models, OMS, ledger, risk manager, live-trading permissions, NSE MCP gateway.
