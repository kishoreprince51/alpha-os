# SkillsDirectory API Usage & Quota Report

_Generated 2026-12-06T20:05:55.946Z. This report reflects the shared, system-wide quota ledger (`SdQuotaDay`) — every SkillsDirectory request made by any Project Alpha employee is counted here, including searches, detail lookups, pagination, usage-stat calls and retries._

## Configuration

| Setting | Value |
|---|---|
| API plan | Free ($0) — Pro/Enterprise upgrade NOT permitted without owner approval |
| Documented daily allowance | 100 requests (reset midnight UTC) |
| Project Alpha internal ceiling | **80 requests/day, system-wide** |
| Reserved unused capacity | 20 requests/day |
| API key configured | yes (masked: sk_test_…(24 chars)) |
| Active mode | V1_PLUS_REGISTRY |
| Paid endpoints | structurally blocked: /api/v1/skills/search, /api/v1/scan, /api/mcp |

## Today (2026-12-06, UTC)

| Metric | Value |
|---|---:|
| Requests consumed (shared) | 2 |
| Remaining under internal ceiling | 78 |
| Cache hits (zero-quota responses) | 0 |
| Failed requests | 0 |
| HTTP 429 events | 0 |
| Paused | no |
| Next documented reset | 2026-12-07T00:00:00.000Z |

### Purpose allocation (planning budget vs actual)

| Purpose | Planning budget | Used today |
|---|---:|---:|
| SEARCH_NEW | 35 | 0 |
| DETAILS | 20 | 2 |
| VERIFY | 10 | 0 |
| OPS | 5 | 0 |
| RESERVE | 10 | 0 |

### Endpoint usage today

| Endpoint | Calls |
|---|---:|
| /t/budget | 2 |

### Requesting employees today

| Employee | Requests |
|---|---:|
| TEST | 2 |

## Last 14 days (per-UTC-day ledger)

| Date (UTC) | Used | Cache hits | Errors | 429s | Ceiling |
|---|---:|---:|---:|---:|---:|
| 2026-12-06 | 2 | 0 | 0 | 0 | 80 |
| 2026-12-05 | 0 | 0 | 0 | 0 | 80 |
| 2026-12-04 | 0 | 0 | 0 | 0 | 80 |
| 2026-12-03 | 0 | 0 | 0 | 0 | 80 |
| 2026-12-02 | 0 | 0 | 0 | 0 | 80 |
| 2026-12-01 | 0 | 0 | 0 | 0 | 80 |
| 2026-11-30 | 0 | 0 | 0 | 0 | 80 |
| 2026-11-29 | 0 | 0 | 0 | 0 | 80 |
| 2026-11-28 | 0 | 0 | 0 | 0 | 80 |
| 2026-11-27 | 0 | 0 | 0 | 0 | 80 |
| 2026-11-26 | 0 | 0 | 0 | 0 | 80 |
| 2026-11-25 | 0 | 0 | 0 | 0 | 80 |
| 2026-11-24 | 0 | 0 | 0 | 0 | 80 |
| 2026-11-23 | 0 | 0 | 0 | 0 | 80 |

## Response cache

| Metric | Value |
|---|---:|
| Cached response entries | 0 |
| Lifetime cache hits | 0 |

_Cache TTLs: search 6h, detail 24h, categories 24h, registry 6h, stats 1min. An identical GET answered from cache consumes zero API quota._
