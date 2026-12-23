# Independent Audit — Architecture Report

Date: 2026-12-21.

## Observed architecture

- Frontend: Next.js 16.5 with React 19, TypeScript, Tailwind.
- Backend: Next.js API routes on Node runtime.
- Database: Prisma with SQLite.
- Engine: Python 3.11 subprocess for indicators, risk, backtest and order logic.
- Paper trading: central paper OMS and paper ledger.
- Capital: central capital ledger and reservation system.
- Risk: central risk configuration and evaluation.
- Market data: department gateway with permission categories.
- Strategy validation: 13-stage Python pipeline with TypeScript API.
- Agents: in-app office and scheduler, but no broker execution path.

## Authority findings

- One capital ledger and one position ledger are present.
- One paper OMS and one risk engine are present.
- No broker execution gateway is implemented.
- The governance authorization endpoint can issue a live-order authorization without proving risk, capital or broker state.

## Data flow

Market data -> data quality validation -> strategy and committee logic -> risk evaluation -> paper order placement -> paper fill simulation -> position update -> capital settlement -> audit log.

No live broker execution exists in the observed code. Live capital controls exist but are disabled by default and have no capital account in the main database.

## Hidden execution pathways found

- `src/app/api/governance/authorize-live/route.ts` can return `authorized: true`.
- `src/app/api/capital/live/route.ts` can enable live capital only after owner confirmation and a verified broker balance. No broker balance exists in the main database.
- No route in the inventory submits an order to a broker.

## Circular dependencies or duplicate authority

No second OMS, capital ledger or risk manager was found. The governance authorization endpoint is an extra decision point that can bypass the intended control flow.
