# Part 6 — Master Defect Register (Parts 1–5 consolidated)

**Branch:** release/github-publication  
**Audit date:** 2026-12-26

Severity scale: CRITICAL / HIGH / MEDIUM / LOW.  
Status: FIXED / PARTIAL / BLOCKED / OPEN / NOT APPLICABLE.

| ID | Sev | Affected feature | Evidence | Root cause | Required fix | Depends on | Owner skill | Test needed | Status |
|---|---|---|---|---|---|---|---|---|---|
| P3-01 | HIGH | Owner-level ₹1,000 capital constitution | `src/lib/capital/owner-constitution.ts` threw `ReferenceError` at load (circular import via `ledger.ts`) | Circular import / TDZ | Move constant to `constants.ts`; import decimal helpers directly | — | fullstack | `scripts/test_capital_limit.mjs` | FIXED (Part 3, `66c52da`) |
| P3-02 | LOW | Capital-limit test expected old code | `scripts/test_capital_limit.mjs` | Owner guard fires before per-account guard | Accept either rejection code | P3-01 | fullstack | same | FIXED (Part 3) |
| P4-01 | HIGH | Agent tool permissions | `canAgentInvokeTool` denied all enhanced agents; `checkAgentToolPermission` threw on array permissions | Two permission shapes; code only handled object booleans | Normalise both shapes; `deny` wins; execute/write imply read | — | security-engineering, ai-agent-development | `scripts/test_security_part4.mjs` | FIXED (Part 4, `5dde4fa`) |
| P4-02 | HIGH | `secret_access` permission | Explicit grant allowed secret tool | Restricted branch allowed grant before unconditional deny | Deny `secret_access` unconditionally in both checks | — | security-engineering | `scripts/test_security_part4.mjs` | FIXED (Part 4) |
| P6-01 | MEDIUM | CI coverage of Part 3/4 regression tests | `.github/workflows/ci.yml` did not run `test_capital_limit.mjs` or `test_security_part4.mjs` | New tests added after CI job was written | Add isolated-DB steps to `api-and-security-tests` job | — | production-operations | CI run on final commit | FIXED (Part 6) |
| P5-01 | MEDIUM | Frontend completeness (SMC/options visualization, drawing tools, replay, multi-chart) | `docs/PART2_ADVANCED_TRADING_HANDOFF.md`, `docs/FRONTEND_QA_REPORT.md` | Not implemented in Phase 1 | Implement later phase | — | fullstack | browser E2E | OPEN |
| P5-02 | MEDIUM | Tauri desktop app | `docs/PART2_ADVANCED_TRADING_HANDOFF.md` | Scaffold only | Backend lifecycle, installer, secure storage | — | desktop | install E2E | OPEN |
| P3-03 | HIGH | MTF (Margin Trading Facility) | Code search: no MTF implementation | Not built | Build eligibility, interest, margin call, ledger | — | python-backend | unit tests | NOT DONE (reported) |
| P2-01 | MEDIUM | Platform connectors (HeatCharting, TheFreeChart, Dukascopy, GoCharting, OpenMarket, Vela) | `docs/PART2_PLATFORM_INTEGRATION_MATRIX.md` | No lawful API / access only | Build only with lawful access | external | advanced-systems | connector E2E | BLOCKED |
| P1-01 | MEDIUM | Qdrant vector store | `docs/PART1_CORE_FOUNDATION_HANDOFF.md` | Qdrant not installed on host | Owner installs Qdrant | owner action | production-operations | status check | BLOCKED (SQLite fallback works) |
| P4-03 | MEDIUM | Audit-log DB-level immutability | `reports/PART4_SECURITY_AGENT_FORENSICS_AUDIT.md` | Append-only enforced in app only | Add DB trigger or signed hash chain | — | security-engineering | tamper test | OPEN |
| P6-02 | LOW | Provider/Ollama live verification | Part 1/3/4 reports | No credentials/live run | Verify with owner credentials | credentials | operations | live check | PARTIAL |
| P6-03 | LOW | Browser security E2E (penetration) | Part 4 report | Not executed | Add security browser E2E | — | security-engineering | Playwright security suite | OPEN |
| P6-04 | LOW | Performance under load | `reports/PERFORMANCE_TEST_REPORT.md` | No load tooling | Load test API + concurrent orders | tooling | performance | load test | NOT VERIFIED |
| P3-04 | LOW | F&O margin approximation | `engine/alpha/trade_decision/fno_strategy.py` | No SPAN scenario files | Integrate broker/exchange margin data | external | python-backend | reference cases | PARTIAL (labeled approximation) |
| P1-02 | LOW | VectorStore fallback | Part 1 handoff | Qdrant absent | Same as P1-01 | P1-01 | production-operations | status check | PARTIAL |

## Notes

- No CRITICAL-severity defect is open. Live trading remains disabled in code and CI env.
- Part 5 had no dedicated report file in the repo; frontend/Windows/operations/performance evidence is in `docs/FRONTEND_QA_REPORT.md`, `reports/WINDOWS_E2E_TEST_RESULTS.md`, `reports/19_PERFORMANCE_AND_RECOVERY_QA.md`, `reports/PERFORMANCE_TEST_REPORT.md`.
- This register is documentation only; no feature was removed to reduce defect count.
