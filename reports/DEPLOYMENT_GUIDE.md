# Deployment Guide

**Date:** 2026-12-22

## Prerequisites

- Windows PowerShell, Python 3.11, Bun 1.4.4, Node.js.
- Project root: `D:/ai_agent_email/PROJECT_ALPHA_SENIOR_TRADER_UPGRADE 2`.

## Steps

1. `bun install` (or use existing node_modules).
2. Create `.venv`: `python -m venv .venv` then `.venv/Scripts/pip install -r engine/requirements.txt`.
3. `bun run env:ensure` (adds missing keys, points ENGINE_PYTHON at venv).
4. Set `AUTH_SESSION_SECRET` (32+ chars) in `.env`.
5. Migrate DB: `bun run db:migrate`.
6. Seed: `bun run db:seed`.
7. Start: `bun run dev` (or `node node_modules/next/dist/bin/next dev --webpack -p 3000`).
8. Health: `curl http://127.0.0.1:3000/api/health`.

## Build

- `bun run build` (stop dev server first to avoid db lock).
- Standalone assets copied by scripts/copy-standalone-assets.mjs.

## Safety

- Keep `LIVE_TRADING_ENABLED=false` and `ENABLE_LIVE_ORDER_EXECUTION=false`.
- Never enable live broker execution.