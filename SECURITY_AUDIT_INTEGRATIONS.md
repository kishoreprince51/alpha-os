# Security Audit — Integrations

Date: 2026-12-21.

## Current state

No connectors are implemented, so no connector security test has run.

## Mandatory controls

- External integrations cannot bypass Risk Management.
- No external website may execute a live trade.
- No connector may modify capital.
- Missing, stale or unverified data fails closed.
- Credentials stay in environment variables.
- Complete audit logs are required.
- Every connector can be disabled immediately.
