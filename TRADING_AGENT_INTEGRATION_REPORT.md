# Trading Agent Integration Report — QuantDinger Libraries

Audit date: 2026-12-18.

## 1. Verified agent-accessible capability

- Tool catalogue: 16 read-only market-data MCP tools in `src/lib/market-data/mcp.ts` (`toolCatalogue()`), invoked through `invokeMcpTool()`.
- Python MCP registry: `engine/alpha/mcp_registry.py` (read-only default, trade tools disabled).
- Agent roster: 57 roles in `src/lib/office/roster.ts`.
- Strategy library tools: **0**.
- Indicator library search tools: **0**.
- Strategy invocation tools: **0**.
- QD MCP tools (80 in `vendor/quantdinger/mcp_server`) connected to Alpha OS: **0**.

## 2. Coverage counts (from generated CSVs)

| Metric | Strategies | Indicators |
|---|---:|---:|
| Total items | 205 | 444 |
| Registered in Alpha OS (source + adapter/catalog) | 205 (adapter registration only, in-memory) | 0 |
| Agent can discover | 0 | 0 |
| Agent can invoke | 0 | 0 |
| Backtested | 0 | 0 |
| Paper tested | 0 | 0 |

Full per-item evidence: `TRADING_AGENT_STRATEGY_COVERAGE.csv`, `TRADING_AGENT_INDICATOR_COVERAGE.csv`.
Agent-by-capability matrix: `TRADING_AGENT_CAPABILITY_MATRIX.csv` (57 agent roles).

## 3. Required behaviors vs current reality

| Required behavior | State | Evidence |
|---|---|---|
| Search complete strategy library | MISSING | no strategy tool in `mcp.ts` |
| Search complete indicator library | MISSING | `get_indicators` returns fixed snapshot only |
| Read strategy documentation | MISSING | no tool |
| Understand indicator inputs/outputs | MISSING for QD set | catalog not connected to MCP |
| Discover compatible strategies | MISSING | no tool |
| Retrieve market data | AVAILABLE | `get_ohlc`, `get_historical_data`, `get_quote` |
| Run validated calculations | PARTIAL | native `compute_snapshot` only |
| Propose strategy combinations | MISSING as tool | research cards only |
| Request backtests | PARTIAL | API `/api/backtest` exists; no MCP tool |
| Compare performance | PARTIAL | leaderboard/backtest API; no MCP tool |
| Identify unsupported strategies | MISSING | no tool |
| Explain strategy selection | NOT ENFORCED | no evidence field |
| Respect risk controls | PARTIAL | risk engine exists; no strategy hook |
| Paper only when authorized | PARTIAL | `/api/paper`; trade MCP tools disabled |

## 4. Minimal next integration (not implemented in this audit)

1. Add read-only registry-backed tools: strategy search/get, indicator search/get (no order paths).
2. Add a compilation gate before any strategy can reach backtest or paper.
3. Add evidence enforcement so agents cite the exact catalog ID and file used.
4. Keep all order placement out of indicator code.
