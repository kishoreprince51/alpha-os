# Independent Audit — Tool Execution Log

Date: 2026-12-21.

| Command | Result |
|---|---|
| `bunx tsc --noEmit` | exit 0 |
| `cd engine && ../experiments/alpha_engine_venv/Scripts/python.exe -m pytest tests/ -q` | 546 passed, 206.26s |
| `bun scripts/test_backtest_verdict.ts` | 32 passed, 0 failed |
| `bun scripts/test_auth_unit.ts` | 28 passed after copying a migrated test database |
| `bun scripts/api_test.mjs` | 5 passed, 13 failed, then TypeError |
| `bun audit/route_guard_audit.mjs` | 174 route files, 131 ownerGuard, 42 NONE, 1 mcpAuthorized |
| `curl POST /api/governance/authorize-live` anonymous | HTTP 401 |
| `curl POST /api/capital/live` anonymous | HTTP 401 |
| Authenticated forged authorization test | `authorized: true` for all flags true |
| `bun run build` | not completed, stopped |
| Playwright smoke test | login 200, health 200, root timeout |
| Secret scan | no hardcoded secrets found |

No live orders were placed. No production data was changed. No broker API was called.
