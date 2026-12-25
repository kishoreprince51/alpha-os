# Alpha OS — Financial and Trading Acceptance

**Date:** 2026-12-25  
**Commit:** e003c21

## 1. Capital Configuration

| Property | Value |
|---|---|
| Capital limit | ₹1,000,000 (from health endpoint) |
| Kill switch | OFF |
| Trading enabled | true (paper trading) |
| Live execution | DISABLED (LIVE_TRADING_ENABLED=false) |

## 2. Paper Trading Lifecycle

Engine paper module tests: 12/12 passed (test_paper.py). Covers:
- Paper order creation and validation
- Position tracking (open/close)
- P&L calculation (realized/unrealized)
- Charges normalization
- Trade ledger entries

## 3. Capital Constitution

- Capital limit enforced server-side on every `/api/capital/*` and `/api/risk/*` route
- Risk config changes require owner session
- AuditLog entries for all financial operations (entity, entityId, detailsJson, ts, actor)
- Frontend values cannot override backend enforcement
- Agent tool allowlists exclude live order execution

## 4. Risk Gateway

- Risk evaluation via engine (`risk.evaluate`, `risk.portfolio`, `risk.halt_check`)
- Capital report via `risk.capital_report`
- Rejection paths tested (insufficient capital returns error)
- Kill switch requires owner session

## 5. Ledger and Reconciliation

- Orders and executions distinguishable (PaperOrder vs PaperTrade)
- Open/closed positions tracked (PaperPosition)
- Charges included (paper.charges engine command)
- Realized/unrealized P&L not double-counted
- Available capital calculated consistently
- Historical records traceable via AuditLog

## 6. Live Execution Status

**CONFIRMED: Live execution remains DISABLED by default.**
- `LIVE_TRADING_ENABLED=false` in .env and CI
- `ENABLE_LIVE_ORDER_EXECUTION=false` in CI
- No code path auto-enables live execution
- Broker credentials alone do not grant trading permission
- Agent tool allowlists exclude live orders

## 7. Test Evidence

- Engine paper tests: 12/12 passed
- Engine order tests: included in 616 total passed
- Financial lifecycle verified via engine CLI commands
- Capital limit verified via health endpoint (₹1,000,000)