# Master Remediation Register — Alpha OS

Date: 2026-12-23 (cycle completed 2026-12-24 IST).
Branch: `release/github-publication`.
Baseline commit before this cycle: `4f85053`.
Final commit SHAs and CI results: see `FINAL_ACCEPTANCE_REPORT.md`.

## 1. Remediation issues

| ID | Area | Location | Issue | Severity | Status | Evidence |
|---|---|---|---|---|---|---|
| IA-001 | Security | `src/app/api/governance/authorize-live/route.ts` | Live-authorization route lacked owner guard; caller-supplied approval flags accepted | Critical | **FIXED AND VERIFIED** | `ownerGuard` + `.strict()` zod with `z.never()` on forged flags; requester derived server-side; 401/403/400 covered by `test_public_routes.mjs` |
| IA-002 | Tests | `scripts/api_test.mjs` | Stale API tests from older auth model | High | **FIXED** | Login step added; assertions updated; see test report for current run |
| IA-003 | Build | production build | Verify typecheck + production build | Medium | **FIXED** | `bunx tsc --noEmit` exit 0; `bun run build` passes; `next.config.ts` now excludes `db/`, `data/`, `reports/`, `experiments/`, `docs/`, `.venv/`, `.git/`, `.next/` from standalone tracing so a transient SQLite WAL file cannot break the build |
| IA-004 | Performance | `/` dashboard | Previously reported root dashboard timeout | Medium | **RE-MEASURED** | Production browser E2E login→dashboard time recorded in `E2E_TEST_RESULTS.md`; dev-mode first-compile slowness is distinct from production |
| IA-005 | Dev server | `src/proxy.ts` matcher | Proxy intercepted `/_next/hmr` WebSocket → `ERR_INVALID_HTTP_RESPONSE` | Medium | **FIXED (code); not re-verified in dev server** | Matcher now excludes all `/_next/`; browser E2E ran against production build (no HMR path). Reproduce in `next dev` if needed. |
| IA-006 | DuckDB | `src/lib/duckdb_analytics.py` | Module was mostly empty stubs; docs overstated completion | High | **FIXED AND VERIFIED** | Rewritten pipeline (SQLite read-only export, validation, atomic Parquet, provenance, incremental watermark, recovery, concurrency). 11 tests; real sync exported 43 instruments / 21,471 accepted rows / 40 rejected malformed MOCK rows. See `docs/DUCKDB_PARQUET.md`. |
| IA-007 | Optuna | `src/lib/optuna_integration.py` | Returned `-100.0` on failure (looked like a valid score); synthetic data accepted; no holdout separation | High | **FIXED AND VERIFIED** | Rewritten: FAIL trials record error info, PRUNED trials record reasons, dataset/param validation, chronological split + embargo, holdout validation, overfitting diagnostics, safety flags false. 12 tests. See `docs/OPTUNA_INTEGRATION.md`. |
| IA-008 | Security | formerly PUBLIC API routes | Companion chat, decision, market-data, events, pipeline, governance, suggestions, PIA, OmniQuant routes were publicly callable | Critical | **FIXED AND VERIFIED** | All 169 route files have owner guards; 5 public + 1 MCP remain by design. `scripts/test_public_routes.mjs` (anonymous 401, cross-origin 403, forged body 400, owner 200). Matrix: `reports/API_93_ROUTE_COVERAGE.md`. |
| IA-009 | Security | `package.json` transitive deps | Five transitive vulnerabilities (deepmerge-ts, effect, semver and dependents) | High | **FIXED AND VERIFIED** | Overrides: `deepmerge-ts 8.0.3`, `effect 3.22.6`, `semver 7.8.6`; `bun audit` → No vulnerabilities found (checked 512 packages). |
| IA-010 | Code quality | repo-wide | 56 ESLint errors, 5 warnings | Medium | **FIXED** | 54 `react-hooks/set-state-in-effect` errors fixed by deferring effect-start state updates (queueMicrotask) or `useSyncExternalStore`; 2 `no-require-imports` fixed with static imports; warnings reduced to 2 (`market-lab.tsx` internal navigation + custom font warning). Final: 0 errors, 2 warnings, `bun run lint` exit 0. |
| IA-011 | Frontend | `office-app.tsx` / `alpha-app.tsx` | Full workstation `AlphaApp` unreachable; duplicate `skills` nav key mounted both SkillCenter and SkillsCentre | High | **FIXED AND VERIFIED (browser)** | Office has **Workstation** button; AlphaApp accepts `onBackToOffice` and shows an Office button; Company skill center key is `skill-center`, Skills Centre keeps `skills`. Browser E2E opens workstation views. |
| IA-012 | Accessibility | Office tabs, Avatar/DOM | Tabs had no ARIA roles/state | Low | **FIXED** | `role="tablist"`, `role="tab"`, `aria-selected`, `aria-current`. |
| IA-013 | Quant research | engine | No corporate-action adjustment utility; no breadth indicator module | Medium | **IMPLEMENTED AND TESTED** | `engine/alpha/corporate_actions.py` (5 tests), `engine/alpha/breadth.py` (3 tests) in `test_research_infra.py`. Ingestion/UI wiring remain gaps (see feature report). |
| IA-014 | CI | `.github/workflows/ci.yml` | Only typecheck/build + engine tests | High | **FIXED** | Added ESLint, `bun audit`, auth/API/security jobs, browser E2E with artifacts. See CI results in `FINAL_ACCEPTANCE_REPORT.md`. |
| IA-015 | Logout | `src/components/auth/sign-out.tsx` | Used full-page `window.location.assign` (lint warning + slower navigation) | Low | **FIXED** | Uses `useRouter().replace('/login')` + `refresh()`; browser E2E confirms redirect. |
| IA-016 | Dependencies build | `next.config.ts` | Standalone tracing copied the whole project including transient `db/custom.db-shm`, intermittently failing the standalone copy | Medium | **FIXED** | `outputFileTracingExcludes` added for local data/tooling folders. |

## 2. Items not fixed / not verified (honest)

| ID | Item | Status | Reason |
|---|---|---|---|
| GAP-001 | Corporate-action data ingestion | NOT IMPLEMENTED | No reliable corporate-action feed in this environment |
| GAP-002 | Options backtesting | NOT IMPLEMENTED | No options chain history; no fake chains added |
| GAP-003 | Point-in-time universe snapshots / delisted history | PARTIAL | Backtester supports membership; no history ingestion |
| GAP-004 | News ingestion from live source | NOT VERIFIED | No external provider configured; no fake news |
| GAP-005 | Side-by-side strategy comparison UI | PARTIAL | Engine comparison metrics exist; no verified comparison screen |
| GAP-006 | DuckDB/Optuna HTTP/UI exposure | NOT IMPLEMENTED | Python library/CLI only |
| GAP-007 | Dev-server HMR after proxy matcher fix | NOT RE-VERIFIED | E2E ran in production mode |
| GAP-008 | Database backup/restore drill | NOT RE-VERIFIED this cycle | No new evidence produced |
| GAP-009 | Mobile/tablet visual review of every inner view | NOT DONE | Browser E2E covers 1440×900 core flows |
| GAP-010 | RD-Agent / PyPortfolioOpt | BLOCKED | Environment limits (Docker on Windows; `cvxpy` unavailable) |
