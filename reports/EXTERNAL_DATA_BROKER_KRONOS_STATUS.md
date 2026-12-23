# EXTERNAL DATA / BROKER / KRONOS STATUS

**Date:** 2026-12-06

## Market data
- Engine: MOCK/SIMULATED labels carried in all MCP responses; provenance
  recorded (`provider`, `dataLabel`, `fetchedAt`).
- Live feeds: BLOCKED (no licensed NSE/BSE entitlement). Universal MCP
  honestly reports `UNAVAILABLE` / `RESTRICTED` rather than fabricating.

## Broker
- No broker adapter exists. `LIVE_TRADING_ENABLED=false` is permanent policy.
- Paper trading is SIMULATED only; reconciliation is report-only (never mutates).
- Phase 10 (broker adapter) is deliberately deferred: requires owner-selected
  broker + verification of current official docs and exchange rules.

## Kronos
- `src/app/api/kronos` route exists; Kronos specialist agent profile ensured.
- Model weights are not present → Kronos inference is BLOCKED/not exercised.
- No Kronos predictions are claimed.

## Honest status
| Component | Status |
|---|---|
| Market data (mock) | PASS (82/82 market-data suite) |
| Market data (live) | BLOCKED |
| Broker adapter | NOT IMPLEMENTED |
| Live trading | DISABLED (policy) |
| Kronos inference | BLOCKED (no weights) |
