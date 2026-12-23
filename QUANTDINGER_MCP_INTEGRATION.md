# QUANTDINGER_MCP_INTEGRATION.md

Audit date: 2026-12-18.

## Package

- Documented package: `quantdinger-mcp`.
- Pin a compatible version only after verifying the current release and server compatibility (not installed/fetched this cycle).
- Transports: STDIO (default), Streamable HTTP where required, SSE only where supported/needed.

## Configuration (env only; never displayed, never committed)

- `QUANTDINGER_BASE_URL`
- `QUANTDINGER_AGENT_TOKEN`
- `QUANTDINGER_MCP_TRANSPORT`
- `QUANTDINGER_MCP_AUTH_TOKEN`

## Implemented in this cycle (`engine/alpha/mcp_registry.py`)

- Dynamic `tools/list` discovery through an injectable transport (STDIO/HTTP/SSE adapters can be plugged behind it).
- Registry fields: tool name, description, source server, input/output schema, required permission, auth requirement, availability, last health check, allowed agents, risk classification.
- Scope model: READ (default), BACKTEST, WRITE, TRADE.
  - READ-only by default.
  - BACKTEST and WRITE enabled independently, with approval required.
  - TRADE permanently disabled in this build; `set_scopes("TRADE", true)` is refused.
- Invocation gate enforces: tool exists, agent allowed, scope enabled, capability available, idempotency key for mutating tools, approval, TRADE disabled.
- Every invocation (allowed or denied) is logged in-memory.

## Not implemented this cycle (honest)

- Live connection to `quantdinger-mcp` (package not installed; no token/base URL configured).
- Health/identity round-trip against a real server (the transport contract supports it; no live call was made).
- STDIO/HTTP/SSE transport process management.

## Rule

No imported MCP tool may bypass Alpha OS authorization or deterministic risk checks. All mutating actions need idempotency protection and approval.
