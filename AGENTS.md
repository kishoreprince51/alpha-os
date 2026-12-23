# AGENTS.md — Alpha OS coding-agent guide

## 1. Purpose

This file tells coding agents (Antigravity, Roo Code, Codex, Claude Code and others) how to discover and use Alpha OS skills and conventions.

## 2. Project identity

- Project: Alpha OS — Indian AI trading research, strategy development, paper-trading and broker-integrated trading platform.
- Stack: Next.js 16.5 (React 19) + TypeScript + Tailwind/shadcn; Prisma + SQLite; Python 3.11 engine; Bun.
- Repo root: the folder containing this file. Not a git repository.

## 3. Skill discovery

1. Check installed account skills first (Settings). Use existing skills before installing duplicates.
2. Check `~/.agents/skills/` for local skills.
3. Check `trading-memory/*/SKILL.md` for trading-strategy skills.
4. Check `src/lib/skills/*` for the in-app skill manager.
5. Check `docs/SKILLS_*` and `docs/EMPLOYEE_*` for skill governance.
6. Project-specific skills live under `.agents/skills/` (to be created as needed).
7. See SKILLS_INDEX.md for the full list.

## 4. Conventions

- Preserve existing working features, DB schemas, API contracts, frontend architecture.
- Do not rebuild working functionality; do not create competing architectures.
- Live trading stays disabled by default (paper trading default).
- Deterministic code computes money, risk, Greeks, orders; LLMs research/propose only.
- Never label scraped/cached data as live; use honesty labels.
- No secrets committed; use env vars.
- Keep the local dev profile lightweight; avoid unnecessary containers.

## 5. Verification

- TS typecheck: `bunx tsc --noEmit`.
- Build: `bun run build`.
- Engine tests: `cd engine && python -m pytest tests/ -q`.
- API tests: `bun run scripts/api_test.mjs`.
- Backtest verdict: `bun scripts/test_backtest_verdict.ts`.

## 6. Documentation

Maintain the required docs list (see master prompt section 19). Documentation must reflect actual implementation. Update IMPLEMENTATION_STATUS.md with phase status.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
