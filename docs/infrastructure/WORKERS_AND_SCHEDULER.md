# Alpha OS — Workers and Scheduler

**Date:** 2026-12-25  
**Phase:** 5

## 1. Scheduler Architecture

**File**: `src/lib/office/scheduler.ts`

The scheduler is an in-process (embedded in Next.js) durable workflow scheduler. It is NOT a separate process.

### 1.1 Key Properties

| Property | Value |
|---|---|
| **Process model** | Embedded in Next.js server process |
| **Persistence** | SQLite (WorkflowRun table) |
| **Execution model** | Sequential per tick, with concurrency limits |
| **Duplicate prevention** | WorkflowRun table tracks execution state |
| **Restart behavior** | Resumes pending tasks on startup |
| **Health reporting** | Via `/api/health` → `components.scheduler` |

### 1.2 Critical Jobs

| Job Name | Purpose | Schedule | Dependencies | Failure Behavior | Retry Policy | Duplicate Protection |
|---|---|---|---|---|---|---|
| Market data refresh | Fetch latest prices for tracked instruments | Every 5 min (market hours) | Market data providers | Skip cycle, log error | Next cycle | WorkflowRun state check |
| News ingestion | Fetch and index news articles | Every 15 min | RSS/API sources | Skip cycle, log error | Next cycle | Dedup by URL hash |
| Knowledge indexing | Index new documents into FTS5 | On demand + scheduled | Database, FTS5 | Log error, retry next cycle | 3 retries with backoff | Chunk ID dedup |
| Agent task execution | Process pending agent tasks | Continuous (polling) | LLM provider, database | Mark task failed, retry | Configurable per task | Task ID dedup |
| Telegram inbound poll | Poll for new Telegram messages | Every 2 sec | Telegram Bot API | Skip poll, log error | Next poll | Message ID dedup |
| Backup (recommended) | Create daily DB snapshot | Daily 2:00 AM IST | Database | Log error, alert | Next day | Date-based filename |

### 1.3 Scheduler Health Reporting

The scheduler reports via `/api/health`:
```json
{
  "scheduler": {
    "status": "UP" | "DEGRADED" | "DOWN",
    "operational": true,
    "running": true,
    "phase": "idle" | "processing" | "error",
    "lastTickAt": "2026-12-25T09:30:00Z",
    "lastError": null
  }
}
```

## 2. Worker Architecture

### 2.1 In-Process Workers

All background processing runs within the Next.js process:

| Worker | File | Purpose | Concurrency |
|---|---|---|---|
| Scheduler | `src/lib/office/scheduler.ts` | Job scheduling + execution | 1 (sequential) |
| Telegram inbound | `src/lib/office/tg-inbound.ts` | Poll + process messages | 1 (polling) |
| Agent executor | `src/lib/agents/` | Execute agent tasks | Configurable |
| Knowledge indexer | `src/lib/office/knowledge.ts` | Index documents | 1 (sequential) |

### 2.2 Python Engine

| Mode | Description | When Used |
|---|---|---|
| `cli` (default) | Python invoked per-request via `child_process` | Development, low-frequency |
| `http` | Long-running `engine/api.py` on port 8810 | Production, high-frequency |

**Resource limits**: Python engine uses 128-256 MB RAM per invocation. CLI mode has process startup overhead (~200ms). HTTP mode eliminates startup overhead but keeps a process running.

## 3. Duplicate Scheduler Prevention

**Risk**: Running multiple Next.js instances causes duplicate job execution.

**Current protection**:
- No distributed lock — relies on single-instance deployment
- `WorkflowRun` table tracks execution state (prevents re-execution of completed tasks)
- Idempotent task design where possible

**Recommendation for multi-instance deployments** (future):
- Add a `SchedulerLock` table with TTL-based locking
- Or use a separate scheduler process with advisory locks
- Or use a message queue (Redis, RabbitMQ) for job distribution

**Current limitation**: Single-instance only. Do not run multiple Next.js processes against the same database.

## 4. Failure Handling

### 4.1 Task Failure

| Scenario | Behavior |
|---|---|
| Task throws exception | Logged, task marked failed, retry if configured |
| Task times out | Killed, marked failed, retry if configured |
| Database unavailable | Task fails, retried on next tick |
| LLM unavailable | Task fails, retried with exponential backoff |
| Python engine crash | Task fails, error logged, retried |

### 4.2 Retry Policy

| Job Type | Max Retries | Backoff | Dead-Letter |
|---|---|---|---|
| Market data | 3 | 30s, 60s, 120s | Log + skip |
| News ingestion | 2 | 60s, 120s | Log + skip |
| Agent tasks | Configurable (default 3) | Exponential | Mark permanently failed |
| Knowledge indexing | 3 | 10s, 30s, 60s | Log + skip |

### 4.3 Crash Detection

- Scheduler crash: Next.js process crashes → all workers stop → process manager (Docker/systemd) restarts
- Worker crash within process: Caught by try/catch, logged, task marked failed
- No automatic worker restart within process — relies on process-level restart

## 5. Graceful Shutdown

### 5.1 Current Behavior

`scripts/start-server.mjs` handles `SIGINT` and `SIGTERM`:
- Forwards signal to child process (Next.js)
- Next.js stops accepting new connections
- In-flight requests complete (within timeout)
- Process exits with child's exit code

**Gap**: No explicit scheduler shutdown — pending tasks may be interrupted mid-execution. On restart, pending tasks resume from their last checkpoint.

### 5.2 Recommended Improvement (Future)

- Add `process.on('SIGTERM')` handler in Next.js that:
  1. Stops scheduler (no new ticks)
  2. Waits for in-flight tasks to complete (with timeout)
  3. Closes database connections
  4. Exits cleanly

## 6. Concurrency Limits

| Resource | Limit | Enforcement |
|---|---|---|
| Database writers | 1 (SQLite serializes) | SQLite WAL mode |
| Agent tasks | Configurable (default: 3 concurrent) | In-process semaphore |
| Python engine (CLI) | 1 per invocation | Process spawn |
| Python engine (HTTP) | Configurable | HTTP server concurrency |
| LLM calls | Provider-dependent (rate limits) | Per-provider circuit breaker |

## 7. Queue Persistence

- **Task queue**: Stored in database (`AgentTaskLog` table) — survives restarts
- **Workflow state**: Stored in `WorkflowRun` table — survives restarts
- **In-memory queue**: None — all state is database-backed

## 8. Monitoring Worker Health

| Metric | Source | Endpoint |
|---|---|---|
| Scheduler running | `scheduler.running` | `/api/health` |
| Scheduler phase | `scheduler.phase` | `/api/health` |
| Last tick time | `scheduler.lastTickAt` | `/api/health` |
| Last error | `scheduler.lastError` | `/api/health` |
| Task success/failure counts | `AgentTaskLog` table | `/api/office/tasks` |
| Telegram poller status | `tgPollerStatus()` | `/api/health` |

## 9. Known Limitations

1. **Single-instance only**: No distributed locking — cannot safely run multiple Next.js instances
2. **No process-level worker restart**: If a worker crashes within the process, it is not automatically restarted
3. **No graceful scheduler shutdown**: Pending tasks may be interrupted on process termination
4. **No dead-letter queue**: Permanently failed tasks are logged but not queued for manual review
5. **No worker metrics**: No Prometheus/Grafana metrics for task throughput, latency, or error rates
