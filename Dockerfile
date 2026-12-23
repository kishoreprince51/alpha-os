# Project Alpha OS — production image (Next.js standalone + Python engine CLI)
#
# Corrections applied per the production audit:
#   * bun (the project's package manager) with a FROZEN lockfile install;
#   * NO `prisma db push --accept-data-loss` — startup runs the guarded,
#     backup-first, non-destructive migration script and FAILS on any
#     destructive change;
#   * NO masked failures (`|| true` removed) — a failed generate/migrate/seed
#     stops the build/startup instead of pretending success;
#   * production server (`next start` via scripts/start-server.mjs), never
#     `next dev`;
#   * non-root runtime user;
#   * Python in an isolated venv (not system-wide pip);
#   * image healthcheck against the real /api/health endpoint.
FROM node:22-bookworm-slim

# ── system deps: python3 + pip + bun ──
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-venv python3-pip ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
RUN npm install -g bun@1.3.14 && bun --version

# ── python engine venv ──
RUN python3 -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir --upgrade pip
ENV PATH="/opt/venv/bin:$PATH"
COPY engine/requirements.txt /tmp/engine-requirements.txt
RUN /opt/venv/bin/pip install --no-cache-dir -r /tmp/engine-requirements.txt

WORKDIR /app

# ── dependencies: frozen lockfile (bun is the committed package manager) ──
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# ── application source ──
COPY . .

# ── prisma client: failure is FATAL (never masked) ──
RUN bunx prisma generate

# ── production build: TypeScript errors are build errors (see next.config.ts) ──
RUN bun run build

# ── runtime setup: non-root, writable db dir ──
RUN useradd --system --uid 10001 alpha \
    && mkdir -p /app/db \
    && chown -R alpha:alpha /app
USER alpha

ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    ENGINE_MODE=cli \
    LIVE_TRADING_ENABLED=false \
    ENABLE_LIVE_ORDER_EXECUTION=false

EXPOSE 3000

HEALTHCHECK --interval=60s --timeout=10s --retries=3 --start-period=60s \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Startup: guarded migration (backup-first, non-destructive, FAILS loudly on
# destructive drift) → production server. Seed is NOT run implicitly: seeding
# is an explicit operator action (`bun run db:seed`).
CMD ["sh", "-c", "bun run db:migrate && bun run start"]
