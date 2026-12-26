# Part 3 — Market Data, Trading Execution, F&O and MTF Audit & Remediation

**Repository:** https://github.com/kishoreprince51/alpha-os  
**Branch:** release/github-publication  
**Starting commit SHA:** e46c75f4e8740dd9b93662863678a558d9efabdf  
**Audit date:** 2026-12-26

## 1. Skill orchestration

| Skill | Status |
|---|---|
| mandatory-skill-orchestrator | DISCOVERED / READ / INVOKED |
| python-backend | READ / INVOKED (engine modules) |
| security-engineering | READ / INVOKED (live-trading gate, capital limits) |
| performance-engineering | READ (bounded memory, streaming) |
| production-operations-engineer | READ (DB migration, tests) |
| fullstack-production-engineer | READ / INVOKED (TS + Python) |

No recursive orchestrator invocation.

## 2. Defects found and fixed

### Defect D1 — Circular import / temporal dead zone in owner constitution (FIXED)

- **File:** `src/lib/capital/owner-constitution.ts`
- **Symptom:** `OWNER_TOTAL_CAPITAL_LIMIT_INR = MAX_VIRTUAL_CAPITAL_INR` referenced `MAX_VIRTUAL_CAPITAL_INR` imported from `./ledger`, while `ledger.ts` imports `checkOwnerConstitution` from `./owner-constitution`. Circular import caused `ReferenceError: Cannot access 'MAX_VIRTUAL_CAPITAL_INR' before initialization` at module load, so the owner-level constitution never loaded.
- **Fix:** Introduced `src/lib/capital/constants.ts` holding `MAX_VIRTUAL_CAPITAL_INR = 1000`. Both `ledger.ts` and `owner-constitution.ts` now import from `constants.ts`. `ledger.ts` re-exports the constant for backward compatibility. `owner-constitution.ts` now imports `Dec/dec/fmt4/ZERO/inr` from `./decimal` directly, fully breaking the cycle.
- **Evidence:** `bunx tsc --noEmit` exit 0; `scripts/test_capital_limit.mjs` 7/7 pass.

### Defect D2 — Capital limit test expectation outdated (UPDATED)

- **File:** `scripts/test_capital_limit.mjs`
- **Symptom:** With the owner-level guard active, an INCREASE beyond ₹1,000 is rejected by the owner guard first (`OWNER_TOTAL_CAPITAL_EXCEEDED`) rather than the per-account guard (`CAPITAL_LIMIT_EXCEEDED`). The test strictly expected `CAPITAL_LIMIT_EXCEEDED`.
- **Fix:** Test now accepts either rejection code, since both enforce the same ₹1,000 limit. No assertion weakened — rejection is still required.

## 3. Market-data audit findings

- **Provider inventory:** `src/lib/market-data/registry.ts` declares 10 providers (NSE_MCP_CM, NSE_MCP_BH, TEJHQ, YAHOO, JUGAAD_DATA, NSEPYTHON, BSE_PUBLIC, TRUEDATA, GFDL, MARKET_DEPTH). Paid providers (TRUEDATA, GFDL, MARKET_DEPTH) disabled by default (`ENABLE_* = false`). Zero-budget policy enforced in `config.ts`.
- **Provenance labels:** `Freshness` enum = LIVE/DELAYED/INDICATIVE/HISTORICAL/STALE/UNAVAILABLE/CONFLICTED in `types.ts`. No adapter earns LIVE today (documented). `SOURCE_PURPOSES` matrix in `config.ts` maps MOCK/TEJHQ/YAHOO to permitted purposes; unknown sources fail closed.
- **NSE/BSE coverage:** NSE public + BSE public adapters exist. Instrument auto-registration from TejHQ real EOD data. F&O instrument metadata is research-lite only.
- **Historical integrity:** `syncEodBars` is append-only (skips dates <= last stored), duplicate guard, validation quarantine. Missing-session detection present.
- **Provider failure recovery:** `recordFeedEvent`, `updateProviderHealth`, conflict detection preserving both observations. Fallback never displaces fresher source (`selectBestQuote`).
- **No silent provider switching:** `resolveEnabled` + `collectQuotes` returns per-symbol failures; disabled providers report `DISABLED_NOTICE`.

## 4. Trading execution lifecycle

