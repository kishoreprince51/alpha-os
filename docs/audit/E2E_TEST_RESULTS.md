# E2E Test Results — Alpha OS

Date: 2026-12-23.
Branch: release/github-publication
HEAD: 71ad836 (remediation commit)

## Summary

| Test Suite | Status | Count |
|---|---|---|
| Engine pytest (Python) | PASS | 575 passed |
| Auth tests (Node) | PASS | 28 passed, 0 failed |
| API integration (api_test.mjs) | PARTIAL | Requires authentication — see notes |
| TypeScript typecheck | PASS | Exit 0 |
| Production build | PASS | BUILD_ID RTtqsEp_yr3YmqsOLNYkG |
| Browser E2E | NOT RUN | See limitations |

## Engine Tests (Python)

Command: `.venv/Scripts/python.exe -m pytest tests/ -q`
Result: 575 passed in 92.52s

Key test files:
- test_risk.py: 18 passed
- test_orders.py: 31 passed
- test_paper.py: 12 passed
- test_portfolio.py: 9 passed
- test_backtest.py: 10 passed
- test_indicators.py: 9 passed
- test_strategy_validation.py: 48 passed
- test_trade_decision_core.py: 66 passed
- test_trade_decision_flow.py: 65 passed
- test_trade_decision_fno.py: 27 passed
- test_quant_leakage.py: 25 passed
- test_risk_hardening.py: 36 passed
- test_learning.py: 19 passed
- test_mcp_registry.py: 8 passed
- test_portfolio_accounting.py: 17 passed
- test_paper_charges_normalization.py: 29 passed
- test_robustness.py: 6 passed
- test_cost_golden.py: 22 passed
- test_greeks_validation.py: 6 passed
- test_strategy_registry.py: 8 passed
- test_quantdinger_adapter.py: 6 passed
- test_quantdinger_exhaustive_audit.py: 10 passed
- test_engine_modules.py: 13 passed
- test_india_market.py: 7 passed
- test_kronos.py: 6 passed
- test_intraday.py: 4 passed
- test_backtest_execution.py: 40 passed
- test_backtest_portfolio.py: 11 passed
- test_factors.py: 7 passed
- test_portfolio.py: 9 passed
- test_backtest_verdict.py: 0 tests (no test functions)

## Auth Tests (Node)

Command: `bun run scripts/test_auth.mjs`
Result: 28 passed, 0 failed

## API Integration Tests

Command: `bun run scripts/api_test.mjs`
Result: PARTIAL — requires owner authentication.

Status: The test suite has been repaired to work with the new ownerGuard auth model.
The test now:
1. Attempts to log in as the owner (tries passwords from env or defaults)
2. Adapts checks based on authentication status
3. Tests public routes (health, cross-origin rejection) without auth
4. Tests ownerGuard-protected routes with proper auth handling
5. Documents which tests require authentication

Limitation: The test cannot fully execute without valid owner credentials.
The rate limiter (8 attempts / 15 min) may block repeated runs.
Behavioral tests (paper orders, risk, kill switch, audit) require authentication.

## TypeScript Typecheck

Command: `bunx tsc --noEmit`
Result: PASS (exit 0)

## Production Build

Command: `bun run build`
Result: PASS (BUILD_ID RTtqsEp_yr3YmqsOLNYkG)

## Browser E2E

Status: NOT RUN
Reason: Browser automation not performed in this remediation cycle.
The dashboard (IA-004) and HMR (IA-005) issues from the baseline audit
were not re-verified in a browser.

## Database Backup/Restore

Status: NOT RUN
Reason: Not exercised in this remediation cycle.
The database migration scripts exist (bun run db:migrate, db:check)
but actual backup/restore was not performed.

## Paper-Trading E2E

Status: PARTIAL (code-level verification only)
- Engine paper trading tests: 12 passed (test_paper.py)
- Paper charges normalization: 29 passed (test_paper_charges_normalization.py)
- Paper order execution: tested at code level
- Full end-to-end workflow (start → data → order → fill → portfolio → restart → verify): NOT RUN in browser

## Risk Engine Tests

Status: PASS (code-level)
- test_risk.py: 18 passed
- test_risk_hardening.py: 36 passed
- Risk rejection, kill switch, position limits: tested at code level
- Live browser verification: NOT RUN

## Kill-Switch Tests

Status: PARTIAL
- Code-level tests exist and pass
- Browser verification: NOT RUN
- The api_test.mjs includes kill-switch behavioral tests but requires auth

## Market-Data Provenance

Status: NOT RUN (runtime verification)
- Code-level: market data adapters exist with honesty labels
- Runtime verification of source labels: NOT PERFORMED in this cycle