# Alpha OS — Existing Capability Audit (Phase 0)

Date: 2026-12-18. Scope: Alpha OS repository only (no modifications). Evidence is from file
inspection of `engine/`, `src/`, `alpha_indicator_intelligence/`, `alpha_strategy_intelligence/`,
`prisma/schema.prisma`, `package.json`.

## 1. How a strategy or indicator reaches a trading agent today

The only real path from data to a tool call is the read-only MCP registry:

```
Stored OHLCV bars (Prisma / market-data engine)
  -> src/lib/market-data/mcp.ts  MCP_TOOLS.get_indicators
  -> engine/alpha/indicators.py  compute_snapshot()   (fixed built-in set)
  -> engine/alpha/quant.py       indicators + scores
  -> engine/alpha/trade_decision/*  setup, entry, stop, target, size, risk
  -> /api/decision, /api/scan, /api/backtest, /api/paper
  -> UI components under src/components/alpha/
```

Key findings:

- The agent tool catalogue (`toolCatalogue()` in `src/lib/market-data/mcp.ts`) exposes 16
  read-only tools: `get_quote`, `get_ohlc`, `get_historical_data`, `get_indices`,
  `get_market_movers`, `get_market_news`, `get_company_profile`, `get_financial_statements`
  (UNAVAILABLE), `get_corporate_announcements` (RESTRICTED), `get_economic_events`,
  `get_option_chain` (MOCK), `get_market_depth` (UNAVAILABLE), `get_indicators`,
  `compare_data_sources`, `get_data_freshness`, `get_provider_status`.
- **No MCP tool lists, searches, documents, compiles or invokes a strategy.**
- **No MCP tool lists, searches or invokes a strategy-registry entry.** There is no tool for the
  Python `StrategyRegistry` or for QuantDinger strategies/indicators.
- `get_indicators` returns the fixed snapshot from `engine/alpha/indicators.py`
  (`sma, ema, rsi, macd, bollinger, true_range, atr, adx, vwap, supertrend, swing_levels,
  candle_pattern, compute_snapshot, multi_timeframe_confluence`). It does not read
  `alpha_indicator_intelligence/catalog.py`.
- `engine/alpha/quantdinger_adapter.py` can discover and register 205 QuantDinger strategies
  into the in-memory `StrategyRegistry`, but nothing in the API, MCP tools, agents or UI calls
  it or reads the registry. Registered entries are `DISCOVERED` and have no backtest.

## 2. Strategy engine

| Capability | Location | State |
|---|---|---|
| Tournament strategies | `scripts/strategy_tournament.py` (`SMA_CROSS`, `RSI_REVERSION`, `SUPERTREND`, `BREAKOUT_20`) | Working; script/tournament only, not exposed to agents |
| Strategy registry | `engine/alpha/strategy_registry.py` (18 families, lifecycle, duplicate detection, `adapt()`) | Working, in-memory, tested (8 tests) |
| Strategy intelligence cards | `alpha_strategy_intelligence/` | Working, tested (10 tests); research catalogue, not execution |
| QD adapter | `engine/alpha/quantdinger_adapter.py` | Discovers 205 + 444 + 80; `register_strategies` idempotent; tested (7 tests) |
| DB strategy table | `prisma/schema.prisma` `StrategyRecord` (name, kind, params, metrics, status) | Exists; used by tournament, no link to registry |
| Decision pipeline | `engine/alpha/trade_decision/*` (setup, entry, exit, stop, target, sizing, risk) | Working; consumes built-in indicators, not a catalog |

## 3. Indicator implementations

- `engine/alpha/indicators.py` — 12 calculation functions + snapshot and MTF confluence.
- `alpha_indicator_intelligence/catalog.py` — 8 built-in descriptors (`SMA, EMA, RSI, ATR,
  BBANDS, MACD, STOCH, OBV`) with validation battery in `validate.py` (7 tests).
- `src/lib/market-data/mcp.ts` `get_indicators` — returns stored snapshot, not catalog search.
- QuantDinger indicators (444) are parsed only by `quantdinger_adapter.py`; they are not in
  the catalog, not calculated, and not connected to any chart, strategy or agent.

## 4. Trading agents and permissions

