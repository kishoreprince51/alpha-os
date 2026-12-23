# Trading Engine Validation

**Date:** 2026-12-22

## Engine

- Version 1.0.0, Python 3.11.9.
- Libraries: numpy 2.4.6, pandas 3.1.2, sklearn 1.9.1.
- Transport: CLI (default) or HTTP. Modes limited to cli/http; unsupported values rejected (ENGINE_MODE_UNSUPPORTED).

## Paper charges normalization (AOS-01)

- side/product/segment normalized; bad side/product/qty/price rejected.
- product None defaults to INTRADAY; empty string rejected.
- EQ branch uses normalized product_u; schedule.product normalized.
- Tests: engine/tests/test_paper_charges_normalization.py — 29 passed.

## Paper order lifecycle

- Order creation, validation, risk validation, execution, position/balance/charges updates, history, cancellation, rejection, restart recovery.
- Risk gate blocks on concentration cap (verified: TCS BUY 2 → RISK_BLOCKED MAX_SINGLE_STOCK).
- Prior verified fill: ADANIENT BUY 1 → FILLED at ₹2381.81, charges ₹0.99, 18 risk checks passed.

## Backtesting integrity

- Not separately re-run this session. Existing engine suite (575 passed previously) covers leakage/look-ahead per prior report.
- This session ran 95 paper+risk tests: all passed.

## Live trading

- LIVE_TRADING_ENABLED=false, ENABLE_LIVE_ORDER_EXECUTION=false. Never enabled. Authorization gateway denies live execution even with all booleans true.