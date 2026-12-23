# Alpha OS — Trading Agent Capability Audit (Phase 0)

Date: 2026-12-18. Scope: agent roster, tools, permissions, and what each can do.

## 1. Agent roster

`src/lib/office/roster.ts` defines 57 roles. Key trading/research roles include:
`MASTER_MANAGER` (CEO), `MARKET_ANALYST`, `NEWS_ANALYST`, `MARKET_INTEL_MANAGER`,
`TECHNICAL_ANALYST`, `TECH_RESEARCH_MANAGER`, `PRICE_ACTION_ANALYST`, `FUNDAMENTAL_ANALYST`,
`FUND_RESEARCH_MANAGER`, `VALUATION_ANALYST`, `QUANT_ANALYST`, `KRONOS_SPECIALIST`,
`QUANT_MANAGER`, plus risk, execution, and desk roles. No new agents are required for this task.

## 2. Tools and permissions available to agents

- Market-data MCP tools (`src/lib/market-data/mcp.ts`, 16 tools, all read-only):
  `get_quote`, `get_ohlc`, `get_historical_data`, `get_indices`, `get_market_movers`,
  `get_market_news`, `get_company_profile`, `get_financial_statements` (UNAVAILABLE),
  `get_corporate_announcements` (RESTRICTED), `get_economic_events`, `get_option_chain`
  (MOCK), `get_market_depth` (UNAVAILABLE), `get_indicators`, `compare_data_sources`,
  `get_data_freshness`, `get_provider_status`.
- Python MCP registry (`engine/alpha/mcp_registry.py`): default read-only, trade tools disabled.
- Skills/permissions: `src/lib/skills/permissions.ts`, `src/lib/skills/manager.ts`,
  `src/lib/skills/registry.ts`; 18 project skills in `.agents/skills/`.
- Scheduling/assignment: `src/lib/office/assignments.ts`, `/api/scheduler`, `/api/workflows`,
  `/api/committee`.

## 3. Agent-by-capability matrix (actual current state)

| Agent group | Strategy library search | Strategy invocation | Indicator library search | Indicator access | Market data | Backtest | ML | Risk |
|---|---|---|---|---|---|---|---|---|
| EXEC (CEO) | No | No | No | `get_indicators` snapshot only | Yes (read tools) | via `/api/backtest` | No direct tool | via `/api/risk` |
| MARKET_INTEL | No | No | No | `get_indicators` snapshot only | Yes | No direct tool | No | No |
| TECH_RESEARCH | No | No | No | `get_indicators` snapshot only | Yes | No direct tool | No | No |
| FUND_RESEARCH | No | No | No | No | Fundamentals/statements | No | No | No |
| QUANT_RESEARCH | No | No | No | `get_indicators` snapshot only | Yes | via `/api/backtest` | `engine/alpha/learning/` (API only) | via `/api/risk` |
| RISK / execution roles | No | No | No | Risk inputs from decision payload | Yes | No | No | Risk engine |

## 4. Required behaviors vs current reality

| Required behavior | Current state |
|---|---|
| Search complete strategy library | MISSING — no tool |
| Search complete indicator library | MISSING — no tool |
| Read strategy documentation | MISSING — no tool |
| Understand indicator inputs/outputs | MISSING for QD library; native snapshot only |
| Discover compatible strategies | MISSING |
| Retrieve market data | AVAILABLE (read-only MCP tools) |
| Run validated calculations | AVAILABLE for native snapshot only |
| Propose strategy combinations | MISSING as a tool (research cards exist) |
| Request backtests | API exists (`/api/backtest`); no MCP tool wrapper |
| Compare performance | Leaderboard/backtest UI exists; no agent tool |
| Identify unsupported strategies | MISSING |
| Explain strategy selection | Not enforced as tool evidence |
| Respect risk controls | Risk engine exists; no agent strategy hook |
| Paper trading only when authorized | Paper API exists; trade MCP tools disabled |

## 5. Honest conclusion

No trading agent can currently discover or invoke any QuantDinger strategy or indicator.
Every row of `TRADING_AGENT_STRATEGY_COVERAGE.csv` and
`TRADING_AGENT_INDICATOR_COVERAGE.csv` records `Agent can discover = No` and
`Agent can invoke = No`, with the exact evidence path.

## 6. What is needed (documented, not fabricated)

1. Read-only agent tools for strategy search/documentation and indicator search/documentation
   (registry-backed; no order placement).
2. Strategy compile/backtest request wrapper over the existing backtest engine.
3. Indicator calculation bridge that validates QD indicator outputs on OHLCV.
4. Explicit evidence fields so an agent can cite the strategy ID and file it used.
