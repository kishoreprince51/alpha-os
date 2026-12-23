# Remediation Baseline — Alpha OS

Date: 2026-12-23.

## Repository
- Branch: release/github-publication
- HEAD: 238d4d2f8e9dacd907ba29fbcc96d23241238b35
- Remote: https://github.com/kishoreprince51/alpha-os
- Tracked files: 1050

## Build / typecheck
- `bunx tsc --noEmit`: PASS (exit 0)
- `bun run build`: PASS (BUILD_ID RTtqsEp_yr3YmqsOLNYkG produced)
- `bun run lint`: 61 problems (56 errors) — pre-existing, not blocking build

## Engine tests
- `cd engine && .venv/Scripts/python.exe -m pytest tests/ -q`: 575 passed

## Auth tests
- `bun run scripts/test_auth.mjs`: 28 passed, 0 failed

## Security findings (from INDEPENDENT_AUDIT_SECURITY_REPORT.md)
- IA-001 (Critical): authorize-live route had no auth guard and trusted caller booleans. Fixed in this remediation: ownerGuard + strict zod validation rejecting forged approval flags; requestedBy derived server-side.
- IA-002 (High): scripts/api_test.mjs stale against auth model. Not fixed in this cycle; documented as limitation.
- IA-003 (Medium): production build. Verified passing now.
- IA-004 (Medium): dashboard root timeout. Not re-verified in browser in this cycle.
- IA-005 (Low): HMR WebSocket errors in dev. Not addressed.

## Secrets
- No real secrets committed. Only fake E2E token in two test scripts.
- GitHub secret scanning + push protection enabled.

## Live trading
- LIVE_TRADING_ENABLED and ENABLE_LIVE_ORDER_EXECUTION remain false. Not enabled.

## API route security
- 175 route files enumerated; matrix at docs/security/API_ROUTE_SECURITY_MATRIX.md.
- Guards: ownerGuard on most mutating/read routes; PUBLIC on health/login/bootstrap; mcpAuthorized on MCP endpoint.

## Outstanding limitations
- 56 lint errors remain.
- 5 transitive dependency vulnerabilities (bun audit).
- API integration test suite (scripts/api_test.mjs) stale; not run.
- Browser E2E not run in this cycle.
- Backup restore not exercised in this cycle.
