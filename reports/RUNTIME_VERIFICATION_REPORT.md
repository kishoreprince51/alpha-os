# Runtime Verification Report

**Date:** 2026-12-22

## Health endpoint

`GET /api/health` → status DEGRADED, 7/12 components operational.

| Component | Status | Operational | Note |
|---|---|---|---|
| database | UP | yes | WAL, busy_timeout 15000ms, integrity ok |
| prisma | UP | yes | client connected |
| auth | UP | yes | owner exists, sessions active |
| fts | UP | yes | in sync |
| knowledge | UP | yes | 90 chunks |
| llm | NOT_CONFIGURED | no | no API keys |
| ceo | NOT_CONFIGURED | no | no conversation yet |
| telegramInbound | NOT_CONFIGURED | no | no bot token |
| telegramOutbound | NOT_CONFIGURED | no | no bot token |
| scheduler | UP | yes | running |
| marketData | DEGRADED | no | free providers unreachable |
| engine | UP | yes | v1.0.0, python 3.11.9, numpy 2.4.6, pandas 3.1.2, sklearn 1.9.1 |

## Engine

- `POST /api/health {action:engine_ping}` → engine_version 1.0.0, took ~11.6s.
- CLI transport works; path resolution uses .venv python.

## Auth

- Unauthenticated `GET /api/paper/orders` → 401.
- `POST /api/auth/login` with valid creds → 200, session cookie set.
- Authenticated `GET /api/paper/orders` → 200 with order list.

## Paper order

- `POST /api/paper/orders {TCS, BUY, 2}` → RISK_BLOCKED (MAX_SINGLE_STOCK concentration cap). Risk gate functioning.
- Prior session: ADANIENT BUY 1 filled at ₹2381.81, charges ₹0.99, 18 risk checks passed.

## Restart recovery

- Dev server stopped and restarted on remediation.db; health 7/12 operational after restart. Scheduler, learning scheduler, telegram poller, skills scheduler started.

## Market data honesty

- No fabricated quotes; DEGRADED reported with message "free sources unreachable — quotes may be stale/absent, never fabricated".