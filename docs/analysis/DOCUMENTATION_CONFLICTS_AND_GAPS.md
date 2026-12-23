# Documentation Conflicts and Gaps — Alpha OS

Date: 2026-12-23.
Phase: Phase 0 — Complete Alpha OS Documentation Review.
Repository: https://github.com/kishoreprince51/alpha-os

## 1. Conflicting Architectural Decisions

### 1.1 Authentication Model

- ARCHITECTURE.md §8 states: "No authentication in v1 by design (single-operator desktop deployment); the server binds localhost behind the app shell."
- IMPLEMENTATION_ROADMAP.md Stage 2 requires: "Owner authentication: bootstrap-token → password → session cookie; middleware guards /api/*"
- EXISTING_FEATURE_AUDIT.md states: "Authentication: none (next-auth dep unused) — ABSENT" (audited 2026-12-18)
- EXISTING_SYSTEM_AUDIT.md states: "Authentication: owner auth (bootstrap token → password → session cookie), edge proxy gate, RBAC OWNER/SYSTEM, rate limiting, CSRF same-origin check" (audited 2026-12-18)
- API_DOCUMENTATION.md states: "Security model (v1): single-operator, localhost deployment. A public deployment MUST add authentication first."
- Current code (api_test.mjs, route.ts): ownerGuard protects 132 of 175 routes; login API exists; session cookies used.

CONFLICT: ARCHITECTURE.md and API_DOCUMENTATION.md describe v1 as having NO authentication, while the actual implementation HAS owner authentication with ownerGuard, session cookies, rate limiting, and CSRF protection. The docs were written for an earlier version and not updated to reflect the auth implementation.

### 1.2 Agent Count

- ARCHITECTURE.md §2: 11 agents (A through K)
- FEATURES.md §A.9: "Multi-agent committee (§3, 11 agents) — VERIFIED"
- ALPHA3_REPORT.md §3: 19 departments, 51 agents
- EXISTING_SYSTEM_AUDIT.md §11: "Alpha roster: 57 employees (test assertion updated)"
- ALPHA3_PLAN.md §1: "Expanded to 19 departments, ~51 agents; all 13 roles preserved"

CONFLICT: Multiple documents reference different agent counts (11, 13, 15, 51, 57) depending on which version of the document was last updated. The roster grew from 13 (v1) to 15 (Stage 8) to 51 (Alpha 3.0) to 57 (test assertion).

### 1.3 Test Count

- TESTING_REPORT.md (2026-11-11): "52 passed, 0 failed" engine tests, "36 checks passed" API tests
- FEATURES.md (2026-11-11): "52 pytest + 36-check API suite"
- EXISTING_SYSTEM_AUDIT.md (2026-12-18): "Engine tests: ~22 test files. TS typecheck: clean. Build: success."
- IMPLEMENTATION_STATUS.md (2026-12-21): "full engine suite 546 passed"
- ALPHA3_REPORT.md (2026-12-07): "Engine pytest (58 legacy + 4 new intraday tests) — 62/62 PASS"
- TESTING_REPORT.md (2026-12-06 remediation): "Python engine: 231 passed"
- Current actual: 575 passed (verified in this remediation cycle)

CONFLICT: Test counts vary wildly across documents (52, 58, 62, 231, 546, 575) because each document was written at a different point in time. None of the older documents have been updated to reflect the current count.

### 1.4 API Route Count

- API_DOCUMENTATION.md (2026-11-11): references ~93 routes
- EXISTING_SYSTEM_AUDIT.md (2026-12-18): "API routes: 93. Verb handlers: 137."
- Current actual: 175 route files, 248 handlers (verified in this remediation cycle)

CONFLICT: Route count has grown from 93 to 175 but documentation still references 93.

### 1.5 Database Model Count

- EXISTING_SYSTEM_AUDIT.md (2026-12-18): "Prisma models: 85."
- ALPHA3_REPORT.md (2026-12-07): "15 new Prisma models" added
- Current actual: unknown exact count (not re-verified in this cycle)

NOTE: The 85 count may be outdated if Alpha 3.0 added 15 more models.

### 1.6 SQLite vs PostgreSQL

