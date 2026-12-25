# Alpha OS — Production Architecture

**Date:** 2026-12-25  
**Phase:** 5 (Production Infrastructure, Deployment & Operational Reliability)  
**Status:** VERIFIED against actual repository

## 1. System Overview

Alpha OS is an AI Investment Research Office for NSE/BSE equities and F&O. It is a single Next.js application (App Router) with an embedded Python engine, a SQLite database, and optional background workers. Paper trading is the default operating mode; live trading is disabled by default.

## 2. Architecture Diagram

```mermaid
graph TB
    subgraph "Client"
        Browser[Browser / Dashboard]
    end

    subgraph "Application Layer (Next.js 16)"
        NextJS[Next.js Standalone Server<br/>port 3000]
        API[API Routes<br/>/api/*]
        Health[Health Endpoint<br/>/api/health]
    end

    subgraph "Data Layer"
        SQLite[(SQLite Database<br/>db/custom.db<br/>WAL mode)]
        Backups[(Backups<br/>db/backups/)]
    end

    subgraph "Engine Layer"
        Engine[Python Engine<br/>engine/cli.py or engine/api.py]
        ML[ML Models<br/>engine/models/]
    end

    subgraph "Background Services"
        Scheduler[Office Scheduler<br/>src/lib/office/scheduler.ts]
        TGInbound[Telegram Inbound Poller<br/>src/lib/office/tg-inbound.ts]
        TGOutbound[Telegram Outbound<br/>src/lib/office/telegram.ts]
    end

    subgraph "External Integrations (Optional)"
        LLM[LLM Provider<br/>ZAI / NVIDIA / Ollama]
        Telegram[Telegram Bot API]
        MarketData[Market Data Providers]
        SMTP[SMTP Email]
    end

    Browser --> NextJS
    NextJS --> API
    API --> SQLite
    API --> Engine
    API --> Scheduler
    Scheduler --> SQLite
    Scheduler --> Engine
    Engine --> ML
    TGInbound --> Telegram
    TGOutbound --> Telegram
    API --> LLM
    API --> MarketData
    API --> SMTP
    SQLite --> Backups
    Health --> SQLite
    Health --> Engine
    Health --> Scheduler
```

## 3. Service Inventory

| Service | Technology | Process | Port | Required | Independent? |
|---|---|---|---|---|---|
| Web/API Server | Next.js 16 (Node.js) | `bun run start` | 3000 | Yes | No — core |
| Database | SQLite (WAL mode) | Embedded in Next.js | N/A (file) | Yes | No — embedded |
| Python Engine | Python 3.11+ | CLI per-call or HTTP sidecar | 8810 (HTTP mode) | Yes | Yes — can run independently |
| Office Scheduler | In-process (Next.js) | Part of Next.js process | N/A | Yes | No — embedded |
| Telegram Inbound Poller | In-process (Next.js) | Part of Next.js process | N/A | Optional | No — embedded |
| LLM Provider | External (ZAI/NVIDIA/Ollama) | External service | Varies | Optional | Yes — external |

## 4. Service Dependencies and Startup Order

1. **Database file** must exist and be readable (`db/custom.db` or `DATABASE_URL`)
2. **Python runtime** must be available (`ENGINE_PYTHON` or `python`)
3. **Next.js server** starts, runs `dbBoot()` (WAL mode, FTS, busy timeout)
4. **Scheduler** starts within Next.js process (if `SCHEDULER_ENABLED` is not disabled)
5. **Telegram inbound poller** starts if `TELEGRAM_BOT_TOKEN` is configured
6. **Health check** (`/api/health`) becomes available after DB boot

## 5. Services That Must NOT Be Duplicated

- **Scheduler**: Must run in exactly one Next.js instance. Running multiple instances causes duplicate job execution.
- **Telegram inbound poller**: Must run in exactly one instance to avoid duplicate message processing.
- **Database writes**: SQLite WAL mode supports concurrent readers but serializes writers. Multiple Next.js instances writing simultaneously will cause `SQLITE_BUSY` errors.

## 6. Database Architecture

- **Engine**: SQLite 3 (via Prisma ORM)
- **Mode**: WAL (Write-Ahead Logging) with `busy_timeout=15000ms`
- **Location**: `db/custom.db` (configurable via `DATABASE_URL`)
- **Migrations**: `scripts/db_migrate.ts` (safe, backup-first, non-destructive)
- **FTS**: FTS5 virtual tables for knowledge search (`knowledge_fts`, `trade_experience_fts`)
- **Backup**: `scripts/db_snapshot.ts` (VACUUM INTO, consistent snapshot)
- **Restore**: `scripts/db_restore.ts` (validated, atomic, integrity-checked)

## 7. Environment Separation

| Environment | DATABASE_URL | LIVE_TRADING_ENABLED | LLM_PROVIDER | NODE_ENV |
|---|---|---|---|---|
| Development | `file:../db/custom.db` | `false` | `none` (default) | `development` |
| Testing/CI | `file:../db/ci-*.db` | `false` | `none` | `test` |
| Production | `file:../db/custom.db` (or durable path) | `false` | Configured by operator | `production` |

**Critical safety rule**: `LIVE_TRADING_ENABLED=false` and `ENABLE_LIVE_ORDER_EXECUTION=false` must be set in ALL environments. These are enforced in CI via workflow env vars.

## 8. File and Report Storage

| Path | Purpose | Backed Up? | Retention |
|---|---|---|---|
| `db/custom.db` | Primary database | Yes (via snapshot) | Permanent |
| `db/backups/` | Migration + restore snapshots | Yes (manual off-device) | Operator-managed |
| `server.log` | Application stdout/stderr | No | Append-only, bounded by disk |
| `.next/standalone/` | Production build output | No (rebuildable) | Regenerated on build |
| `engine/models/` | ML model files | No (rebuildable) | Regenerated on training |

## 9. Resource Requirements (Estimated)

| Service | Memory (min) | Memory (recommended) | CPU | Disk |
|---|---|---|---|---|
| Next.js Server | 256 MB | 512 MB | 1 core | 500 MB (build) |
| Python Engine (CLI) | 128 MB | 256 MB | 1 core | 200 MB (models) |
| SQLite Database | 16 MB | 32 MB | Minimal | Grows with data |
| **Total (single instance)** | **~400 MB** | **~800 MB** | **1-2 cores** | **~1 GB** |

These are estimates based on the application architecture. Actual measurements should be taken during load testing.

## 10. Network Boundaries and Trust Relationships

- **Public**: Browser → Next.js (port 3000) — requires HTTPS in production
- **Internal**: Next.js → Python engine (localhost only, port 8810 in HTTP mode)
- **Internal**: Next.js → SQLite (file-based, no network)
- **External**: Next.js → LLM provider (HTTPS, API key required)
- **External**: Next.js → Telegram API (HTTPS, bot token required)
- **External**: Next.js → Market data providers (HTTPS, optional API key)

**Trust boundary**: The Next.js server is the sole trusted component. Python engine, database, and all external services are accessed only through the Next.js server. No service is directly exposed to the public except the Next.js server.

## 11. Deployment Modes

1. **Local development**: `bun run dev` (Next.js dev server with hot reload)
2. **Production (local)**: `bun run build && bun run start` (standalone server)
3. **Docker (single container)**: `docker compose up` (app + engine in one container)
4. **Docker (multi-container)**: App container + engine sidecar container (future, not currently configured)
5. **CI/CD**: GitHub Actions (ubuntu-latest, Bun 1.4.4, Python 3.11)
