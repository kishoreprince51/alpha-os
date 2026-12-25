# Alpha OS — Hosting Cost Comparison

**Date:** 2026-12-25  
**Phase:** 5  
**Sources**: Official provider documentation (checked December 25, 2026)

## 1. Alpha OS Requirements

| Requirement | What Must Be Verified |
|---|---|
| Frontend hosting | Next.js 16 SSR/standalone build |
| Backend hosting | Long-running Node.js process (API routes, scheduler) |
| Python engine | Python 3.11+ runtime, 128-256 MB RAM per invocation |
| Database | SQLite with durable filesystem (WAL mode, no ephemeral loss) |
| Worker | In-process scheduler (embedded in Next.js) |
| Scheduler | Reliable scheduling without duplicate jobs |
| File storage | Persistent volumes for DB + backups |
| Backups | Export, retention, restore capability |
| Cost | Genuine ongoing ₹0 availability or stated cost |
| Reliability | Sleep, suspension, service limitations |

## 2. Provider Comparison

### 2.1 Render

| Attribute | Value |
|---|---|
| **Free tier** | 750 instance hours/month, 512 MB RAM web service |
| **Sleep policy** | Spins down after 15 minutes of inactivity; takes ~1 min to wake |
| **Filesystem** | Ephemeral — local files lost on redeploy/restart/spin-down |
| **SQLite durable?** | **No** — ephemeral filesystem destroys DB on spin-down |
| **Postgres (free)** | Free Postgres expires 30 days after creation |
| **Persistent disk** | Paid only (attached disk) |
| **Background workers** | Paid only |
| **Credit card required** | No (for free tier) |
| **Verdict** | **NOT SUITABLE** — ephemeral filesystem destroys SQLite data; free Postgres expires in 30 days |

### 2.2 Fly.io

| Attribute | Value |
|---|---|
| **Free tier** | $5/month usage credit (with card) or $1 one-time (no card, 7 days) |
| **Sleep policy** | Without card: machines stop after 5 min. With card: machines run continuously within $5 budget |
| **Filesystem** | Persistent volumes available ($0.15/GB/month) |
| **SQLite durable?** | **Yes** — persistent volumes supported |
| **Managed Postgres** | Developer plan, paid from $5 credit |
| **Background workers** | Yes (machines stay running) |
| **Credit card required** | Yes (for monthly $5; $1 welcome credit without card, expires 7 days) |
| **Cost reality** | $5/month credit covers ~1 small machine (256 MB, $2.19/month) + volume ($0.15/GB) + egress. May exceed $5 with usage. |
| **Verdict** | **SUITABLE with caveats** — persistent volumes support SQLite; $5/month credit may be sufficient for small deployment but is usage-based, not unlimited |

### 2.3 Railway

| Attribute | Value |
|---|---|
| **Free tier** | $5/month usage credit, no credit card required |
| **Sleep policy** | Services sleep after 5-10 min of inactivity; wake on next request |
| **Filesystem** | Volumes supported (0.5 GB free tier) |
| **SQLite durable?** | **Partially** — volumes persist data, but service sleeps (scheduler stops) |
| **Background workers** | Service sleeps when idle — **scheduler stops** |
| **Credit card required** | No |
| **Cost reality** | $5/month credit; sleeping services incur no compute charges |
| **Verdict** | **PARTIALLY SUITABLE** — volumes support SQLite, but service sleep breaks scheduler and background workers |

### 2.4 Vercel (Hobby)

| Attribute | Value |
|---|---|
| **Free tier** | 100 GB transfer, 1M edge requests, 1M function invocations, 4 CPU hours/month |
| **Sleep policy** | Serverless — functions spin up per request |
| **Filesystem** | Ephemeral — no persistent storage |
| **SQLite durable?** | **No** — serverless, no persistent filesystem |
| **Background workers** | **No** — serverless only, no long-running processes |
| **Scheduler** | **No** — no persistent process for scheduling |
| **Verdict** | **NOT SUITABLE** — serverless architecture incompatible with SQLite persistence, background workers, and scheduler |

### 2.5 Cloudflare Workers/Pages