- ARCHITECTURE.md: "SQLite (not Postgres/Redis) — chosen deliberately for zero-config local runs"
- IMPLEMENTATION_ROADMAP.md Stage 11: "PostgreSQL for multi-worker writes" listed as deferred
- EXISTING_SYSTEM_AUDIT.md §10: "No PostgreSQL migration: documented/deferred (SQLite v1)"
- FEATURES.md §D.2: "Postgres + Redis — SQLite chosen for zero-config Windows runs"

NO CONFLICT: All documents agree SQLite is the choice for v1 with PostgreSQL as a future option. This is consistent.

### 1.7 Live Trading Status

- ARCHITECTURE.md: "live trading is hard-disabled in code until the operator completes the SEBI/broker algo checklist"
- RISK_MANAGEMENT.md: "LIVE_TRADING_ENABLED=false and no order ever leaves the paper seam"
- COMPLIANCE_CHECKLIST.md: "Live trading hard-disabled in code"
- AGENTS.md: "Live trading stays disabled by default (paper trading default)"
- All documents consistently state live trading is disabled.

NO CONFLICT: Consistent across all documents.

### 1.8 Data Honesty Labels

- ARCHITECTURE.md §4: "Every value displayed carries a source badge (MOCK / UNOFFICIAL / LIVE)"
- RISK_MANAGEMENT.md §5: "Sizing/valuation/exit triggers use labeled prices (MOCK/LIVE) only — never UNOFFICIAL Yahoo values"
- COMPLIANCE_CHECKLIST.md §2: "MOCK data clearly labeled", "UNOFFICIAL Yahoo labeling"
- FEATURES.md: "MOCK data with visible label — enforced everywhere"

NO CONFLICT: Consistent across all documents.

## 2. Different Descriptions of the Same Feature

### 2.1 Committee Pipeline

- ARCHITECTURE.md §2: describes 11 agents (A-K) with a specific graph flow
- FEATURES.md §A.9: "Full graph runs end-to-end (browser + API): 6 analysts → LLM bull/bear debate (4 GLM calls, mode=LLM observed) → risk gate → Red Team → Master"
- EXISTING_FEATURE_AUDIT.md: "Committee decision pipeline: 6 deterministic analysts → weighted vote → LLM bull/bear debate w/ template fallback → deterministic draft → Python risk gate → red team → master decision"
- ALPHA3_REPORT.md: "Committee pipeline with risk gate + red team; preserved; becomes the cross-department decision organ"

All describe the same pipeline but with different emphasis and agent counts. ARCHITECTURE.md uses the letter-based naming (A-K) while others use role-based descriptions.

### 2.2 Paper Trading

- ARCHITECTURE.md §5: "Seams (Lean-inspired): quote source → order validator → fill model (slippage + charges) → position keeper → risk gate"
- FEATURES.md §A.13: "Simulated fills (seeded, deterministic), charge model (STT/GST/stamp/txn/SEBI/brokerage — pytest), slippage, positions, journal, snapshots, equity curve"
- API_DOCUMENTATION.md: "GET /paper/portfolio → {account:{capital,cash,marketValue,equity,...}, positions, equityCurve, label:\"SIMULATED…\"}"
- EXISTING_FEATURE_AUDIT.md: "Paper trading: risk-gated fills, charges, idempotency, snapshots, kill switch — WORKS"

All consistent in substance but different in detail level. No actual conflicts.

### 2.3 Risk Engine

- RISK_MANAGEMENT.md: detailed sizing contract, deterministic gate checks, kill switch, capital survival
- ARCHITECTURE.md §3: summary of risk engine checks and kill switch
- FEATURES.md §A.11: "17 pytest tests: all limits, kill switch, halts, cap-adjusted sizing (never up), no-martingale assertion, geometry/R:R gates, capital-survival stress"
- EXISTING_FEATURE_AUDIT.md: "Independent risk firewall: engine/alpha/risk.py pure functions; binding verdict; leverage impossible; kill switch — WORKS"

All consistent. RISK_MANAGEMENT.md is the most detailed.

## 3. Outdated Implementation Instructions

### 3.1 Testing Commands

