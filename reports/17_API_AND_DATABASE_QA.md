# 17 — API, DATABASE AND APPLICATION INTEGRATION QA (PHASE O)

**Verdict:** The API is broad (93 routes), consistently authenticated, and returns structured JSON errors. SQLite integrity, migrations, backup/restore and upgrade preservation pass. PostgreSQL is not supported/configured, and most of the 93 routes were inventoried but not individually exercised.

## 1. API inventory and live checks

93 route handlers under `src/app/api`. Domains: market-data 11, paper 9, office 7, risk 6, learning 6, workflows 5, auth 5, trades 4, decision/committee/recommendations 3 each, fno 2, 27 others.

Endpoints actually exercised this audit:

| Endpoint | Result |
|---|---|
| `GET /api/health` | 200 DEGRADED, honest component detail |
| `POST /api/auth/setup` (weak/valid) | 422 / 200 |
| `POST /api/auth/login` (wrong/valid) | 401 / 200 |
| `POST /api/auth/logout` | 200 revoked; subsequent 401 |
| `GET /api/learning` (unauth/auth) | 401 / 200 |
| `GET /api/instruments?limit=5` | 200, 43 instruments |
| `GET /api/market-data/overview` | 200 |
| `GET /api/kronos?symbol=NIFTY50&horizon=5` | 200, STATISTICAL labelled |
| `POST /api/fno/analyze` (greeks) | 200, per-leg + portfolio Greeks |
| `POST /api/decision/evaluate` | 200 NO_TRADE with full stages |
| `POST /api/backtest` ×4 strategies | 200, persisted runs |
| `POST /api/paper/orders` (normal/oversized) | 200 FILLED / 422 RISK_BLOCKED |
| `POST /api/risk/kill` engage/disengage | 200 / 200; order 423 while engaged |
| `GET /api/risk/alerts` | 200 exposure + kill state |
| `GET /api/providers` | 200, 8 disabled adapters |
| `GET /api/telegram` | 200 configured:false |
| `GET /api/office/state`, `/scheduler`, `/workflows` | 200, running |
| `GET /api/models`, `/strategies`, `/approvals` | 200, empty/scaffold |
| `GET /api/mcp/market-data` (no token) | **401** |

Negative behaviour: CSRF wrong Origin → 403; malformed/empty risk PUT → 400; unsupported methods → 405/400; MCP without token → 401.

## 2. Database

| Check | Result |
|---|---|
| Prisma schema validation | PASS |
| Fresh migration | PASS (213 statements, 91 tables incl. FTS) |
| Integrity check | `ok` |
| Foreign-key violations | 0 (`PRAGMA foreign_key_check`) |
| Backup via SQLite backup API + restore | PASS, integrity ok, row counts preserved |
| Upgrade migration on copy of production DB | PASS, 91 tables, 3 rows before/after, no diffs |
| Duplicate/idempotency at DB level | PASS (unique keys + tests) |
| Production DB contents | **only 3 rows** — no owner, orders, trades or learning history |

Caveat: a raw SQLite connection reports `PRAGMA foreign_keys=0` (SQLite's per-connection default). Prisma may enable enforcement on its own connections, but this could not be proven from outside; the app never sets the pragma itself. All FK checks were clean, yet explicit `PRAGMA foreign_keys=ON` at boot would make enforcement verifiable.

## 3. Gaps

| ID | Severity | Finding |
|---|---|---|
| API-01 | Medium | Only ~24 of 93 routes were exercised; the rest are inventoried, not tested. |
| API-02 | Medium | No PostgreSQL mode: schema/provider is SQLite only, while the brief asks for separate production-mode verification. |
| API-03 | Medium | No rate-limit test was performed (proxy has buckets but throttling was not induced). |
| API-04 | Low | `GET /api/risk/config` is 405 and `PUT` with empty body 400; inconsistent method semantics. |
| DB-01 | Low | Explicit `PRAGMA foreign_keys=ON` is absent from boot; enforcement relies on the Prisma engine. |
| DB-02 | Low | The shipped production DB is effectively empty; there is no populated dataset for acceptance. |

## 4. Classification

| Area | Status |
|---|---|
| Route inventory | PASS |
| Auth/CSRF/typed errors on tested routes | PASS |
| SQLite migrations/integrity/backup/upgrade | PASS |
| PostgreSQL | NOT_IMPLEMENTED |
| Full API coverage | PARTIAL |
| Rate limiting | NOT_TESTED |
