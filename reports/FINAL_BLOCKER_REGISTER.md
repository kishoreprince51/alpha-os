# Final Blocker Register

**Date:** 2026-12-22

| # | Severity | Blocker | Root cause | Status |
|---|---|---|---|---|
| 1 | P0 | Engine DOWN on first health probe | cold start race | Resolved (repeat probe UP) |
| 2 | P1 | Market data DEGRADED | external free providers unreachable | Open (external) |
| 3 | P2 | LLM NOT_CONFIGURED | no API keys | Open (optional) |
| 4 | P2 | Telegram NOT_CONFIGURED | no bot token | Open (optional) |
| 5 | P1 | api_test.mjs stale | expects removed open-access auth | Open (test rewrite needed) |
| 6 | P2 | Build traces db/ files | fs.existsSync in validation/runner.ts | Open (workaround: stop dev server) |
| 7 | P2 | No Playwright E2E | not installed | Open (lockfile change) |
| 8 | P3 | setuptools vulns | build tool only | Open (upgrade available) |
| 9 | P3 | Transitive npm vulns | prisma/sharp/eslint | Open (upgrade pending) |
| 10 | P0 | Live trading | by design disabled | Permanent (must stay disabled) |

## Verified gates

- TypeScript: pass.
- Production build: pass.
- DB migration: pass (idempotent).
- DB integrity: pass.
- Auth: pass (fail-closed).
- Paper order risk gate: pass.
- Engine tests: pass (29 + 95).

## Not verified gates

- Playwright E2E, performance benchmarks, concurrent orders under load, restart recovery of unfinished orders (not tested this session).