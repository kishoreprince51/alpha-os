# Test Coverage Report (Lifecycle Audit) — Alpha OS

**Date:** 2026-12-23 · READ-ONLY AUDIT
**Note:** Existing `reports/TEST_COVERAGE_REPORT.md` is kept; this is the lifecycle-audit version.

## 1. Inventory (verified this session)

| Suite | Location | Count | Notes |
|---|---|---|---|
| Python engine unit/integration | `engine/tests/test_*.py` | **536 test functions across 29 files** | indicators, risk, paper charges, backtest, leakage, portfolio accounting, strategy validation, QuantDinger |
| Node/MJS integration harnesses | `scripts/test_*.mjs` | **17 files** | auth, market-data, office v4, paper ledger, skills manager, Nautilus |
| TypeScript typecheck | `tsc --noEmit` | pass | exit 0 this session |
| Lint | `eslint .` | 61 problems (56 errors, 5 warnings) | style; build passes |

## 2. Coverage by critical path

| Critical path | Test exists? | Verified this session? | Gap |
|---|---|---|---|
| Indicator math | Yes (`test_indicators.py`) | No (not run) | — |
| Paper charges / cost golden | Yes (`test_paper*.py`, `test_cost_golden.py`) | No | — |
| Risk fail-closed | Yes (`test_risk.py`, `test_risk_hardening.py`) | No | — |
| Look-ahead / leakage | Yes (`test_quant_leakage.py`) | No | — |
| Backtest accounting | Yes (`test_backtest*.py`, `test_portfolio_accounting.py`) | No | — |
| Auth flow (401→200) | Yes (`scripts/test_auth.mjs`) | No | — |
| Paper order lifecycle | Yes (`scripts/test_paper_ledger.mjs`) | No | — |
| **API contract (secured)** | **Stale** (`scripts/api_test.mjs`) | No | expects removed open-access model |
| **Browser E2E** | **None** | No | Playwright not installed |
| **Load / concurrency** | Partial | No | no benchmark this session |
| **Restart recovery** | Partial | No | no drill this session |

## 3. Untested critical paths
1. Secured API contract — `api_test.mjs` will fail on a correctly secured build. This is a false-negative gate, not a product bug.
2. Dashboard rendering — no automated browser test.
3. Concurrent paper orders under load — no benchmark.
4. Crash/restart mid-order — no recovery drill.

## 4. Honesty statement
I did **not** run the 536 Python tests or the MJS harnesses during this audit. The count is from static inventory (`grep -rc "def test_"`). Prior sessions reported passing runs; those are historical evidence.

## 5. Quality assessment
- Depth is good for a research platform: cost golden tests, leakage tests and fail-closed risk tests are exactly the right things to have.
- Breadth is limited at the integration layer: one stale API harness and no browser suite.
- Coverage percentage: **NOT ASSESSED** (no coverage tool run this session).

## 6. Verdict
Testing maturity: **PASS WITH LIMITATIONS**. Strong engine-level correctness testing. Weak integration/E2E layer. Rewrite `api_test.mjs`, add Playwright, and add a restart-recovery test.
