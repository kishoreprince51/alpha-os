# API Anything MCP and REST Integration Report

Date: 2026-12-21.

## Verified interfaces

- MCP over stdio.
- MCP over Streamable HTTP at `/mcp`.
- REST endpoints under `/v1`.
- OpenAPI document at `/openapi.json`.
- Health check at `/v1/health`.

## Security observations

- Bearer token required for all requests except health.
- Token stored in `~/.api-anything/serve-token` with mode 0600 when not supplied by env.
- Loopback binding is the default.
- Host header validation is enabled.
- CORS is explicit.
- Max concurrent requests are configurable.

## Alpha OS usage

Alpha OS should use 127.0.0.1 REST or MCP. It should not expose API Anything to the public network.
