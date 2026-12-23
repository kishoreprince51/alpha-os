# Master Remediation Register — Alpha OS

Date: 2026-12-23.
Branch: release/github-publication
HEAD: 765e650

## 1. Issue Register

### IA Issues (from master remediation prompt)

| ID | Source | File/Location | Problem | Severity | Status | Resolution |
|---|---|---|---|---|---|---|
| IA-001 | Master prompt §12 | src/app/api/governance/authorize-live/route.ts | Live authorization bypass — no ownerGuard, caller-supplied approval flags forwarded | Critical | **FIXED AND VERIFIED** | ownerGuard + strict zod (z.never on forged flags, .strict()); requestedBy derived server-side; 401/403/400 responses; audit event on rejection |
| IA-002 | Master prompt §12 | scripts/api_test.mjs | Stale API integration tests — written for older auth model, failed against new ownerGuard-protected routes | High | **FIXED AND VERIFIED** | Login step added, auth model checks updated, 3 stale checks fixed (login API, engine health path, leaderboard auth handling); 44/44 tests pass |
| IA-003 | Master prompt §12 | N/A (build) | Production build — verify it passes | Medium | **VERIFIED** | `bunx tsc --noEmit` exit 0; `bun run build` PASS (BUILD_ID RTtqsEp_yr3YmqsOLNYkG) |
| IA-004 | Master prompt §12 | Dashboard (browser) | Dashboard root timeout — not re-verified in browser | Medium | **CONFIRMED OPEN** | Not reproduced in browser; requires browser automation |
| IA-005 | Master prompt §12 | Dev server (HMR) | HMR/WebSocket errors — not addressed | Low | **CONFIRMED OPEN** | Not reproduced; dev-mode only, not production-affecting |

### Security Issues

| ID | Source | File/Location | Problem | Severity | Status | Resolution |
|---|---|---|---|---|---|---|
| SEC-001 | Code inspection | src/app/api/governance/authorize-live/route.ts | Live-trading bypass via caller-supplied approval flags | Critical | **FIXED** | Same as IA-001 |
| SEC-002 | Code inspection | 42 PUBLIC routes | Mutation routes classified as PUBLIC need manual review | Medium | **OPEN** | Review each route individually; reclassify if needed |
| SEC-003 | bun audit | Transitive deps | 5 transitive dependency vulnerabilities | Medium | **OPEN** | Audit in detail; update or replace affected packages |

### Code Quality Issues

| ID | Source | File/Location | Problem | Severity | Status | Resolution |
|---|---|---|---|---|---|---|
| CQ-001 | ESLint | Entire codebase | 56 lint errors (pre-existing) | Low | **OPEN** | Run ESLint to completion; fix errors |
| CQ-002 | TypeScript | N/A | Typecheck passes | — | **VERIFIED** | `bunx tsc --noEmit` exit 0 |

### Test Issues

| ID | Source | File/Location | Problem | Severity | Status | Resolution |
|---|---|---|---|---|---|---|
| TEST-001 | Test execution | engine/tests/ | Engine pytest: 575 passed | — | **VERIFIED** | All pass |
| TEST-002 | Test execution | scripts/test_auth.mjs | Auth tests: 28 passed | — | **VERIFIED** | All pass |
| TEST-003 | Test execution | scripts/api_test.mjs | API integration: 44 passed (after fix) | — | **VERIFIED** | All pass |
| TEST-004 | N/A | Browser | Browser E2E not run | High | **OPEN** | Requires browser automation |
| TEST-005 | N/A | Database | Backup/restore not exercised | Medium | **OPEN** | Requires test database setup |

### Documentation Issues

| ID | Source | File/Location | Problem | Severity | Status | Resolution |
|---|---|---|---|---|---|---|
| DOC-001 | Phase 0 analysis | Multiple docs | Outdated test counts (52 vs 575) | Medium | **DOCUMENTED** | Update counts in all affected docs |
| DOC-002 | Phase 0 analysis | Multiple docs | Outdated API route counts (93 vs 175) | Medium | **DOCUMENTED** | Update counts in all affected docs |
| DOC-003 | Phase 0 analysis | Multiple docs | Outdated agent counts (11 vs 51) | Medium | **DOCUMENTED** | Update counts in all affected docs |
| DOC-004 | Phase 0 analysis | ARCHITECTURE.md, API_DOCUMENTATION.md | Auth model described as "no auth" but auth is implemented | High | **DOCUMENTED** | Update docs to reflect implemented auth |
| DOC-005 | Phase 0 analysis | Multiple docs | Conflicting status reports (Strategy Tournament, broker adapters, Telegram inbound, observability) | Medium | **DOCUMENTED** | Verify and update statuses |

### Integration Issues

| ID | Source | File/Location | Problem | Severity | Status | Resolution |
|---|---|---|---|---|---|---|
| INT-001 | Code inspection | vendor/quantdinger | QuantDinger integration incomplete (Phases 5-7 blocked) | Low | **OPEN** | Requires credentials and infrastructure |
| INT-002 | Code inspection | Broker adapters | Broker adapters inert without credentials (by design) | Low | **OPEN** | Requires broker API credentials |
| INT-003 | Code inspection | Market data | No authorized live market data feed | Medium | **OPEN** | Requires data provider subscription |

## 2. Issue Disposition Summary

| Status | Count | IDs |
|---|---|---|
| Fixed and verified | 2 | IA-001, IA-002 |
| Verified (no fix needed) | 4 | IA-003, CQ-002, TEST-001, TEST-002, TEST-003 |
| Confirmed open | 2 | IA-004, IA-005 |
| Open (requires follow-up) | 11 | SEC-002, SEC-003, CQ-001, TEST-004, TEST-005, DOC-001-005, INT-001-003 |
| Documented (informational) | 5 | DOC-001 through DOC-005 |

## 3. Test Results

| Test Suite | Command | Passed | Failed | Status |
|---|---|---|---|---|
| Engine pytest | `.venv/Scripts/python.exe -m pytest engine/tests/ -q` | 575 | 0 | PASS |
| Auth tests | `bun run scripts/test_auth.mjs` | 28 | 0 | PASS |
| API integration | `bun run scripts/api_test.mjs` | 44 | 0 | PASS |
| Typecheck | `bunx tsc --noEmit` | — | — | PASS |
| Production build | `bun run build` | — | — | PASS |
| Lint | `bun run lint` | — | 56 errors | PARTIAL |
| Browser E2E | — | — | — | NOT RUN |
| DB backup/restore | — | — | — | NOT RUN |

## 4. Commit History

| Commit | Message | Pushed |
|---|---|---|
| d2c1f47 | Prepare Alpha OS for GitHub release | Yes |
| 09d71d5 | ci: fetch submodules and skip cache-dependent audit tests | Yes |
| 238d4d2 | test: hash QuantDinger sources by content, not line endings | Yes |
| 71ad836 | fix(security): close IA-001 live authorization bypass | Yes |
| eefa5fe | remediate: fix IA-001, repair api_test.mjs, regenerate audit docs | Yes |
| ea330af | docs: Phase 0 complete documentation review | Yes |
| 765e650 | fix(api_test): update 3 stale checks | Yes |

## 5. Final Status

**CONDITIONALLY READY** — All critical safety controls verified. Live trading disabled. Browser E2E and database recovery unverified. 56 lint errors and 5 transitive dependency vulnerabilities remain as documented limitations.