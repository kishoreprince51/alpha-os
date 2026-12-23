# ALPHA_OS_AUDIT.md

Audit date: 2026-12-18. Root: project directory containing this file (not a git repo).

## Stack

- Next.js 16.5.0 (App Router, React 19) + TypeScript + Tailwind/shadcn; Prisma 6 + SQLite; Python 3.11 engine; Bun 1.4.4; Node 24.19.0.
- Entry: `bun run dev` / `bun run build`; API routes under `src/app/api`; UI in `src/components/alpha` + `src/components/office`.

## Working modules (verified previously)

- Owner auth (proxy.ts + ownerGuard + RBAC + rate limits + CSRF same-origin).
- Committee pipeline, independent risk firewall (`engine/alpha/risk.py`), paper trading (atomic fills, reconciliation), backtesting with effective-dated Indian charges (`engine/alpha/paper.charges`), backtest verdict classifier.
- Market data adapters with honesty labels, F&O greeks (TS + Python, finite-difference validated), Kronos surrogate, quant walk-forward, ML learning kernel (`engine/alpha/learning`), strategy tournament.
- Agent office, Telegram, skills manager, 93 API routes, 85 Prisma models.
- New: unified Strategy Registry (`engine/alpha/strategy_registry.py`), Alpha Strategy Intelligence (`alpha_strategy_intelligence/`), Indicator Intelligence (`alpha_indicator_intelligence/`), MCP Tool Registry (`engine/alpha/mcp_registry.py`), Repository & Skills Sync (`src/lib/sync`, `/api/sync`, `/repo-sync` UI).

## Gaps relevant to QuantDinger integration

- No QuantDinger core runtime, Factor Lab or Strategy Evolution yet (now cloned to `vendor/quantdinger`).
- No Indian market module matching QuantDinger's market registry (partially addressed: `engine/alpha/india_market.py`).
- No Indian broker adapter; live trading disabled by design.
- No separate frontend duplication needed: reuse Alpha OS Next.js UI; QuantDinger-Vue is a separate repo and is not integrated.

## Constraint check

- Node/Next SSR cannot host QuantDinger's Flask app directly; integrate via adapter/registry + optional sidecar process, not by merging codebases blindly.
- Hardware: limited RAM; avoid loading QuantDinger's full dependency stack into the main Node/Python process until measured.

## Isolation

- No Creator OS or unrelated project assets found or used.
