# Part 2 — Six Platform Integration Matrix

Status legend: DISCOVERED → ACCESS VERIFIED → CONNECTED → OPERATIONAL → TESTED.

| Platform | Discovery | Access Verified | Connected | Operational | Tested | Status |
|---|---|---|---|---|---|---|
| HeatCharting | Yes | No (no public API/SDK verified) | No | No | No | BLOCKED — no lawful API access |
| Dukascopy | Yes | SDK (JForex Java) verified | No (Java SDK not wired) | No | No | PARTIAL — SDK route exists, not connected |
| The Free Chart | Yes | No public HTTP API | No | No | No | BLOCKED — no external API |
| GoCharting | Yes | SDK + webhook partly verified | No | No | No | PARTIAL — connector not implemented |
| OpenMarket | Yes | REST+WS verified | No | No | No | PARTIAL — connector not implemented |
| Vela | Yes | MCP + SDK verified | No | No | No | PARTIAL — connector not implemented |

## Normalized connector contract (planned)
All connectors must implement: authenticate, rateLimit, fetchBars, fetchQuote, health, provenance (source, freshness, license), and never fabricate data.

## Blockers
- HeatCharting, The Free Chart: no lawful public API; browser automation restricted by terms. Marked BLOCKED.
- Dukascopy: requires Java JForex SDK integration (not Python/TS native); needs separate JVM service.
- GoCharting/OpenMarket/Vela: official endpoints verified but no connector code or credentials configured yet.

## Evidence
Source audits: PLATFORM_AUDIT_*.md (dated 2026-12-21).
No connector files exist in src/lib for these platforms (verified by code search).
