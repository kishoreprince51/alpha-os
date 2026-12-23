# Independent Audit — Findings Register

Date: 2026-12-21.

| ID | Severity | Component | Finding | Evidence | Status |
|---|---|---|---|---|---|
| IA-001 | Critical | Governance authorization | Endpoint trusts caller-supplied booleans and has no auth guard | Authenticated forged request returned `authorized: true` | Open |
| IA-002 | High | API test suite | Tests assume open access while app requires a session | 5 passed, 13 failed, TypeError | Open |
| IA-003 | Medium | Build | Fresh build did not complete | Process stopped at "Creating an optimized production build..." | Open |
| IA-004 | Medium | Frontend | Root page timed out in browser smoke test | Playwright timeout after 60 seconds | Open |
| IA-005 | Low | Dev server | HMR WebSocket handshake errors | 4 console errors | Open |
| IA-006 | Medium | Qualification | No strategy is qualified | 0 strategy rows, 0 validation runs, report says none eligible | Open |
| IA-007 | Low | Market data | No broker feed connected | No broker credentials or API calls | Expected |

## No findings for

- Hardcoded secrets.
- Missing authentication on the main proxy.
- Missing paper OMS, capital ledger or risk engine.
- Broker execution, because it is not implemented.
