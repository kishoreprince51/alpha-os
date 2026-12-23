# API Anything Repository Audit

Date: 2026-12-21.

## Repository

- Source: https://github.com/goodnight000/api-anything
- Version audited: 0.8.0
- License: MIT
- Node requirement: >= 22.13.0
- Main language: TypeScript
- Package manager used for audit: npm
- Local clone: `/tmp/api-anything-audit`

## Observed capabilities

- Shared catalog of website operations.
- CLI, library, MCP server and HTTP server.
- Playwright-core browser automation.
- Three execution tiers: direct HTTP, browser-context fetch, browser page execution.
- Learning workflow for unsupported websites.
- Repair and drift detection.
- Session and cookie management.
- OpenAPI document generation.
- Write-operation safeguards.
- Shared and local operation storage.

## Verified checks

- `npm install`: completed.
- `npm run check`: passed.
- `npm test`: started; stopped after long runtime. No failing assertion was observed in the captured output.

## Notes

- API Anything uses its own browser profile and Playwright runtime.
- It stores operations and sessions locally.
- It can expose MCP and REST on 127.0.0.1.
- It requires bearer-token authentication for HTTP access.
- Write operations are disabled unless explicitly enabled.
