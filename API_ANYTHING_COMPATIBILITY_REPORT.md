# API Anything Compatibility Report

Date: 2026-12-21.

## Alpha OS stack

- Next.js 16.5, React 19, TypeScript, Tailwind.
- Prisma + SQLite.
- Python 3.11 engine.
- Bun 1.4.4.
- Node 26.14.0.

## Compatibility findings

- API Anything requires Node >= 22.13.0. Alpha OS uses Node 26.14.0. Compatible.
- API Anything is TypeScript and Node-based. It can run as a separate local service.
- Alpha OS already uses Playwright Python for browser smoke tests. API Anything uses Playwright-core for Node. Both can coexist.
- API Anything provides MCP and REST. Alpha OS can call it through HTTP or MCP.
- API Anything does not replace Alpha OS risk, capital or execution modules. It remains a data source.
- Integration should be read-only. Write operations and learning endpoints should stay disabled in production.

## Recommendation

Integrate API Anything as an external local service adapter, not as a replacement for Alpha OS modules.
