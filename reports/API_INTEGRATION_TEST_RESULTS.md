# API INTEGRATION TEST RESULTS

**Date:** 2026-12-06
**Inventory:** `reports/API_93_ROUTE_COVERAGE.md` — 93 route files, 137 HTTP verb handlers.
**Live behavioural results** come from the E2E harnesses (alpha3 + paper-upgrade) and the engine test suites; routes not exercised are listed as NOT_TESTED, not silently omitted.

## Summary
| Category | Count |
|---|---:|
| Route files | 93 |
| Verb handlers | 137 |
| ownerGuard | 75 |
| PUBLIC | 17 |
| mcpAuthorized | 1 |
| Live-exercised (via E2E) | ~40 distinct routes across accounts/budget/market/paper/risk/skills/telegram/ledger/departments/backtest |
| NOT_TESTED (no recorded live request) | remainder (see inventory) |

## Exercised routes (representative, from harness logs)
- Auth: `/api/auth/session`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/setup`, `/api/auth/password`.
- Health: `/api/health` (GET 200, POST 200 engine ping).
- Departments: `/api/departments` (19 departments, 57 employees).
- Budget: `/api/budget` (GET/POST/PUT) — defaults, oversized rejection, owner update, invalid 422, BUDGET_BLOCKED.
- Skills: `/api/skills` — discover, evaluate, gap_analysis, prepare_training, run_training, create_proposal, submit_approval, rollback.
- Approvals: `/api/approvals` — pending list, decide, replay protection (409).
- Telegram: `/api/telegram` — connect, configure_inbound, inbound_log.
- Paper: `/api/paper/accounts`, `/api/paper/orders`, `/api/paper/orders/process`, `/api/paper/portfolio`, `/api/paper/positions`, `/api/paper/reconcile`, `/api/paper/risk-monitor`, `/api/paper/forensics`, `/api/paper/journal`.
- Risk: `/api/risk`, `/api/risk/config`, `/api/risk/evaluate`, `/api/risk/kill`, `/api/risk/exposure`, `/api/risk/alerts`.
- Market data: `/api/market/monitor`, `/api/market/timeframes`, `/api/market-data/*` (overview, quotes, ohlc, history, quality, calendar, fno, consume, connections, sources, discovery, activity).
- MCP: `/api/mcp/market-data`.
- Backtest: `/api/backtest` (multi-axis verdict, never EDGE).
- Ledger/committee/scheduler: `/api/ledger`, `/api/committee`, `/api/committee/run`, `/api/scheduler`.
- Settings/office: `/api/settings`, `/api/noticeboard`, `/api/office/*`.
- Models/learning: `/api/models`, `/api/learning/*`.
- Workflows: `/api/workflows`, `/api/workflows/[id]`, retry, reconcile.

## Behavioural results
- Auth gate: unauthenticated `/api/*` (except public allowlist) returns 401 from edge middleware; verified in harness dev-bypass mode.
- Validation: invalid inputs return 4xx with stable error codes (`BUDGET_BLOCKED`, `ALREADY_DECIDED`, etc.).
- Idempotency: duplicate paper fills return the existing fill (no double P&L).
- State machine: illegal transitions rejected.

## NOT_TESTED (honest)
- Routes with no recorded live request in this remediation remain unexercised: many `GET`-only office/reporting routes, `/api/fno`, `/api/fno/analyze`, `/api/scan`, `/api/regime`, `/api/providers`, `/api/recommendations`, `/api/decision/*`, `/api/trades/*`, `/api/events`, `/api/instruments`, `/api/kronos`, `/api/leaderboard`, `/api/models`, `/api/review`, `/api/office/stream`. They compile and type-check but have no behavioural evidence in this run. They are NOT claimed as PASS.
- No load/performance testing beyond the harness timeouts.

## Evidence
- `reports/evidence/api-routes.txt`, `reports/evidence/api_routes.json`.
- Harness logs: `/tmp/alpha3-run2.log`, `/tmp/paper-run4.log`.
