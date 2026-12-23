# Independent Audit — Remediation Plan

Date: 2026-12-21.

## P0 — Before any live-trading discussion

1. Fix `IA-001`: remove caller-supplied approval flags from `/api/governance/authorize-live`. Derive owner, risk, capital and broker state on the server.
2. Add automated tests for the fixed authorization endpoint.
3. Re-run the authorization test.

## P1 — Test and build integrity

1. Update or replace `scripts/api_test.mjs` to authenticate.
2. Complete a production build in a clean environment.
3. Fix or investigate the root page load timeout.
4. Add authenticated browser E2E tests.

## P2 — Evidence completion

1. Run concurrency and restart tests for capital and paper orders.
2. Qualify at least one strategy with real historical data.
3. Run broker integration only after `IA-001` is fixed.
4. Add performance measurements for API and database paths.

## Exit condition

The audit can be upgraded only after `IA-001` is fixed and the authorization endpoint passes server-side tests.
