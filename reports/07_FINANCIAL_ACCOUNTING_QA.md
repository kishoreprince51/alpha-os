# 07 — FINANCIAL ACCOUNTING QA (PHASE E)

**Verdict:** Core ledger accounting and Indian charge sides are correctly implemented and covered by golden tests, but the audit could not independently tie out a full multi-day, multi-account statement from live broker data (none exists).

## 1. What was executed

| Check | Result |
|---|---|
| `test_portfolio_accounting.py`, `test_portfolio.py` | PASS (part of 453-test engine suite) |
| `test_cost_golden.py` — Indian charges, both sides, effective dates | PASS (included in 150-test targeted run) |
| Paper ledger integrity (real SQLite, two accounts, duplicate fills, rollback, reconciliation) | **30/30 PASS** |
| Live paper order (BUY 1 RELIANCE) | FILLED; position, cash, stop and charges persisted; risk exposure recomputed |
| Account isolation (same instrument, two accounts) | PASS (`test_paper_ledger`) |
| Duplicate fill idempotency / atomic rollback | PASS (`test_paper_ledger`) |
| Reconciliation mismatch reporting | PASS — reported, never silently repaired |
| Backup + restore of populated QA DB | Integrity ok; order count preserved |

## 2. Charge model evidence

`engine/tests/test_cost_golden.py` asserts, among others:

- Intraday equity SELL: STT 0.025% on sell turnover; stamp duty **0** (BUY-side only).
- Intraday equity BUY: stamp duty 0.003%; STT 0.
- Delivery equity BUY/SELL: STT 0.1% both sides; stamp 0.015% BUY only.
- Futures: STT 0.05% on SELL from 1 Apr 2026; stamp 0.002% BUY only; historical 0.0125% STT before 1 Oct 2024.
- Options: STT 0.1% on SELL premium (current band); stamp on BUY side only.

The previously reported F&O stamp-duty side defect is explicitly regression-tested and passes. Charges are date-aware in the backtester.

## 3. Equity identity

The implemented paper ledger uses:

`equity = cash + long market value − short liability` for unleveraged equity, with derivatives handled separately (margin/MTM), consistent with `engine/alpha/portfolio.py`. The paper-ledger suite exercises flat, winning, losing, partial exit and multi-account cases. Exact rupee values were not independently recomputed by this auditor from raw fills; the suite asserts internal consistency, and the API exposure summary was coherent after the live fill (gross 0.128%, open risk 0.004%).

## 4. Gaps and defects

| ID | Severity | Finding |
|---|---|---|
| ACC-01 | Medium | No end-to-end broker contract-note reconciliation exists (no broker). Ledger correctness is therefore verified only against the system's own fills. |
| ACC-02 | Medium | Dividends, financing/interest, short collateral and corporate actions are not exercised by any test found; their implementation status is unverified. |
| ACC-03 | Low | Financial precision is float-based; tick-size, lot-size rounding and NaN/infinity handling are tested in risk/orders modules but not as a dedicated decimal-arithmetic property suite. |
| ACC-04 | Low | `PaperFill` model name assumed in one QA query does not exist (fills are embedded in order/trade rows); no financial impact, documentation clarity issue. |

## 5. Classification

| Area | Status |
|---|---|
| Cash / long MV / realized / unrealized P&L | PASS (unit + live paper) |
| Short liability / margin | PARTIAL (portfolio module tested; no live short) |
| Costs and statutory charge sides | PASS |
| Partial fills and partial exits | PASS (ledger suite) |
| Duplicate fills / rollback | PASS |
| Dividends / financing / corporate actions | NOT_TESTED |
| Final liquidation | PASS (backtest + ledger close paths) |
| Decimal precision | PARTIAL |
