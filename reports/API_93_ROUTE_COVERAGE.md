# API ROUTE COVERAGE MATRIX

Generated from source by `node scripts/api_route_matrix.mjs`.

- Route files: **93**
- HTTP verb handlers: **137**
- Guards: ownerGuard=75, PUBLIC=17, mcpAuthorized=1

> A route is **not** PASS because it returns 200. Live behavioural
> results (valid/invalid/auth/side-effects) are in
> `API_INTEGRATION_TEST_RESULTS.md`; unexercised routes are NOT_TESTED.

| # | Method(s) | Path | Guard | Kind | Notes |
|---|---|---|---|---|---|
| 1 | GET, POST | `/api/approvals` | ownerGuard | MUTATION | — |
| 2 | GET | `/api/audit` | ownerGuard | READ | — |
| 3 | POST | `/api/auth/login` | PUBLIC | MUTATION | — |
| 4 | POST | `/api/auth/logout` | PUBLIC | MUTATION | — |
| 5 | POST | `/api/auth/password` | ownerGuard | MUTATION | — |
| 6 | GET | `/api/auth/session` | PUBLIC | READ | — |
| 7 | POST | `/api/auth/setup` | PUBLIC | MUTATION | — |
| 8 | GET, POST | `/api/backtest` | ownerGuard | MUTATION | — |
| 9 | GET, POST, PUT | `/api/budget` | ownerGuard | MUTATION | — |
| 10 | GET, POST | `/api/ceo/chat` | ownerGuard | MUTATION | — |
| 11 | GET, POST | `/api/ceo/messages` | ownerGuard | MUTATION | — |
| 12 | GET | `/api/committee/[id]` | ownerGuard | READ | — |
| 13 | GET, POST | `/api/committee` | ownerGuard | MUTATION | — |
| 14 | GET, POST | `/api/committee/run` | ownerGuard | MUTATION | — |
| 15 | POST | `/api/decision/checklist` | ownerGuard | MUTATION | — |
| 16 | GET, POST | `/api/decision/evaluate` | ownerGuard | MUTATION | reads Authorization header |
| 17 | POST | `/api/decision/sizing` | ownerGuard | MUTATION | — |
| 18 | GET | `/api/departments` | ownerGuard | READ | — |
| 19 | GET | `/api/events` | PUBLIC | READ | — |
| 20 | POST | `/api/fno/analyze` | ownerGuard | MUTATION | — |
| 21 | GET, POST | `/api/fno` | ownerGuard | MUTATION | — |
| 22 | GET, POST | `/api/health` | PUBLIC | MUTATION | — |
| 23 | GET | `/api/instruments/[symbol]` | ownerGuard | READ | — |
| 24 | GET | `/api/instruments` | ownerGuard | READ | — |
| 25 | GET | `/api/kronos` | ownerGuard | READ | — |
| 26 | GET | `/api/leaderboard` | ownerGuard | READ | — |
| 27 | GET | `/api/learning/experiences/[id]` | ownerGuard | READ | — |
| 28 | GET | `/api/learning/experiences` | ownerGuard | READ | — |
| 29 | GET | `/api/learning/lessons/[id]` | ownerGuard | READ | — |
| 30 | GET, POST | `/api/learning/lessons` | ownerGuard | MUTATION | — |
| 31 | POST | `/api/learning/retrieve` | ownerGuard | MUTATION | — |
| 32 | GET, POST | `/api/learning` | ownerGuard | MUTATION | — |
| 33 | GET, POST | `/api/ledger` | ownerGuard | MUTATION | — |
| 34 | GET | `/api/market-data/activity` | PUBLIC | READ | — |
| 35 | GET, POST | `/api/market-data/calendar` | PUBLIC | MUTATION | — |
| 36 | GET | `/api/market-data/connections` | ownerGuard | READ | — |
| 37 | GET | `/api/market-data/consume` | PUBLIC | READ | — |
| 38 | GET, POST | `/api/market-data/discovery` | ownerGuard | MUTATION | — |
| 39 | GET | `/api/market-data/fno` | PUBLIC | READ | — |
| 40 | GET, POST | `/api/market-data/history` | PUBLIC | MUTATION | — |
| 41 | GET | `/api/market-data/overview` | PUBLIC | READ | — |
| 42 | GET, POST | `/api/market-data/quality` | PUBLIC | MUTATION | — |
| 43 | GET, POST | `/api/market-data/quotes` | PUBLIC | MUTATION | — |
| 44 | GET, POST | `/api/market-data/sources` | ownerGuard | MUTATION | — |
| 45 | GET, POST | `/api/market/monitor` | PUBLIC | MUTATION | — |
| 46 | GET | `/api/market/timeframes` | PUBLIC | READ | — |
| 47 | GET, POST | `/api/mcp/market-data` | mcpAuthorized | MUTATION | — |
| 48 | GET, POST | `/api/models` | ownerGuard | MUTATION | — |
| 49 | GET | `/api/noticeboard` | ownerGuard | READ | — |
| 50 | GET | `/api/office/agent/[id]` | ownerGuard | READ | — |
| 51 | GET, POST | `/api/office/assignments` | ownerGuard | MUTATION | — |
| 52 | GET, POST | `/api/office/finance` | ownerGuard | MUTATION | — |
| 53 | GET, POST | `/api/office/knowledge` | ownerGuard | MUTATION | — |
| 54 | GET, POST | `/api/office/reports` | ownerGuard | MUTATION | — |
| 55 | GET | `/api/office/state` | ownerGuard | READ | — |
| 56 | GET | `/api/office/stream` | ownerGuard | READ | — |
| 57 | DELETE, GET, PATCH, POST | `/api/paper/accounts` | ownerGuard | MUTATION | — |
| 58 | GET | `/api/paper/forensics` | ownerGuard | READ | — |
| 59 | GET | `/api/paper/journal` | ownerGuard | READ | — |
| 60 | POST | `/api/paper/orders/process` | ownerGuard | MUTATION | — |
| 61 | DELETE, GET, PATCH, POST | `/api/paper/orders` | ownerGuard | MUTATION | — |
| 62 | GET, POST | `/api/paper/portfolio` | ownerGuard | MUTATION | — |
| 63 | GET, POST | `/api/paper/positions` | ownerGuard | MUTATION | — |
| 64 | GET | `/api/paper/reconcile` | ownerGuard | READ | — |
| 65 | GET | `/api/paper/risk-monitor` | ownerGuard | READ | — |
| 66 | GET, POST | `/api/providers` | ownerGuard | MUTATION | — |
| 67 | POST | `/api/recommendations/[id]/approve` | ownerGuard | MUTATION | — |
| 68 | POST | `/api/recommendations/[id]/reject` | ownerGuard | MUTATION | — |
| 69 | GET | `/api/recommendations` | ownerGuard | READ | — |
| 70 | GET | `/api/regime` | ownerGuard | READ | — |
| 71 | GET, POST | `/api/review` | ownerGuard | MUTATION | — |
| 72 | GET | `/api/risk/alerts` | ownerGuard | READ | — |
| 73 | PUT | `/api/risk/config` | ownerGuard | MUTATION | — |
| 74 | POST | `/api/risk/evaluate` | ownerGuard | MUTATION | — |
| 75 | GET | `/api/risk/exposure` | ownerGuard | READ | — |
| 76 | POST | `/api/risk/kill` | ownerGuard | MUTATION | — |
| 77 | GET | `/api/risk` | ownerGuard | READ | — |
| 78 | GET | `/api` | PUBLIC | READ | — |
| 79 | GET, POST | `/api/scan` | ownerGuard | MUTATION | — |
| 80 | GET, POST | `/api/scheduler` | ownerGuard | MUTATION | — |
| 81 | GET, POST, PUT | `/api/settings` | ownerGuard | MUTATION | — |
| 82 | GET, POST | `/api/skills` | ownerGuard | MUTATION | — |
| 83 | GET | `/api/strategies` | ownerGuard | READ | — |
| 84 | GET, POST | `/api/telegram` | ownerGuard | MUTATION | — |
| 85 | GET | `/api/trades/events` | ownerGuard | READ | — |
| 86 | POST | `/api/trades/manage` | ownerGuard | MUTATION | — |
| 87 | GET, POST | `/api/trades` | ownerGuard | MUTATION | — |
| 88 | POST | `/api/trades/stop` | ownerGuard | MUTATION | reads Authorization header |
| 89 | POST | `/api/workflows/[id]/retry` | ownerGuard | MUTATION | — |
| 90 | GET | `/api/workflows/[id]` | ownerGuard | READ | — |
| 91 | POST | `/api/workflows/reconcile` | ownerGuard | MUTATION | — |
| 92 | GET | `/api/workflows` | ownerGuard | READ | — |
| 93 | POST | `/api/workflows/test-sleep` | ownerGuard | MUTATION | — |

## Unexercised routes

Routes with no recorded live request in this remediation remain
NOT_TESTED; they are listed here rather than omitted silently.
