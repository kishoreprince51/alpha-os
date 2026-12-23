# Platform Audit — Dukascopy

Date: 2026-12-21.

## Hosted web platform

- `demo-login.dukascopy.com/web-platform/` is an official hosted JForex Web login.
- No public API, WebSocket API or browser automation support was verified for the hosted web client.

## Official SDK

- Java JForex SDK is the verified official programmatic route.
- Capabilities include live data, historical data, indicators, chart snapshots and top-of-book bid/ask arrays.
- Options analytics: UNVERIFIED.
- Browser automation of the website: RESTRICTED by terms of use.

## Classification

- API: VERIFIED_API (JForex Java SDK).
- SDK: VERIFIED_SDK (Java).
- Webhooks: UNAVAILABLE.
- Browser automation: RESTRICTED.
