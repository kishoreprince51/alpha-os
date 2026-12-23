# API ROUTE COVERAGE MATRIX

Generated from source by `node scripts/api_route_matrix.mjs`.

- Route files: **175**
- HTTP verb handlers: **248**
- Guards: ownerGuard=169, PUBLIC=5, mcpAuthorized=1

> A route is **not** PASS because it returns 200. Live behavioural
> results (valid/invalid/auth/side-effects) are in
> `API_INTEGRATION_TEST_RESULTS.md`; unexercised routes are NOT_TESTED.

| # | Method(s) | Path | Guard | Kind | Notes |
|---|---|---|---|---|---|
| 1 | GET, POST | `/api/agents` | ownerGuard | MUTATION | — |
| 2 | GET, POST | `/api/approvals` | ownerGuard | MUTATION | — |
| 3 | GET | `/api/audit` | ownerGuard | READ | — |
| 4 | POST | `/api/auth/login` | PUBLIC | MUTATION | — |
| 5 | POST | `/api/auth/logout` | PUBLIC | MUTATION | — |
| 6 | POST | `/api/auth/password` | ownerGuard | MUTATION | — |
| 7 | GET | `/api/auth/session` | PUBLIC | READ | — |
| 8 | POST | `/api/auth/setup` | PUBLIC | MUTATION | — |
| 9 | GET, POST | `/api/backtest` | ownerGuard | MUTATION | — |
| 10 | POST | `/api/boss/delegate` | ownerGuard | MUTATION | — |
| 11 | GET | `/api/boss/notifications` | ownerGuard | READ | — |
| 12 | GET | `/api/boss/overview` | ownerGuard | READ | — |
| 13 | GET, POST, PUT | `/api/budget` | ownerGuard | MUTATION | — |
| 14 | POST | `/api/capital/allocate` | ownerGuard | MUTATION | — |
| 15 | POST | `/api/capital/check` | ownerGuard | MUTATION | — |
| 16 | GET | `/api/capital/ledger` | ownerGuard | READ | — |
| 17 | POST | `/api/capital/live` | ownerGuard | MUTATION | — |
| 18 | POST | `/api/capital/lock` | ownerGuard | MUTATION | — |
| 19 | POST | `/api/capital/reconcile` | ownerGuard | MUTATION | — |
| 20 | GET | `/api/capital` | ownerGuard | READ | — |
| 21 | GET, POST | `/api/ceo/chat` | ownerGuard | MUTATION | — |
| 22 | GET, POST | `/api/ceo/messages` | ownerGuard | MUTATION | — |
| 23 | GET, POST | `/api/chief/decision` | ownerGuard | MUTATION | — |
| 24 | GET | `/api/committee/[id]` | ownerGuard | READ | — |
| 25 | GET, POST | `/api/committee` | ownerGuard | MUTATION | — |
| 26 | GET, POST | `/api/committee/run` | ownerGuard | MUTATION | — |
| 27 | GET | `/api/communication/activity` | ownerGuard | READ | — |
| 28 | POST | `/api/communication/retrieve` | ownerGuard | MUTATION | — |
| 29 | GET | `/api/communication/stats` | ownerGuard | READ | — |
| 30 | POST | `/api/companions/[agent]/chat` | ownerGuard | MUTATION | zod schema |
| 31 | GET | `/api/companions/[agent]/history` | ownerGuard | READ | — |
| 32 | GET | `/api/companions/status` | ownerGuard | READ | — |
| 33 | POST | `/api/decision/checklist` | ownerGuard | MUTATION | — |
| 34 | POST | `/api/decision/classify` | ownerGuard | MUTATION | — |
| 35 | POST | `/api/decision/compare` | ownerGuard | MUTATION | — |
| 36 | POST | `/api/decision/evaluate` | ownerGuard | MUTATION | — |
| 37 | POST | `/api/decision/feedback` | ownerGuard | MUTATION | zod schema |
| 38 | GET | `/api/decision/health` | ownerGuard | READ | — |
| 39 | GET | `/api/decision/history` | ownerGuard | READ | — |
| 40 | GET | `/api/decision/metrics` | ownerGuard | READ | — |
| 41 | GET | `/api/decision/models` | ownerGuard | READ | — |
| 42 | POST | `/api/decision/rank` | ownerGuard | MUTATION | — |
| 43 | POST | `/api/decision/sizing` | ownerGuard | MUTATION | — |
| 44 | GET | `/api/decision/status` | ownerGuard | READ | — |
| 45 | POST | `/api/decision/validate` | ownerGuard | MUTATION | zod schema |
| 46 | GET | `/api/departments` | ownerGuard | READ | — |
| 47 | GET | `/api/events` | ownerGuard | READ | — |
| 48 | POST | `/api/fno/analyze` | ownerGuard | MUTATION | — |
| 49 | GET, POST | `/api/fno` | ownerGuard | MUTATION | — |
| 50 | GET, POST | `/api/governance/authorize-live` | ownerGuard | MUTATION | zod schema; reads Authorization header |
| 51 | GET, POST | `/api/governance/eligibility` | ownerGuard | MUTATION | zod schema |
| 52 | POST | `/api/governance/policy-check` | ownerGuard | MUTATION | zod schema |
| 53 | GET, POST | `/api/health` | PUBLIC | MUTATION | — |
| 54 | GET | `/api/instruments/[symbol]` | ownerGuard | READ | — |
| 55 | GET | `/api/instruments` | ownerGuard | READ | — |
| 56 | POST | `/api/knowledge/books/ingest-text` | ownerGuard | MUTATION | — |
| 57 | GET, POST | `/api/knowledge/books` | ownerGuard | MUTATION | — |
| 58 | GET, POST | `/api/knowledge/cleanup` | ownerGuard | MUTATION | — |
| 59 | GET | `/api/knowledge/collections` | ownerGuard | READ | — |
| 60 | GET, POST | `/api/knowledge/compliance` | ownerGuard | MUTATION | — |
| 61 | GET, POST | `/api/knowledge/discovery` | ownerGuard | MUTATION | — |
| 62 | GET, POST | `/api/knowledge/documentation` | ownerGuard | MUTATION | — |
| 63 | GET, POST | `/api/knowledge/documents` | ownerGuard | MUTATION | — |
| 64 | GET, POST | `/api/knowledge/experiments` | ownerGuard | MUTATION | — |
| 65 | GET, POST | `/api/knowledge/findings` | ownerGuard | MUTATION | — |
| 66 | POST | `/api/knowledge/formula-search` | ownerGuard | MUTATION | — |
| 67 | GET, POST | `/api/knowledge/gaps` | ownerGuard | MUTATION | — |
| 68 | POST | `/api/knowledge/indicator-search` | ownerGuard | MUTATION | — |
| 69 | POST | `/api/knowledge/ingest` | ownerGuard | MUTATION | — |
| 70 | GET | `/api/knowledge/jobs` | ownerGuard | READ | — |
| 71 | GET, POST | `/api/knowledge/permissions` | ownerGuard | MUTATION | — |
| 72 | GET, POST | `/api/knowledge/pia-intake` | ownerGuard | MUTATION | — |
| 73 | GET | `/api/knowledge/provenance` | ownerGuard | READ | — |
| 74 | GET, POST | `/api/knowledge/relations` | ownerGuard | MUTATION | — |
| 75 | GET | `/api/knowledge/retrieval-activity` | ownerGuard | READ | — |
| 76 | GET, POST | `/api/knowledge/routing` | ownerGuard | MUTATION | — |
| 77 | POST | `/api/knowledge/search` | ownerGuard | MUTATION | — |
| 78 | GET, POST | `/api/knowledge/sources` | ownerGuard | MUTATION | — |
| 79 | GET | `/api/knowledge/status` | ownerGuard | READ | — |
| 80 | GET | `/api/knowledge/storage` | ownerGuard | READ | — |
| 81 | POST | `/api/knowledge/strategy-search` | ownerGuard | MUTATION | — |
| 82 | GET | `/api/knowledge/trading-stats` | ownerGuard | READ | — |
| 83 | GET, POST | `/api/knowledge/upload` | ownerGuard | MUTATION | — |
| 84 | GET | `/api/kronos` | ownerGuard | READ | — |
| 85 | GET | `/api/leaderboard` | ownerGuard | READ | — |
| 86 | GET | `/api/learning/experiences/[id]` | ownerGuard | READ | — |
| 87 | GET | `/api/learning/experiences` | ownerGuard | READ | — |
| 88 | GET | `/api/learning/lessons/[id]` | ownerGuard | READ | — |
| 89 | GET, POST | `/api/learning/lessons` | ownerGuard | MUTATION | — |
| 90 | POST | `/api/learning/retrieve` | ownerGuard | MUTATION | — |
| 91 | GET, POST | `/api/learning` | ownerGuard | MUTATION | — |
| 92 | GET, POST | `/api/ledger` | ownerGuard | MUTATION | — |
| 93 | GET | `/api/market-data/activity` | ownerGuard | READ | — |
| 94 | GET, POST | `/api/market-data/calendar` | ownerGuard | MUTATION | zod schema |
| 95 | GET | `/api/market-data/connections` | ownerGuard | READ | — |
| 96 | GET | `/api/market-data/consume` | ownerGuard | READ | — |
| 97 | GET, POST | `/api/market-data/discovery` | ownerGuard | MUTATION | — |
| 98 | GET | `/api/market-data/fno` | ownerGuard | READ | — |
| 99 | GET, POST | `/api/market-data/history` | ownerGuard | MUTATION | zod schema |
| 100 | GET | `/api/market-data/overview` | ownerGuard | READ | — |
| 101 | GET, POST | `/api/market-data/quality` | ownerGuard | MUTATION | zod schema |
| 102 | GET, POST | `/api/market-data/quotes` | ownerGuard | MUTATION | zod schema |
| 103 | GET, POST | `/api/market-data/sources` | ownerGuard | MUTATION | — |
| 104 | GET | `/api/market-lab/overview` | ownerGuard | READ | — |
| 105 | GET | `/api/market-lab/symbol` | ownerGuard | READ | — |
| 106 | GET, POST | `/api/market/monitor` | ownerGuard | MUTATION | zod schema |
| 107 | GET | `/api/market/timeframes` | ownerGuard | READ | — |
| 108 | GET, POST | `/api/mcp/market-data` | mcpAuthorized | MUTATION | — |
| 109 | GET, POST | `/api/models` | ownerGuard | MUTATION | — |
| 110 | GET | `/api/noticeboard` | ownerGuard | READ | — |
| 111 | GET | `/api/office/agent/[id]` | ownerGuard | READ | — |
| 112 | GET, POST | `/api/office/assignments` | ownerGuard | MUTATION | — |
| 113 | GET, POST | `/api/office/finance` | ownerGuard | MUTATION | — |
| 114 | GET, POST | `/api/office/knowledge` | ownerGuard | MUTATION | — |
| 115 | GET, POST | `/api/office/reports` | ownerGuard | MUTATION | — |
| 116 | GET | `/api/office/state` | ownerGuard | READ | — |
| 117 | GET | `/api/office/stream` | ownerGuard | READ | — |
| 118 | GET, POST | `/api/omniquant/research` | ownerGuard | MUTATION | zod schema |
| 119 | GET | `/api/org/hierarchy` | ownerGuard | READ | — |
| 120 | DELETE, GET, PATCH, POST | `/api/paper/accounts` | ownerGuard | MUTATION | — |
| 121 | GET | `/api/paper/forensics` | ownerGuard | READ | — |
| 122 | GET | `/api/paper/journal` | ownerGuard | READ | — |
| 123 | POST | `/api/paper/orders/process` | ownerGuard | MUTATION | — |
| 124 | DELETE, GET, PATCH, POST | `/api/paper/orders` | ownerGuard | MUTATION | — |
| 125 | GET, POST | `/api/paper/portfolio` | ownerGuard | MUTATION | — |
| 126 | GET, POST | `/api/paper/positions` | ownerGuard | MUTATION | — |
| 127 | GET | `/api/paper/reconcile` | ownerGuard | READ | — |
| 128 | GET | `/api/paper/risk-monitor` | ownerGuard | READ | — |
| 129 | POST | `/api/pia/coordinate` | ownerGuard | MUTATION | — |
| 130 | GET | `/api/pia/kpis` | ownerGuard | READ | — |
| 131 | GET | `/api/pia/status` | ownerGuard | READ | — |
| 132 | GET, POST | `/api/pipeline/evidence` | ownerGuard | MUTATION | zod schema |
| 133 | GET | `/api/pipeline/registries` | ownerGuard | READ | — |
| 134 | GET, POST | `/api/pipeline/runs` | ownerGuard | MUTATION | zod schema |
| 135 | GET, POST | `/api/providers` | ownerGuard | MUTATION | — |
| 136 | POST | `/api/recommendations/[id]/approve` | ownerGuard | MUTATION | — |
| 137 | POST | `/api/recommendations/[id]/reject` | ownerGuard | MUTATION | — |
| 138 | GET | `/api/recommendations` | ownerGuard | READ | — |
| 139 | GET | `/api/regime` | ownerGuard | READ | — |
| 140 | GET, POST | `/api/review` | ownerGuard | MUTATION | — |
| 141 | GET | `/api/risk/alerts` | ownerGuard | READ | — |
| 142 | PUT | `/api/risk/config` | ownerGuard | MUTATION | — |
| 143 | POST | `/api/risk/evaluate` | ownerGuard | MUTATION | — |
| 144 | GET | `/api/risk/exposure` | ownerGuard | READ | — |
| 145 | POST | `/api/risk/kill` | ownerGuard | MUTATION | — |
| 146 | GET | `/api/risk` | ownerGuard | READ | — |
| 147 | GET | `/api` | ownerGuard | READ | — |
| 148 | GET, POST | `/api/scan` | ownerGuard | MUTATION | — |
| 149 | GET, POST | `/api/scheduler` | ownerGuard | MUTATION | — |
| 150 | GET, POST, PUT | `/api/settings` | ownerGuard | MUTATION | — |
| 151 | GET, POST | `/api/simulation/nautilus` | ownerGuard | MUTATION | — |
| 152 | GET, POST | `/api/skills/[id]` | ownerGuard | MUTATION | — |
| 153 | GET, POST | `/api/skills/assignments` | ownerGuard | MUTATION | — |
| 154 | GET, POST | `/api/skills/gaps` | ownerGuard | MUTATION | — |
| 155 | POST | `/api/skills/knowledge-to-draft` | ownerGuard | MUTATION | — |
| 156 | GET | `/api/skills/notifications` | ownerGuard | READ | — |
| 157 | POST | `/api/skills/reviews` | ownerGuard | MUTATION | — |
| 158 | GET, POST | `/api/skills` | ownerGuard | MUTATION | — |
| 159 | GET | `/api/skills/stats` | ownerGuard | READ | — |
| 160 | GET, POST | `/api/skills/tests` | ownerGuard | MUTATION | — |
| 161 | GET | `/api/strategies` | ownerGuard | READ | — |
| 162 | PATCH | `/api/suggestions/[id]` | ownerGuard | MUTATION | zod schema |
| 163 | GET, POST | `/api/suggestions` | ownerGuard | MUTATION | zod schema |
| 164 | GET, POST | `/api/sync` | ownerGuard | MUTATION | reads Authorization header |
| 165 | GET, POST | `/api/telegram` | ownerGuard | MUTATION | — |
| 166 | GET | `/api/trades/events` | ownerGuard | READ | — |
| 167 | POST | `/api/trades/manage` | ownerGuard | MUTATION | — |
| 168 | GET, POST | `/api/trades` | ownerGuard | MUTATION | — |
| 169 | POST | `/api/trades/stop` | ownerGuard | MUTATION | reads Authorization header |
| 170 | GET, POST | `/api/validation/strategy` | ownerGuard | MUTATION | — |
| 171 | POST | `/api/workflows/[id]/retry` | ownerGuard | MUTATION | — |
| 172 | GET | `/api/workflows/[id]` | ownerGuard | READ | — |
| 173 | POST | `/api/workflows/reconcile` | ownerGuard | MUTATION | — |
| 174 | GET | `/api/workflows` | ownerGuard | READ | — |
| 175 | POST | `/api/workflows/test-sleep` | ownerGuard | MUTATION | — |

## Unexercised routes

Routes with no recorded live request in this remediation remain
NOT_TESTED; they are listed here rather than omitted silently.
