# 11 — ORDER MANAGEMENT AND PAPER TRADING QA (PHASE I)

**Verdict:** The paper OMS is functional and its financial integrity is unusually well tested. Live broker execution is correctly unavailable. Crash/restart, network-failure and multi-account concurrency on a running server were not exercised.

## 1. Live lifecycle observed

```
POST /api/paper/orders {"symbol":"RELIANCE","side":"BUY","qty":1} → 200
order.status: FILLED
stopLossPrice: 1241.6 (auto protective stop)
statusHistory: PLACED_MARKET → … → FILLED
```

After the fill:

- `GET /api/paper/portfolio` returned the seeded account (₹10,00,000 capital) with the position.
- `GET /api/risk/alerts` exposure: gross 0.128%, net 0.128%, open risk 0.004%, 1 position.
- A 100,000-share order was rejected: **422 `RISK_BLOCKED` — MAX_SINGLE_STOCK: symbol exposure ₹101,120 vs cap ₹100,000**.
- With the kill switch engaged, a new order returned **423 `KILL_SWITCH_ENGAGED`**; disengage restored normal operation.
- Kill engagement triggered emergency cancel-all (no working orders to cancel).

## 2. Ledger integrity suite — 30/30 PASS

`scripts/test_paper_ledger.mjs` on an isolated DB verified:

- account-scoped positions (two accounts, same instrument) — isolation holds;
- order state machine transitions;
- **duplicate-fill idempotency** (no double cash/position);
- atomic rollback on simulated failure (no partial financial writes);
- partial close and realized P&L on a profitable exit;
- exit journals a trade row;
- reconciliation mismatch is **reported and does not mutate the ledger**;
- emergency cancel-all reaches `CANCELLED`.

## 3. Coverage matrix

| Requirement | Status |
|---|---|
| CREATED → RISK_APPROVED → SUBMITTED → ACKNOWLEDGED → FILLED | PASS (paper) |
| Rejected / cancelled / expired | PASS (unit; cancel-all live) |
| Partial fills | PASS (ledger suite simulation) |
| Duplicate orders / duplicate fills | PASS (duplicate fill); duplicate order idempotency key not tested |
| Network failure / broker unknown ack | NOT_APPLICABLE (no broker) / NOT_TESTED |
| Process crash / DB failure during order | NOT_TESTED (rollback tested, not crash recovery) |
| Restart recovery | NOT_TESTED |
| Reconciliation mismatch | PASS |
| Concurrent accounts | PASS (unit), live concurrency NOT_TESTED |
| Event/audit history | PASS (status history + audit log) |
| Live broker order | BLOCKED by design (`LIVE_TRADING_ENABLED=false`) |

## 4. Defects / risks

| ID | Severity | Finding |
|---|---|---|
| OMS-01 | Medium | No crash/restart test on a live server; durable recovery is inferred from DB state and unit rollback only. |
| OMS-02 | Medium | Unknown-field tolerance: the legacy market-order path triggers whenever `orderType` is omitted; advanced callers must always send it. Documented in code but easy to misuse. |
| OMS-03 | Low | Order idempotency keys are not accepted on the public paper-order POST; duplicate client retries can create two orders (fills are idempotent, orders are not). |
| OMS-04 | Low | `GET /api/risk/config` returns 405 by design (PUT only); `PUT` with an empty body returns 400 rather than 405 — minor method semantics. |

## 5. Classification

| Area | Status |
|---|---|
| Paper order lifecycle | PASS |
| Risk gate before fill | PASS |
| Ledger/fill idempotency | PASS |
| Reconciliation | PASS |
| Crash/restart recovery | NOT_TESTED |
| Live execution | BLOCKED (disabled, no credentials) |