- TESTING_REPORT.md (2026-11-11): "npm run test:engine (cd engine && pytest -q) — 52 tests"
- AGENTS.md §5: "Engine tests: cd engine && python -m pytest tests/ -q"
- Current: Engine tests require `.venv/Scripts/python.exe` (system Python lacks pandas). Command should be `.venv/Scripts/python.exe -m pytest tests/ -q` from engine/ directory.
- The `python` command resolves to system Python which lacks pandas, causing collection failure.

### 3.2 API Test Command

- TESTING_REPORT.md: "npm run test:api — 36-check integration suite against the running server"
- Current: `bun run scripts/api_test.mjs` (requires authentication; rate-limited)
- The test suite has been updated for the new auth model but requires valid owner credentials.

### 3.3 Database Migration

- ARCHITECTURE.md: "Migrations: prisma migrate (dev uses db push for speed; production path documented)"
- EXISTING_SYSTEM_AUDIT.md: "db push" for dev, "db:migrate" for production
- Current: `bun run db:migrate` and `bun run db:check` (per AGENTS.md and deployment docs)
- No conflict, but the exact commands should be verified against package.json.

### 3.4 Windows Setup

- WINDOWS_SETUP.md referenced in ALPHA3_REPORT.md §19
- setup.ps1 and start.ps1 exist in root
- scripts/windows/ contains install_windows.bat and start_windows.bat
- No conflict, but setup instructions may be outdated relative to current auth model.

## 4. Requirements Without Corresponding Documentation

### 4.1 API Route Security Matrix

- The security matrix (docs/security/API_ROUTE_SECURITY_MATRIX.md) was generated during remediation
- No original documentation describes the guard classification system (ownerGuard vs PUBLIC vs mcpAuthorized)
- The matrix shows 175 routes with 132 ownerGuard, 42 PUBLIC, 1 mcpAuthorized
- No documentation explains why specific routes are PUBLIC vs ownerGuard

### 4.2 Remediation Audit Reports

- docs/audit/REMEDIATION_BASELINE.md, FINAL_REMEDIATION_REPORT.md, FINAL_ACCEPTANCE_REPORT.md, E2E_TEST_RESULTS.md, KNOWN_LIMITATIONS.md
- These were created during the remediation phase and are not referenced in any original documentation
- No documentation describes the audit process or remediation methodology

### 4.3 Alpha 3.0 Database Schema

- ALPHA3_REPORT.md mentions 15 new Prisma models
- No dedicated schema documentation for the Alpha 3.0 models
- No migration guide for the Alpha 3.0 schema changes
- The prisma/schema.prisma file is the only source of truth

### 4.4 Senior Trader Decision Engine

- FEATURES.md describes the decision engine in detail
- API_DOCUMENTATION.md has a section on decision flow endpoints
- No dedicated TRD or specification document for the decision engine
- The 13-stage validation pipeline is documented in STRATEGY_VALIDATION_13_STAGE_MAPPING.md

### 4.5 Repository Sync

- REPOSITORY_SYNC_ARCHITECTURE.md, REPOSITORY_SYNC_GUIDE.md, REPOSITORY_UPDATE_REPORT.md
- These document the sync system but are not referenced in the main ARCHITECTURE.md
- No integration with the main architecture diagram

## 5. Features Documented as Complete Without Implementation Evidence

### 5.1 Strategy Tournament

- FEATURES.md: "SCAFFOLD — StrategyRecord table + seeded candidates (real rows, PENDING) + UI page + designed walk-forward/cost-adjusted contract. Engine harness NOT built (roadmap in Backtesting Lab)"
- FEATURES.md §D.4: "Backtesting laboratory & tournament scoring — scaffolds with real candidate records"
- IMPLEMENTATION_STATUS.md: "Phase 3 — Unified Strategy Validation: IMPLEMENTED / TESTED"
- CONFLICT: FEATURES.md says scaffold (not implemented), IMPLEMENTATION_STATUS.md says implemented/tested. The truth is somewhere in between — the validation kernel exists but real strategy paper qualification has NOT been achieved.

### 5.2 Broker Adapters

