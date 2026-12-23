# MCP_TOOL_REGISTRY.md

Audit date: 2026-12-18.

## Implementation

`engine/alpha/mcp_registry.py` — `McpToolRegistry`.

## Tool record fields

- tool_name
- description
- source_server
- input_schema
- output_schema
- required_permission (READ | BACKTEST | WRITE | TRADE)
- auth_required
- availability (AVAILABLE | DISABLED)
- last_health_check
- allowed_agents
- risk_classification (READ_ONLY | SIMULATION | MUTATING | TRADING)
- idempotency_required (true for MUTATING/TRADING)

## Dynamic discovery

`discover_from_transport(registry, transport, server, allowed_agents?)` calls `tools/list` and registers the server's actual tools. No tool count is hardcoded; the current 80-tool catalog is not assumed.

## Enforcement

`can_invoke(tool, agent, scope, capability_available, approval, idempotency_key)` denies when:
- unknown tool;
- agent not allowed;
- TRADE (always disabled);
- permission scope not enabled;
- requested scope not enabled;
- capability unavailable;
- mutating tool lacks idempotency key or approval;
- BACKTEST/WRITE lacks approval.

`invoke(...)` calls the transport only when allowed and appends an invocation log entry.

## Integrations available

- Boss Agent and authorized research agents: allowed-agents list (default `BOSS_AGENT`, `RESEARCH_AGENTS`).
- Existing market-data MCP (`/api/mcp/market-data`) remains separate and read-only.

## Tests

`engine/tests/test_mcp_registry.py` — 8 passed.

## Status

Registry + enforcement + invocation logging: IMPLEMENTED, TESTED. Live QuantDinger MCP server discovery: PENDING (no package/token).
