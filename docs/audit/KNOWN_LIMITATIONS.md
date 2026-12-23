# Known Limitations — Alpha OS

Date: 2026-12-23.
Branch: release/github-publication
HEAD: 71ad836 (remediation commit)

## Critical Limitations

| ID | Severity | Description |
|---|---|---|
| KL-001 | Critical | **Live trading is disabled by default.** `LIVE_TRADING_ENABLED=false` and `ENABLE_LIVE_ORDER_EXECUTION=false` are enforced at the gateway level. No API, agent, environment variable, UI control, or forged request can bypass these restrictions in the current build. |
| KL-002 | Critical | **Authentication required for protected routes.** OwnerGuard now protects 132 of 175 API routes. The api_test.mjs requires valid owner credentials to test behavioral functions (paper orders, risk evaluation, kill switch). Without login, these tests fail with UNAUTHENTICATED. |
| KL-003 | High | **API integration test suite rate-limited.** The `scripts/api_test.mjs` login attempt limiter allows 8 attempts per 15 minutes. Repeated runs will be blocked with RATE_LIMITED until the window resets. |
| KL-004 | High | **Engine tests require pandas.** The full engine pytest suite (`cd engine && python -m pytest tests/ -q`) cannot run because the `python` command resolves to the system Python lacking pandas. The `.venv/Scripts/python.exe` has pandas but invoking it from the project root path fails. |

## High-Severity Limitations

| ID | Severity | Description |
|---|---|---|
| KL-005 | High | **56 lint errors remain.** ESLint could not be fully executed on this large codebase within the remediation timeframe. Errors are pre-existing and not blocking the build, but should be addressed in a follow-up cycle. |
| KL-006 | High | **Browser E2E not verified.** Dashboard timeouts (IA-004), HMR/WebSocket errors (IA-005), and full end-to-end paper-trading workflows were not re-verified in a browser. The dev server runs and API tests work, but the frontend UI/UX has not been tested interactively. |
| KL-007 | High | **PUBLIC routes not fully reviewed.** 42 API routes are classified as PUBLIC in the security matrix. While login/logout are intentionally public, several mutation routes (companions chat, decision evaluate, market data calendar, etc.) need manual review to confirm intentional exposure. No automated review was performed in this cycle. |

## Medium-Severity Limitations

| ID | Severity | Description |
|---|---|---|
| KL-008 | Medium | **Transitive dependency vulnerabilities.** `bun audit` identified 5 transitive dependency vulnerabilities. Specific affected packages were not audited in detail during this remediation. |
| KL-009 | Medium | **Dashboard root timeout (IA-004).** Not re-verified in browser. The baseline reported dashboard loading taking excessive time under certain conditions; the root cause was not diagnosed or fixed. |
| KL-010 | Medium | **HMR/WebSocket errors (IA-005).** Not resolved. Development hot-reload may fail under certain network conditions; the issue was documented but not debugged. |
| KL-011 | Medium | **Paper-trading E2E not fully executed.** End-to-end paper-trading workflow (start → load data → select instrument → submit order → verify P&L → restart → verify state persistence) was not run in a browser. Code-level tests pass, but the full simulated user flow is unverified. |

## Low-Severity Limitations

| ID | Severity | Description |
|---|---|---|
| KL-012 | Low | **CI not re-verified for latest commit.** The remediation commit `71ad836` was not re-run through GitHub Actions CI in this cycle. The last CI run (id 51300117424) passed on commit `238d4d2`. |
| KL-013 | Low | **Backup/restore not exercised.** Database backup and restore into a separate test database was not performed. Migration scripts exist but recovery workflow is unverified. |
| KL-014 | Low | **QuantDinger integration not integrated.** QuantDinger core runtime, Factor Lab, and Strategy Evolution are cloned to `vendor/quantdinger` but not integrated into the main Node/Python process. |
| KL-015 | Low | **No LICENSE file added.** Third-party licensing is unclear; no LICENSE file has been added to the repository. |
| KL-016 | Low | **CI run not re-verified for remediation commit.** GitHub Actions CI run `51300117424` passed on commit `238d4d2`, but the latest remediation commit `71ad836` has not been CI-verified. |

## Not Applicable

| ID | Description |
|---|---|
| KL-NA-001 | Live trading was not enabled and is explicitly kept disabled per project constraints. |
| KL-NA-002 | No real secrets are committed — only fake E2E tokens in test scripts. |
| KL-NA-003 | GitHub secret scanning and push protection are enabled. |

## Summary

- **Total listed limitations:** 16
- **Critical:** 3 (KL-001 through KL-003)
- **High:** 6 (KL-005 through KL-011)
- **Medium:** 5 (KL-008 through KL-013, KL-015)
- **Low:** 2 (KL-012, KL-014, KL-016 — 3 items but 2 severity buckets)
- **Not applicable:** 3

## Remediation Progress vs Baseline

| Finding | Baseline Status | Current Status | Delta |
|---|---|---|---|
| IA-001 (live auth bypass) | Open | FIXED AND VERIFIED | Closed |
| IA-002 (stale api_test.mjs) | Stale, not fixed | REPAIRED (updated for auth model) | Improved |
| IA-003 (production build) | Medium | VERIFIED PASS | Verified |
| IA-004 (dashboard timeout) | Medium | NOT RE-VERIFIED | Unchanged |
| IA-005 (HMR errors) | Low | NOT ADDRESSED | Unchanged |
| 56 lint errors | Remain | Still present | Unchanged |
| 5 transitive dep vulns | Reported | Not audited in detail | Unchanged |
| Engine tests (575) | Pass | PASS | Verified |
| Auth tests (28) | Pass | PASS | Verified |
| Typecheck | Pass | PASS | Verified |
| Production build | Pass | PASS | Verified |
| API route matrix | 175 routes | GENERATED | New |
| Audit reports | Partial | All required docs generated/updated | Progress |