- FEATURES.md §A.1: "Kite/Angel/Upstox adapters (IMPLEMENTED, inert without keys — by design)"
- EXISTING_SYSTEM_AUDIT.md §3: "Indian broker adapter: abstract interface not implemented; no live broker. Paper trading only."
- CONFLICT: FEATURES.md says adapters are implemented (inert without keys), while EXISTING_SYSTEM_AUDIT.md says the abstract interface is not implemented. The truth is that adapter code exists but is not fully functional.

### 5.3 Telegram Inbound

- ALPHA3_REPORT.md §5: "Two-way channel... inbound long-poll worker started at server boot; every sender authenticated"
- EXISTING_SYSTEM_AUDIT.md §3: "Telegram inbound: outbound works; inbound polling/owner commands partial."
- EXISTING_FEATURE_AUDIT.md: "Telegram outbound: WORKS. Inbound: no inbox/commands; no owner identity verification"
- CONFLICT: ALPHA3_REPORT.md claims full two-way Telegram, while other audits say inbound is partial. The Alpha 3.0 report may be overstating completeness.

### 5.4 Observability

- IMPLEMENTATION_ROADMAP.md Stage 11: "Structured logs, metrics endpoint, dead-letter dashboard, incident table"
- EXISTING_SYSTEM_AUDIT.md §10: "No automated backups tested. No CI security scanning. UI gaps for new analytics."
- EXISTING_FEATURE_AUDIT.md: "Health/observability: /api/health — PARTIAL. No queue depth, task durations, token usage, CPU/mem/disk"
- CONFLICT: Roadmap says observability should be implemented, but audits say it's only partial (health endpoint only).

## 6. Implemented Capabilities Missing from Documentation

### 6.1 Owner Authentication System

- The auth system (ownerGuard, session cookies, rate limiting, CSRF, login/logout/setup) is implemented and tested (28 auth tests)
- ARCHITECTURE.md §8 still says "No authentication in v1 by design"
- API_DOCUMENTATION.md still says "single-operator, localhost. A public deployment MUST add authentication first"
- These docs need updating to reflect that auth IS implemented

### 6.2 API Route Security Matrix

- 175 route files, 248 handlers classified (ownerGuard=132, PUBLIC=42, mcpAuthorized=1)
- No original documentation describes this classification
- The matrix was generated during remediation and is the first documentation of this

### 6.3 Remediation Audit Process

- The entire remediation process (IA-001 through IA-005, security matrix, audit reports) is undocumented in the original docs
- Only the remediation-specific docs (docs/audit/) describe this

### 6.4 Senior Trader Decision Engine Endpoints

- API_DOCUMENTATION.md has a section on decision flow
- But the full set of endpoints (/api/decision/evaluate, /api/decision/checklist, /api/decision/sizing, /api/trades, /api/trades/events, /api/review, /api/risk/exposure, /api/risk/alerts, /api/fno/analyze) is not fully documented in the main API docs
- Some endpoints are documented in API_DOCUMENTATION.md but others may be missing

### 6.5 Alpha 3.0 Frontend Pages

- ALPHA3_REPORT.md §15 lists new views (Skills Intelligence Centre, Agent Training Centre, GitHub Repository Intelligence, Approval Centre, Daily Budget Management, Department HQ, CEO ↔ Managers communication, Decision Ledger, Intraday Research Desk)
- These are not documented in the main ARCHITECTURE.md or FEATURES.md
- No screenshots or UI documentation in the main docs

## 7. Duplicate and Redundant Documentation

### 7.1 Multiple Audit Reports

- ALPHA_OS_AUDIT.md, ALPHA_OS_BASELINE_AUDIT.md, ALPHA_OS_EXISTING_CAPABILITY_AUDIT.md, EXISTING_SYSTEM_AUDIT.md, EXISTING_FEATURE_AUDIT.md
- These overlap significantly in scope and content
- Some were written at different times (Nov 2026 vs Dec 2026) and contain conflicting information

### 7.2 Multiple Testing Reports

- TESTING_REPORT.md (2026-11-11, v1)
- TESTING_REPORT.md (2026-12-06 remediation)
- TEST_REPORT.md (2026-12-18, QuantDinger integration)
- TEST_REPORT.md (2026-12-21, Phase 3)
- These reference different test suites and counts

### 7.3 Multiple Security Audits

