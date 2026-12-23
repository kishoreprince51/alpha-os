# Integration Architecture

Date: 2026-12-21.

## Proposed architecture

1. Integration Registry records platform metadata, verification status and enablement.
2. API connectors use official APIs or SDKs only.
3. Website-to-API gateway is internal-only and returns normalized data with provenance.
4. Browser automation service is optional, local-first and never used for live orders.
5. Compliance Agent approves external data before knowledge or strategy use.
6. Risk Manager remains the final gate for any capital or order decision.

## Data flow

External source -> connector -> normalization -> provenance record -> internal API -> agent or UI.

## Security rules

- No live trade from external websites.
- No capital modification by connectors.
- Missing or stale data fails closed.
- Mock data is never used as live data.
- Credentials stay in environment variables.
- Every connector can be disabled immediately.