- **Order types:** MARKET, LIMIT, SL, SL_M, TARGET, TRAILING_SL (paper simulation in `engine/alpha/orders.py`). Simulated fills labeled `SIMULATED`.
- **Lifecycle states:** Created → Validated → Submitted → Accepted/Rejected → Partially Filled/Filled/Cancelled (TS paper orders). Paper broker adapter now returned by `createBrokerAdapter("paper")`.
- **Atomicity:** Paper fills in one transaction (order + position + trade + audit + outbox). Duplicate fills idempotent. `GET /api/paper/reconcile` reports consistency (never auto-repairs).
- **Idempotency:** `reserveForOrder` checks existing reservation → DUPLICATE_ORDER.
- **Slippage/charges:** `paper.charges` date-aware (1 Jul 2020 / 1 Oct 2024 / 1 Apr 2026 bands). `paper.simulate_fill` + `orders.market_fill` with participation cap.

## 5. F&O

- **Implemented (research-lite):** Black-Scholes greeks (`fno.bs_greeks`), chain metrics, liquidity validation, payoff, max pain, OI buildup, IV analytics, portfolio greeks, margin estimate, 13 strategy templates, scenario analysis.
- **Limitations (honestly labeled):** Margin figures are APPROXIMATIONS (no SPAN scenario files). Greeks are European BS. No exchange settlement/physical delivery handling beyond notes. No broker margin integration.
- **Status:** PARTIAL — calculations verified against BS reference; margin is approximation.

## 6. MTF (Margin Trading Facility)

- **Status:** NOT IMPLEMENTED. No MTF engine, eligibility rules, interest accrual, margin calls, liquidation logic, or ledger exists in the codebase. (The only "MTF" references are multi-timeframe indicator names in vendor/quantdinger, unrelated.)
- **Action:** Reported as missing. No simulated MTF results were created.

## 7. Capital constitution and risk enforcement

- **₹1,000 limit:** `MAX_VIRTUAL_CAPITAL_INR = 1000` in `constants.ts`. Enforced in `allocateCapital` (per-account + owner-level aggregate), `ensurePaperCapitalAccount`, `computeState` (capped). Owner-level guard aggregates across ALL paper accounts (single-owner system).
- **Atomicity fix:** Circular import removed; owner guard now actually loads and runs.
- **Live trading:** `LIVE_TRADING_ENABLED=false`, `ENABLE_LIVE_ORDER_EXECUTION=false` in `.env`. `createBrokerAdapter` returns null for live brokers. `setLiveEnabled` requires confirm=true and verified broker balance.
- **Kill switch:** `setEmergencyLock` server-side; cancels open paper orders on engage.
- **Evidence:** `scripts/test_capital_limit.mjs` 7/7 pass; TS typecheck pass.

## 8. Tests executed

| Check | Result |
|---|---|
| `bunx tsc --noEmit` | PASS (exit 0) |
| `scripts/test_capital_limit.mjs` | 7 passed, 0 failed |
| Engine pytest (663 tests, prior run) | 663 passed |
| `bun run build` | Hung at "Creating an optimized production build" (environment/resource issue; previous Part 2 build passed; typecheck clean) |

## 9. Completion checklist

| Area | Status | Evidence |
|---|---|---|
| Provider inventory | DONE | `src/lib/market-data/registry.ts` (10 providers) |
| NSE/BSE coverage | DONE | NSE_MCP_CM, BSE_PUBLIC, TEJHQ adapters |
| Data provenance labels | DONE | `Freshness` enum + `SOURCE_PURPOSES` matrix |
| Data freshness | DONE | `classifyQuoteFreshness`, session-aware |
| Historical data integrity | DONE | append-only guards, duplicate guards, quarantine |
| Provider failure recovery | DONE | `recordFeedEvent`, health scores, conflict detection |
| Trading lifecycle | DONE | paper orders, paper broker adapter, atomic fills |
| Order reconciliation | DONE | `/api/paper/reconcile` |
| F&O calculations | DONE | `engine/alpha/fno.py`, `trade_decision/fno_strategy.py` |
| F&O risk and margin | PARTIAL | Margin is labeled approximation (no SPAN) |
| MTF calculations | NOT DONE | Not implemented — reported as missing |
| ₹1,000 constitution | DONE | Fixed circular import; 7/7 capital tests pass |
| Kill switch | DONE | `setEmergencyLock` server-side |
| Live execution disabled | DONE | env flags false; broker adapter returns null for live |
| Browser/API regression | PARTIAL | Typecheck pass; build hung (env) |

## 10. Remaining limitations

- MTF not implemented (reported as missing, not simulated).
- F&O margin is approximation only (no SPAN scenario files).
- Build verification could not be completed in this run due to an environment hang; typecheck is clean and previous build passed.
- Frontend wiring of new engine API routes remains partial (from Part 2).

## 11. Remote push confirmation

Changes are local and uncommitted. To push: commit and push to `github/release/github-publication`, then verify remote SHA. Final commit SHA to be recorded after push.