- SECURITY_AUDIT.md, SECURITY_AND_RISK.md, SECURITY_AUDIT_INTEGRATIONS.md
- INDEPENDENT_AUDIT_SECURITY_REPORT.md, INDEPENDENT_AUDIT_* (12+ files)
- PHASE_2A_SECURITY_AND_LICENSE_REVIEW.md, PHASE_2B_SECURITY_REVIEW.md, PHASE_3_SECURITY_AND_RISK_REVIEW.md
- Significant overlap in scope

### 7.4 Multiple Strategy Documents

- STRATEGY_CATALOG.md, STRATEGY_REGISTRY_DESIGN.md, STRATEGY_COMPATIBILITY_MATRIX.md, STRATEGY_SOURCE_REGISTER.md, STRATEGY_VALIDATION_REPORT.md, STRATEGY_VALIDATION_13_STAGE_MAPPING.md, STRATEGY_VALIDATION_13_STAGE_IMPLEMENTATION.md, STRATEGY_VALIDATION_TEST_MATRIX.md, STRATEGY_DRIFT_REPORT.md, STRATEGY_EVOLUTION_GUIDE.md, STRATEGY_IMPORT_REPORT.md, STRATEGY_LICENSE_AUDIT.md, STRATEGY_PERFORMANCE_REPORT.md, STRATEGY_PRESENCE_COMPARISON.csv
- 14+ strategy-related documents with overlapping content

### 7.5 Multiple Phase Reports

- PHASE_2A_* (5 files), PHASE_2B_* (5 files), PHASE_3_* (4 files), PHASE_4_PRECONDITION_AUDIT.md, PHASE_5_PRECONDITION_AUDIT.md, PHASE_6_PRECONDITION_AND_OWNER_APPROVAL_AUDIT.md
- These are sequential phase reports with overlapping baseline information

### 7.6 API Anything Documents

- 11 API_ANYTHING_* files documenting an "API Anything" integration
- These appear to be a separate audit/integration effort
- Unclear relationship to the main Alpha OS documentation

## 8. Documentation Gaps (Missing Documentation)

### 8.1 No Central Documentation Index

- SKILLS_INDEX.md exists but there is no comprehensive documentation index
- No master list of all documentation files with their purpose and status
- No cross-referencing between related documents

### 8.2 No Documentation Versioning

- Documents do not have version numbers or clear "last updated" timestamps
- Some documents have dates, others don't
- No changelog for documentation updates

### 8.3 No Documentation for New Features

- Senior Trader Decision Engine (2026-12-07) is documented in FEATURES.md and API_DOCUMENTATION.md but has no dedicated TRD
- Alpha 3.0 (2026-12-07) has ALPHA3_PLAN.md and ALPHA3_REPORT.md but no dedicated architecture document
- Repository Sync system has dedicated docs but is not in main ARCHITECTURE.md
- Skills Manager has dedicated docs but is not in main ARCHITECTURE.md

### 8.4 No Deployment Documentation

- Docker deployment is documented in docker-compose.yml and Dockerfile
- No comprehensive deployment guide (except WINDOWS_SETUP.md)
- No production deployment checklist
- No monitoring/alerting documentation
- No backup/restore documentation (mentioned in roadmap but not implemented)

### 8.5 No Data Migration Documentation

- Database schema changes are documented in phase reports
- No dedicated migration guide
- No rollback procedures for schema changes
- No data seeding documentation (beyond seed.ts references)

### 8.6 No Performance Documentation

- No performance benchmarks or SLAs documented
- No resource usage guidelines
- No scaling recommendations
- NAUTILUS_RESOURCE_BENCHMARK.md exists but is specific to NautilusTrader

### 8.7 No User Guide

- No end-user documentation for the dashboard
- No troubleshooting guide
- No FAQ
- OFFICE_UI_GUIDE.md exists but is specific to the office UI

## 9. Conflicts Summary Table

