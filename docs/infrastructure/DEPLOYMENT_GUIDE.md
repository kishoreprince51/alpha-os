# Alpha OS — Deployment Guide

**Date:** 2026-12-25  
**Phase:** 5

## 1. Prerequisites

| Dependency | Version | Check Command |
|---|---|---|
| Bun | 1.4.4+ | `bun --version` |
| Node.js | 20+ (for tooling) | `node --version` |
| Python | 3.11+ | `python --version` |
| Git | 2.40+ | `git --version` |
| Docker (optional) | 24+ | `docker --version` |

## 2. Local Development

```bash
# 1. Clone repository
git clone https://github.com/kishoreprince51/alpha-os.git
cd alpha-os

# 2. Install dependencies
bun install

# 3. Generate Prisma client
bunx prisma generate

# 4. Create .env from template
cp .env.example .env
# Edit .env — set AUTH_SESSION_SECRET, OWNER_SETUP_TOKEN, etc.

# 5. Initialize database
bun run db:migrate

# 6. Seed (optional, for development)
bun run db:seed

# 7. Start dev server
bun run dev
# → http://127.0.0.1:3000
```

## 3. Production (Local / Self-Hosted)

```bash
# 1. Ensure .env is configured (production values)
# 2. Install + generate
bun install --frozen-lockfile
bunx prisma generate

# 3. Migrate database (creates backup first)
bun run db:migrate

# 4. Build
bun run build

# 5. Start
bun run start
# → http://127.0.0.1:3000 (or PORT from .env)
```

**Health check**: `curl http://127.0.0.1:3000/api/health`

## 4. Docker Deployment

### 4.1 Build and Run

```bash
# Build image
docker build -t alpha-os:latest .

# Run with compose
docker compose up -d

# Check health
docker compose ps
curl http://127.0.0.1:3000/api/health
```

### 4.2 Docker Configuration

- **Dockerfile**: Multi-stage build (deps → builder → runner)
- **Non-root user**: `nextjs` (UID 1001)
- **Health check**: `curl -f http://localhost:3000/api/health`
- **Persistent volumes**: `alpha_os_data` (database), `alpha_os_backups` (backups)
- **Restart policy**: `unless-stopped`
- **Engine mode**: `cli` (Python invoked per-request; no sidecar needed)

### 4.3 Environment Variables in Docker

Set via `docker-compose.yml` environment section or `.env` file mounted at `/app/.env`.

**Critical**: Never bake secrets into the Docker image. Use environment variables or Docker secrets.

## 5. CI/CD (GitHub Actions)

The CI workflow (`.github/workflows/ci.yml`) runs on push to `release/**` branches and PRs to `master`/`main`.

### Jobs

| Job | Purpose | Duration |
|---|---|---|
| `typecheck-and-build` | TypeScript + production build | ~2 min |
| `lint` | ESLint (errors fail) | ~1 min |
| `dependency-audit` | `bun audit` | ~1 min |
| `engine-tests` | Python pytest | ~2 min |
| `api-and-security-tests` | Auth, API, security regression | ~5 min |
| `browser-e2e` | Playwright Chromium E2E | ~10 min |

### Deployment Pipeline (Recommended)

1. **Feature branch** → push to `feature/*`
2. **PR to `release/github-publication`** → CI runs all checks
3. **Merge** → CI runs on `release/**` push
4. **Manual deploy** (after CI green) → pull + build + restart on target host

**Note**: Automated deployment to a hosting provider is NOT configured. Deployment is manual after CI verification. This is intentional to prevent accidental production changes.

## 6. Rollback Procedure

### 6.1 Application Rollback

```bash
# 1. Identify the previous working commit
git log --oneline -10

# 2. Checkout previous commit (detached HEAD)
git checkout <previous-commit-sha>

# 3. Rebuild
bun run build

# 4. Restart
# Stop current server (Ctrl+C or kill process)
bun run start
```

### 6.2 Database Rollback

```bash
# 1. List available backups
ls db/backups/

# 2. Restore from backup (dry-run first)
bun run db:restore db/backups/<backup-file>.db db/custom.db

# 3. If dry-run looks correct, execute
bun run db:restore db/backups/<backup-file>.db db/custom.db --confirm --allow-overwrite
```

### 6.3 Emergency Recovery

If the application is completely broken:

1. Stop the server
2. Restore database from latest backup: `bun run db:restore <backup> db/custom.db --confirm --allow-overwrite`
3. Checkout last known good commit: `git checkout <sha>`
4. Rebuild: `bun run build`
5. Start: `bun run start`
6. Verify: `curl http://127.0.0.1:3000/api/health`

## 7. Health Verification After Deployment

```bash
# Basic health
curl -s http://127.0.0.1:3000/api/health | python -m json.tool

# Check specific components
curl -s http://127.0.0.1:3000/api/health | python -c "import sys,json; d=json.load(sys.stdin); print(d['data']['status'])"
```

Expected: `status: "UP"` or `"DEGRADED"` (DEGRADED is acceptable if LLM is not configured).

## 8. Deployment Safety Checklist

- [ ] `LIVE_TRADING_ENABLED=false` in environment
- [ ] `ENABLE_LIVE_ORDER_EXECUTION=false` in environment
- [ ] `AUTH_SESSION_SECRET` is set to a strong value (not the CI placeholder)
- [ ] `OWNER_SETUP_TOKEN` is set (or owner is already set up)
- [ ] Database backup exists before deployment
- [ ] CI pipeline is green on the commit being deployed
- [ ] Health check passes after deployment
- [ ] No `.env` file committed to git
