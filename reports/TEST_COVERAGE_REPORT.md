# Test Coverage Report

**Date:** 2026-12-22

## Executed

| Suite | Command | Result |
|---|---|---|
| Engine paper charges | `cd engine && python -m pytest tests/test_paper_charges_normalization.py -q` | 29 passed, 1.05s |
| Engine paper+risk | `cd engine && python -m pytest tests/test_paper*.py tests/test_risk*.py -q` | 95 passed, 0.97s |
| Full engine (prior session) | `cd engine && python -m pytest tests/ -q` | 575 passed, 1 warning, 1189.54s |
| TypeScript | `node node_modules/typescript/bin/tsc --noEmit` | exit 0 |
| Production build | `bun run build` | exit 0 |
| DB migration (fresh) | `DATABASE_URL=file:../db/test-verify.db bun run scripts/db_migrate.ts` | 368 stmts, integrity ok |
| DB migration (rerun) | same | 12 stmts, integrity ok |
| Auth flow | curl | 401 unauth, login 200, orders 200 |
| Paper order | curl | risk-blocked as expected |

## Not executed

- Playwright E2E: not installed (no lockfile entry). Marked NOT VERIFIED.
- api_test.mjs: stale (expects removed open-access auth model). Not a valid gate for secured build.
- Performance benchmarks: not measured this session.
- Full engine suite this session: not re-run (prior session: 575 passed).