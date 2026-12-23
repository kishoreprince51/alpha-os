# Alpha OS Baseline Audit

## 1. Project root and stack

- Framework: Next.js (App Router) with React, TypeScript, Tailwind, Prisma, SQLite.
- Backend: Next.js API routes under `src/app/api`.
- Database: SQLite via Prisma (`db/custom.db`), migrations in `prisma/migrations`.
- Trading engine: Python engine under `engine/` called through `src/lib/engine.ts`.
- Agents: office/agent registry in `src/lib/office/*`, roster in `src/lib/office/roster.ts`.

## 2. Existing working features (preserved)

- Authentication and dev bypass (`AUTH_DEV_BYPASS`).
- Market data pipeline and instrument master (`src/lib/market-data/*`).
- Paper trading (`src/lib/paper-orders.ts`, `src/lib/paper-accounts.ts`).
- Risk engine (`src/lib/risklib.ts` + Python `risk.evaluate`).
- Decision engine (`src/lib/decision.ts`, `evaluateDecision`).
- Orchestrator committee (`src/lib/orchestrator.ts`).
- Office assignments, reports, approvals, ledger, audit (`src/lib/office/*`, `src/lib/approvals.ts`, `src/lib/ledger.ts`, `src/lib/audit.ts`).
- Telegram inbound routing (`src/lib/office/tg-inbound.ts`).
- Scheduler (`src/app/api/scheduler`).
- Capital Enforcement Engine (added in the previous Capital Constitution task).

## 3. Existing API endpoints (unchanged contracts)

- `/api/office/*`, `/api/decision/*`, `/api/orchestrator/*`, `/api/paper/*`, `/api/risk/*`, `/api/capital/*`, `/api/market-data/*`, `/api/telegram/*`, `/api/scheduler`, `/api/settings`, `/api/agents`, `/api/reports`, `/api/ledger`, `/api/audit`, `/api/approvals`.

## 4. Existing database models (preserved, additive only)

- Instrument, PriceBar, PaperAccount, PaperOrder, PaperPosition, PaperTrade, TradePlan, TradeEvent, Recommendation, RiskConfig, BudgetConfig, AgentProfile, EmployeeAssignment, ChiefDecision (new, additive), CapitalAccount, CapitalLedgerEntry, CapitalReservation, CapitalRejection (new, additive).

## 5. Existing agent infrastructure (reused, not duplicated)

- Roster roles and departments in `src/lib/office/roster.ts`.
- Office state and assignments in `src/lib/office/state.ts` and `src/lib/office/assignments.ts`.
- LLM provider abstraction in `src/lib/llm.ts`.

## 6. Baseline test counts before this task

- Engine tests: `cd engine && python -m pytest tests/test_trade_decision_fno.py -q` -> 27 passed (recorded earlier).
- TypeScript: `bunx tsc --noEmit` passed after Capital Constitution fixes.
- Database: 1 PaperAccount ("Primary Paper Account", initialCapital 1,000,000), 0 orders/positions/trades, 43 instruments, 27,800 price bars.

## 7. Proposed architecture mapping

| Proposed node | Existing module reused |
|---|---|
| Boss (CEO) | `src/lib/office/ceo.ts`, `src/lib/office/roster.ts` (CEO role) |
| Chief Trading Agent | `src/lib/decision.ts`, `src/lib/orchestrator.ts`, `src/lib/office/roster.ts` (OPERATIONS_MANAGER) |
| Risk Management Agent | `src/lib/risklib.ts` (independent) |
| Data Intelligence Agent | `src/lib/market-data/*` |
| Execution Agent | `src/lib/paper-orders.ts` |
| System Management Agent | `src/lib/office/*`, MCP manager, skills manager |
| Options Trading Agent | Python engine `fno.*`, `mock.chain` |

No second orchestration framework was created. The new hierarchy is a pure data mapping in `src/lib/org/hierarchy.ts`.
