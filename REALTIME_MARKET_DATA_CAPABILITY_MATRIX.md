# Real-Time Market Data Capability Matrix

Date: 2026-12-21.

## API Anything catalog search

Searched the shared catalog for all six domains. Result: no matches for any domain.

## Matrix

| Platform | Official API | Live data in product | Continuous stream | Transport | Coverage | Auth | Programmatic access | Freshness verdict |
|---|---|---|---|---|---|---|---|---|
| HeatCharting | Unverified | Yes | Unverified | Unverified | Indian markets claimed | Account | Unverified | UNVERIFIED |
| Dukascopy | Java SDK | Yes | Yes via SDK | SDK callbacks | Forex/CFD | Account | Yes for SDK | LIVE for SDK, not NSE/BSE |
| TheFreeChart | No | Yes | Internal WebSocket | Internal only | Forex/Crypto claimed | Optional account | No public API | UNVERIFIED |
| GoCharting | Partly verified | Yes | Unverified | Unverified | NSE/MCX/US claimed | Account | Partly verified | UNVERIFIED |
| OpenMarket | Yes | Yes | Yes | WebSocket + REST | Crypto venues | API key | Yes | LIVE for crypto only |
| Vela hosted | MCP only | Yes | Unverified | Unverified | US/crypto/forex claimed | Account | MCP only | UNVERIFIED |

## NSE/BSE access

No platform in this audit has verified live NSE or BSE market access for Alpha OS. Dukascopy covers forex. OpenMarket covers crypto venues. Other platforms show in-product data, but public programmatic access is unverified or restricted.

## Fail-closed rule

Any feed that is unavailable, stale, delayed beyond limit or unverified must be marked unavailable. Mock data must not replace missing live data.
