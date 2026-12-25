# Alpha OS — Monitoring and Logging

**Date:** 2026-12-25  
**Phase:** 5

## 1. Health Check Endpoint

**URL**: `GET /api/health`  
**Runtime**: `nodejs` (Prisma + Python engine require Node APIs)  
**Cache**: `force-dynamic` (no caching)

### 1.1 Response Shape

```json
{
  "ok": true,
  "data": {
    "status": "UP" | "DEGRADED" | "DOWN",
    "components": {
      "database": { "status": "UP", "operational": true, "journalMode": "wal", ... },
      "prisma": { "status": "UP", "operational": true, "version": "6.11.1", ... },
      "auth": { "status": "UP", "operational": true, "ownerExists": true, ... },
      "fts": { "status": "UP", "operational": true, "ftsRows": 44, "chunks": 44, "inSync": true },
      "knowledge": { "status": "UP", "operational": true, "byType": {...} },
      "llm": { "status": "UP" | "DEGRADED" | "NOT_CONFIGURED", "operational": false, ... },
      "ceo": { "status": "...", "lastInferenceMode": "LLM" | "FALLBACK", ... },
      "telegram": { "status": "...", "operational": false, ... },
      "scheduler": { "status": "...", "running": true, "phase": "...", ... },
      "market": { "status": "...", "operational": true, ... },
      "engine": { "status": "...", "operational": true, ... }
    }
  }
}
```

### 1.2 Component Status Definitions

| Status | Meaning | When Used |
|---|---|---|
| `UP` | Component is functional and healthy | Database connected + integrity ok; LLM last call succeeded |
| `DEGRADED` | Component is partially functional | Database connected but integrity issue; LLM configured but last call failed |
| `DOWN` | Component is non-functional | Database unreachable; engine unreachable |
| `NOT_CONFIGURED` | Component is not set up | LLM provider = none; Telegram token not set |

### 1.3 Liveness vs Readiness

- **Liveness**: The Next.js process is running and responding to HTTP requests (implicit — if `/api/health` returns, the process is alive)
- **Readiness**: Database is connected (`db.connected = true`), integrity check passes (`integrity = ok`), and Prisma client is functional
- **Dependency health**: LLM provider configured and last call succeeded; engine reachable; scheduler running

**Important**: HTTP 200 from `/api/health` does NOT mean all dependencies are healthy. Check the `components` object for per-component status.

## 2. Health Check Script

```bash
bun run db:check
```

See `docs/infrastructure/DATABASE_AND_MIGRATIONS.md` § 5 for output format.

## 3. Structured Logging

### 3.1 Current Logging Architecture

| Component | Logging Mechanism | Location |
|---|---|---|
| Next.js API routes | `console.log` / `console.error` via `src/lib/api.ts` | stdout/stderr |
| Python engine | Python `logging` module | stdout (captured by Next.js) |
| Database operations | Prisma client logs (`log: ["error", "warn"]`) | stdout/stderr |
| Scheduler | `console.log` with `[scheduler]` prefix | stdout/stderr |
| Telegram | `console.log` with `[telegram]` prefix | stdout/stderr |
| Start server | `scripts/start-server.mjs` mirrors to `server.log` | `server.log` file |

### 3.2 Log Fields (Recommended Standard)

All log entries should include:

| Field | Description | Example |
|---|---|---|
| Timestamp | ISO 8601 UTC | `2026-12-25T09:30:00.000Z` |
| Service | Component name | `nextjs`, `engine`, `scheduler`, `db` |
| Environment | Deployment environment | `development`, `production` |
| Severity | Log level | `DEBUG`, `INFO`, `WARN`, `ERROR` |
| Event name | Structured event identifier | `db.connect.ok`, `scheduler.tick.start` |
| Request ID | Correlation ID (if applicable) | `req-abc123` |
| Task/Job ID | For background tasks | `job-456` |
| Error category | For errors | `SQLITE_BUSY`, `LLM_TIMEOUT` |
| Safe context | Non-sensitive diagnostic data | `{ table: "Instrument", count: 43 }` |

### 3.3 Sensitive Data Redaction

**Rules (enforced by convention, not by automated tooling):**

1. **Never log**: passwords, OTPs, tokens, API keys, authorization headers, session secrets, SMTP passwords
2. **Redact in error messages**: If an error contains a connection string with credentials, redact the password portion
3. **No `.env` dump**: Never log the full environment configuration
4. **Health endpoint**: Never expose secrets, internal credentials, or sensitive financial data through `/api/health`

**Current gaps**:
- No automated redaction middleware — relies on developer discipline
- `console.log` statements may inadvertently include sensitive data in debug mode
- `server.log` file is append-only with no rotation (bounded by disk space)

### 3.4 Log Rotation and Bounded Storage

**Current state**: `scripts/start-server.mjs` appends to `server.log` without rotation. No automated cleanup exists.

**Recommended implementation** (future work):
- Use `logrotate` (Linux) or scheduled task (Windows) to rotate `server.log` daily
- Keep last 7 days of logs
- Compress rotated logs
- Alert if log file exceeds 100 MB

**Manual cleanup**:
```bash
# Rotate manually
mv server.log server.log.old
# Restart server (creates new server.log)
```

## 4. Operational Visibility

### 4.1 Infrastructure Status (via Health Endpoint)

The `/api/health` endpoint provides:
- Application status (UP/DEGRADED/DOWN)
- Database connectivity + integrity
- Prisma client version + connection state
- FTS sync status
- Knowledge base stats
- LLM provider status + last call outcome
- CEO inference mode
- Telegram poller status
- Scheduler status (running, phase, last tick/error)
- Market data department health
- Python engine health

### 4.2 Admin Dashboard Integration

The Boss Command Center (`/api/boss/overview`) integrates infrastructure health into the existing admin dashboard. It uses the same authorization model as the rest of the application.

### 4.3 What Is NOT Currently Monitored

| Item | Status | Notes |
|---|---|---|
| CPU usage | Not measured | Available via OS tools |
| Memory usage | Not measured | Available via OS tools |
| Disk usage | Not measured | Available via OS tools |
| Network latency | Not measured | External service dependent |
| Request latency (p99) | Not measured | Would require middleware |
| Error rate (5xx) | Not measured | Would require middleware |
| Queue depth | Not measured | Would require worker instrumentation |

## 5. Error Handling

### 5.1 API Error Responses

All API routes use `src/lib/api.ts` helpers:
- `ok(data)` — 200 with data
- `fail(message, status)` — error response
- `handleError(error)` — catches and formats errors

**Production safety**: Error messages are truncated to 200 characters in health checks. Stack traces are not exposed to clients.

### 5.2 Expected vs Unexpected Failures

| Category | Examples | Handling |
|---|---|---|
| Expected | LLM not configured, Telegram not configured, empty knowledge base | Reported as `NOT_CONFIGURED` or `DEGRADED` — not an error |
| Expected | `SQLITE_BUSY` (lock contention) | Retried with exponential backoff |
| Unexpected | Database file corrupted, Python engine crash, unhandled exception | Reported as `DOWN` or `ERROR` — logged with stack trace |

## 6. Monitoring Gaps and Future Work

1. **No automated alerting** — no email/Telegram alerts on service degradation
2. **No metrics export** — no Prometheus/Grafana integration
3. **No log aggregation** — logs are local only
4. **No APM** — no request tracing or performance monitoring
5. **No uptime monitoring** — no external uptime checker

**Recommendation**: For production, add a simple external uptime monitor (e.g., UptimeRobot free tier) that pings `/api/health` every 5 minutes. This is free and does not require code changes.
