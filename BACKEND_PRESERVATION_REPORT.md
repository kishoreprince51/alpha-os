# Backend Preservation Report

## 1. What was preserved

- All existing backend APIs and their contracts.
- Authentication system (unchanged).
- Database (additive migrations only; no destructive changes).
- Agent infrastructure (roster, office state, assignments, reports, approvals, ledger, audit).
- Trading engine (Python) and its commands.
- Market data pipeline.
- Paper trading lifecycle.
- Risk engine.
- Telegram integration.
- Scheduler.

## 2. What was added (additive only)

- Prisma model `ChiefDecision` (additive migration).
- `src/lib/org/hierarchy.ts` — pure data mapping.
- `src/lib/chief/*` — Chief Trading Agent layer reusing existing services.
- API routes: `/api/org/hierarchy`, `/api/chief/decision`, `/api/boss/overview`, `/api/boss/delegate`.
- Frontend components: `src/components/boss/boss-dashboard.tsx`, `src/components/chief/chief-trading.tsx`.
- One fix in `src/lib/capital/decimal.ts`: `bpsUp` now divides by `10000n * SCALE` (correct basis-point math; previously 10,000x too large).

## 3. What was modified (minimal, backward compatible)

- `src/lib/paper-orders.ts` execution path: chief calls `placeOrder` unchanged.
- `src/components/alpha/alpha-app.tsx`: added Boss Dashboard and Chief Trading nav items and views; existing items preserved.
- `tsconfig.json`: target ES2017 → ES2020 (required for BigInt literals).

## 4. No destructive changes

- No existing tables dropped or renamed.
- No existing endpoints removed.
- No existing pages removed.
- No authentication changes.
- No mandatory paid services introduced.