| Attribute | Value |
|---|---|
| **Free tier** | Unlimited static requests, 100K Worker requests/day, 10 CPU hours/month |
| **Sleep policy** | Serverless — per-request execution |
| **Filesystem** | **No persistent filesystem** |
| **SQLite durable?** | **No** — no persistent storage (D1 is separate product) |
| **Background workers** | **No** — no long-running processes |
| **Scheduler** | Cron triggers available (limited) |
| **Verdict** | **NOT SUITABLE** — no persistent filesystem for SQLite; serverless incompatible with in-process scheduler |

### 2.6 Self-Hosted (Local / VPS)

| Attribute | Value |
|---|---|
| **Cost** | ₹0 (existing hardware) or VPS cost ($3-5/month for basic VPS) |
| **Sleep policy** | None — always running |
| **Filesystem** | Fully persistent (local disk) |
| **SQLite durable?** | **Yes** — local filesystem |
| **Background workers** | Yes — in-process scheduler runs continuously |
| **Scheduler** | Yes — no duplicate risk (single instance) |
| **Credit card required** | No (for local) |
| **Verdict** | **RECOMMENDED** — fully compatible with all Alpha OS requirements; ₹0 on existing hardware |

## 3. Recommendation

### 3.1 Primary Architecture: Self-Hosted (Local / Existing Hardware)

**Rationale**: Alpha OS requires:
- Persistent SQLite filesystem (ephemeral hosting destroys data)
- Long-running process for scheduler and background workers
- Python runtime for engine
- No sleep/suspension (scheduler must run continuously)

No free-tier cloud provider meets ALL these requirements simultaneously. Self-hosted on existing hardware is the only ₹0 option that fully satisfies the architecture.

**Deployment**: `bun run build && bun run start` on the user's machine or a dedicated server.

**Limitations**:
- Requires the host machine to be running 24/7
- No automatic failover or redundancy
- User is responsible for backups and updates

### 3.2 Fallback Architecture: Fly.io (with credit card)

**Rationale**: If cloud hosting is required, Fly.io is the only provider that supports persistent volumes + long-running processes within a free credit.

**Cost**: $5/month credit (requires credit card). Covers ~1 small machine + 1 GB volume. May exceed $5 with higher usage (egress, additional machines).

**Limitations**:
- $5/month credit is usage-based, not unlimited
- Requires credit card (even for "free" tier)
- Machine stops if credit exhausted
- No guarantee of permanent ₹0 — credit can run out

### 3.3 Not Recommended

| Provider | Reason |
|---|---|
| Render | Ephemeral filesystem destroys SQLite; free Postgres expires in 30 days |
| Railway | Service sleep breaks scheduler and background workers |
| Vercel | Serverless — no persistent storage, no background processes |
| Cloudflare | No persistent filesystem for SQLite |
| Heroku | No free tier (removed in 2022) |

## 4. Cost Summary

| Architecture | Monthly Cost | ₹0? | Meets All Requirements? |
|---|---|---|---|
| Self-hosted (local) | ₹0 | Yes | Yes |
| Fly.io (with card) | $0-5/month (usage-based) | Partially | Yes (with volume) |
| Railway (free) | $0 (within $5 credit) | Yes | Partially (sleep breaks scheduler) |
| Render (free) | $0 (within 750 hours) | Yes | No (ephemeral FS) |
| Vercel (hobby) | $0 | Yes | No (serverless) |

## 5. Provider Policy Changes

Free-tier policies change frequently. The information above was verified on December 25, 2026 using official provider documentation. Always check the provider's current terms before deploying.

**Sources**:
- Render: https://render.com/docs/free
- Fly.io: https://docs.fly.io/about/free-plan
- Railway: https://docs.railway.com/pricing/free-plan
- Vercel: https://vercel.com/docs
- Cloudflare: https://developers.cloudflare.com/workers/platform/limits
- Fly.io pricing: https://fly.io/pricing
- Heroku: https://www.heroku.com/pricing

## 6. External Setup Still Required

For any cloud deployment:
1. Create provider account (may require credit card for Fly.io)
2. Configure environment variables (secrets)
3. Set up off-device backup (manual or automated)
4. Configure domain/DNS (optional, may cost extra)
5. Set up monitoring (external uptime checker recommended)
