# MCP_INTEGRATION_DESIGN.md

Audit date: 2026-12-18.

## Upstream facts

- Package: `quantdinger-mcp` v0.9.2 (`vendor/quantdinger/mcp_server`), Apache-2.0, Python ≥3.10.
- Tools: **80** (`@_tool` registrations) discovered from `server.py` — dynamic, not hardcoded in Alpha OS.
- Transports: stdio (default), sse, streamable-http; network transports require auth token ≥32 chars and loopback/host checks.
- Tool scopes documented upstream: R (read), B (backtest), W (write), T (trading), N (notifications). Write/destructive tools annotated in `tool_contract.py`.
- Env: `QUANTDINGER_BASE_URL`, `QUANTDINGER_AGENT_TOKEN`, `QUANTDINGER_MCP_TRANSPORT`, `QUANTDINGER_MCP_AUTH_TOKEN`.

## Alpha OS design (`engine/alpha/mcp_registry.py`)

- `McpToolRegistry.discover(server, tools)` registers tools from live `tools/list` output with: name, description, source server, input/output schema, required permission, auth requirement, availability, last health check, allowed agents, risk classification, idempotency requirement.
- `discover_from_transport(registry, transport, server)` calls `tools/list` through an injected transport.
- Scopes: READ (default), BACKTEST, WRITE, TRADE.
  - READ-only by default.
  - BACKTEST and WRITE enabled independently; approval required.
  - TRADE permanently disabled; enabling refused.
- `invoke()` enforces the gate before calling the transport and logs every attempt.
- Existing Alpha OS market-data MCP (`/api/mcp/market-data`) stays separate and read-only.

## Permission progression

1. Read-only research/market data — default.
2. Backtesting after validation — manual enable + approval.
3. Controlled write — manual enable + idempotency key + approval.
4. Notifications — later.
5. Trading — **disabled**.

## Blockers

- Live connection not established: package not installed, no base URL/token.
- Hosted QuantDinger may require paid account; local self-host is the alternative.

## Tests

`engine/tests/test_mcp_registry.py` — 8/8 passed (dynamic count, schemas, scope enforcement, trade disabled, agent restriction, invocation log).