- `src/lib/office/roster.ts` defines 57 roles across EXEC, MARKET_INTEL, TECH_RESEARCH,
  FUND_RESEARCH, QUANT_RESEARCH, etc. (CEO, Market Analyst, Quant Analyst, Technical Analyst,
  Risk Manager roles, etc.).
- Agent work is scheduled through `/api/scheduler`, `/api/office`, `/api/committee`,
  `/api/workflows`, `/api/departments`; assignments in `src/lib/office/assignments.ts`.
- Agent permissions live in `src/lib/skills/permissions.ts` and `src/lib/skills/manager.ts`.
- Agents have **no tool** that searches the 205 strategies or 444 indicators, and no tool to
  invoke a registered strategy. They can read market data, decisions, backtests and risk.
- Live trading is disabled by design; paper routes exist (`/api/paper`, `/api/trades`).

## 5. Backtesting, paper, risk, market data

- Backtest: `engine/alpha/backtest.py`, `backtest_portfolio.py`, `robustness.py`, API `/api/backtest`,
  UI under `src/components/alpha/` and `src/lib/backtest/`.
- Paper: `engine/alpha/paper.py`, `orders.py`, `portfolio.py`, `/api/paper`, `/api/trades`.
- Risk: `engine/alpha/risk.py`, `trade_decision/position_sizer.py`, `stop_loss_engine.py`,
  `target_engine.py`, `/api/risk`.
- Market data: `src/lib/market-data/*` (engine, registry, mcp, MCP adapters) and `engine/alpha/yahoo.py`.
- Instruments: `engine/alpha/india_market.py` (sessions, calendar, symbols, F&O expiry, charges,
  margin), `/api/instruments`, `src/lib/instruments.ts`.
- Options analytics: `engine/alpha/fno.py`, `trade_decision/fno_strategy.py`, `/api/fno`.
- Factors: `engine/alpha/factors.py`; regime: `engine/alpha/regime.py`;
  ML: `engine/alpha/learning/`, `model_registry.py`, `src/lib/learning/`, `/api/models`, `/api/learning`.

## 6. MCP, database, API, frontend, skills, tests

- MCP: `engine/alpha/mcp_registry.py` (READ-only default, TRADE disabled); 16 read-only tools in
  `src/lib/market-data/mcp.ts`; QuantDinger's 80 MCP tools are inventoried by the adapter but not
  connected.
- DB (Prisma): `StrategyRecord`, `Setting`, office models, market data, paper/trades, risk,
  learning/model tables (see `prisma/schema.prisma`).
- API routes (`src/app/api/`): approvals, audit, auth, backtest, budget, ceo, committee, decision,
  departments, events, fno, health, instruments, kronos, leaderboard, learning, ledger, market,
  market-data, mcp, models, noticeboard, office, paper, providers, recommendations, regime, review,
  risk, scan, scheduler, settings, skills, strategies, sync, telegram, trades, workflows.
  `/api/strategies` exposes the DB tournament records, not the Python registry.
- Frontend: Next.js app; Alpha workspace in `src/components/alpha/alpha-app.tsx` (tabs such as
  Overview, Scanner, Backtest, Risk, Sync Center), plus `repo-sync.tsx`.
- Skills: 18 project skills in `.agents/skills/`; global agent skills: browser-use, context7-mcp,
  reverse-engineer-anything. `.agent/skills`, `.claude/skills`, `.codex`, `.github` do not exist
  in this repository. Project instructions: `AGENTS.md`.
- Tests: pytest suites in `engine/tests/`, `alpha_strategy_intelligence/tests/`,
  `alpha_indicator_intelligence/tests/`; Bun test scripts (`scripts/test_*.ts`).

## 7. Gap that this audit must close

1. No item-level comparison of the 205 QuantDinger strategies and 444 indicators against Alpha OS.
2. No machine-readable master inventories or agent-coverage matrices.
3. No agent-facing search/invocation for either library.
4. Indicator-to-strategy conversion pipeline and ML linkage are not connected to QD items.
5. No automated completeness/reconciliation tests for the audit.

Existing functionality (decision, scan, backtest, paper, risk, sync, tests) is left unchanged.