| # | Conflict | Documents Involved | Severity | Resolution Needed |
|---|---|---|---|---|
| 1 | Auth model (no auth vs ownerGuard) | ARCHITECTURE.md, API_DOCUMENTATION.md vs actual code | High | Update docs to reflect implemented auth |
| 2 | Agent count (11 vs 51 vs 57) | ARCHITECTURE.md, FEATURES.md, ALPHA3_REPORT.md, EXISTING_SYSTEM_AUDIT.md | Medium | Clarify which count is current |
| 3 | Test count (52 vs 575) | TESTING_REPORT.md, FEATURES.md, IMPLEMENTATION_STATUS.md | Medium | Update all test counts to current |
| 4 | API route count (93 vs 175) | API_DOCUMENTATION.md, EXISTING_SYSTEM_AUDIT.md | Medium | Update route counts |
| 5 | Strategy Tournament status (scaffold vs implemented) | FEATURES.md vs IMPLEMENTATION_STATUS.md | Medium | Clarify actual status |
| 6 | Broker adapters (implemented vs not implemented) | FEATURES.md vs EXISTING_SYSTEM_AUDIT.md | Medium | Clarify actual status |
| 7 | Telegram inbound (full vs partial) | ALPHA3_REPORT.md vs EXISTING_SYSTEM_AUDIT.md | Medium | Verify and update |
| 8 | Observability (implemented vs partial) | IMPLEMENTATION_ROADMAP.md vs audits | Low | Update roadmap status |
| 9 | DB model count (85, possibly outdated) | EXISTING_SYSTEM_AUDIT.md | Low | Re-verify count |

## 10. Features Requiring Source-Code Verification

The following documented features should be verified against actual source code:

1. **Authentication system** — Verify ownerGuard implementation, session management, rate limiting, CSRF
2. **Committee pipeline** — Verify 11-agent graph, grounding audit, LLM fallback
3. **Risk engine** — Verify all checks, kill switch, sizing contract
4. **Paper trading** — Verify fill simulation, charges, idempotency, reconciliation
5. **Backtesting** — Verify event-sequenced execution, multi-symbol, costs
6. **Market data** — Verify provider abstraction, freshness, honesty labels
7. **F&O research** — Verify greeks, chain metrics, payoff calculator
8. **Quant walk-forward** — Verify ensemble, NO_EDGE verdict, Brier score
9. **Agent Performance Leaderboard** — Verify prediction settlement, scoring formula
10. **Capital Survival Engine** — Verify stress calculations
11. **Event Calendar** — Verify proximity engine, gap-risk flags
12. **Post-Trade Forensics** — Verify report structure
13. **Market Regime Detection** — Verify classifier, strategy-fit
14. **Multi-Timeframe Confluence** — Verify alignment scoring
15. **Senior Trader Decision Engine** — Verify all endpoints and engine calls
16. **Alpha 3.0** — Verify 19 departments, Telegram two-way, Skills Intelligence, Budget, Decision Ledger
17. **Repository Sync** — Verify GitHub API integration, snapshot storage
18. **Skills Manager** — Verify discovery, evaluation, assignment, gaps
19. **Budget Management** — Verify enforcement in paper-order path
20. **Decision Ledger** — Verify outcome tracking

## 11. Documentation Quality Assessment

### Strengths
- Comprehensive coverage of architecture, features, risk, compliance
- Honest labeling of limitations and mock data
- Detailed API documentation with error codes
- Extensive testing reports with exact commands and results
- Clear regulatory compliance analysis
- Good separation of concerns (architecture vs features vs risk vs compliance)

### Weaknesses
- Many documents are outdated (test counts, route counts, agent counts)
- Conflicting information between documents written at different times
- No central documentation index
- No versioning or changelog for documentation
- Duplicate content across multiple audit reports
- Some documents reference features that have since been implemented
- No user guide or troubleshooting documentation
- No deployment or operations documentation (beyond Windows setup)
- No performance or scaling documentation
- Inconsistent use of status legends across documents

### Recommendations
1. Create a central documentation index (docs/INDEX.md or similar)
2. Update ARCHITECTURE.md and API_DOCUMENTATION.md to reflect current auth model
3. Update all test counts to current values (575 engine, 28 auth, etc.)
4. Update API route counts to current values (175 files, 248 handlers)
5. Clarify agent counts (51 after Alpha 3.0, not 11)
6. Consolidate duplicate audit reports
7. Add versioning and "last updated" dates to all documents
8. Create user guide and troubleshooting documentation
9. Create deployment and operations documentation
10. Add cross-references between related documents