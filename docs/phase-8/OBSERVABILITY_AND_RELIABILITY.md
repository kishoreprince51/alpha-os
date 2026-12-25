# Observability and Reliability — Alpha OS

**Date:** December 25, 2026

## Overview

Application observability via comprehensive health endpoint covering 12 components.

## Health Endpoint

- `GET /api/health` — Returns status of all components

## Monitored Components

1. Database (connectivity, integrity, journal mode, busy timeout)
2. Prisma (client version, connection state)
3. FTS (knowledge_fts table sync)
4. Knowledge (chunk counts, retrieval layer)
5. LLM (provider selection, credentials, circuit breaker)
6. CEO (inference mode from chat history)
7. Telegram (inbound poller, outbound config)
8. Scheduler (running state, phase, last tick/error)
9. Market Data (provider operational status)
10. Engine (Python engine health)
11. Auth (signing key, owner account, sessions)
12. Risk (trading enabled, kill switch, capital)

## Status Labels

- UP — Component operational
- DEGRADED — Component partially functional
- DOWN — Component not functional
- NOT_CONFIGURED — Component not set up

## Remaining Work

- Structured logging with correlation IDs not yet implemented
- Error grouping and duplicate suppression not yet implemented
- Incident linking not yet implemented
- Retention policies for logs not yet implemented
- Performance metrics (latency, error rate) not yet tracked