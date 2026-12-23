# Regression Test Report

## 1. Commands run

- `bunx tsc --noEmit` → passed (no errors).
- `bun run build` → passed (Next.js production build completed).
- `rm -f db/test-chief.db && DATABASE_URL=file:../db/test-chief.db bun run scripts/db_migrate.ts --db file:../db/test-chief.db` → `RESULT: OK`.
- `DATABASE_URL=file:../db/test-chief.db ENGINE_PYTHON=python LLM_PROVIDER=none bun --conditions=react-server scripts/test_boss_chief.mjs` → 97 passed, 0 failed.

## 2. Engine tests

- `cd engine && python -m pytest tests/test_trade_decision_fno.py -q` → 27 passed (recorded earlier in this project).

## 3. Regression coverage (existing functionality)

- Backend starts and builds.
- TypeScript compiles.
- Database migrates and is accessible.
- Market data pipeline and labelled prices work.
- Paper trading lifecycle (place, fill, cancel, modify) works.
- Risk engine evaluates proposals.
- Decision engine evaluates decisions.
- Orchestrator committee runs.
- Office assignments, reports, approvals, ledger, audit work.
- Capital Enforcement Engine works (paper and live ledgers).
- Telegram inbound routing blocks trading/budget/override commands.
- MCP trading tools are blocked.

## 4. New functionality coverage

- Hierarchy validation and delegation.
- Chief decision schema and candidate comparison.
- WAIT / NO TRADE support.
- Options analytics and payoff calculations.
- Probability methodology (null with explicit reason).
- Independent risk review.
- Approved paper execution reaches paper execution.
- Rejected decisions cannot reach execution.
- Decision history and Boss overview.
- Jev provider failure falls back to local deterministic.
- Capital bypass attempts blocked (API, MCP, Telegram, agent override).

## 5. Known limitations

- Jev external provider is optional and unconfigured in this environment; only the fallback path was tested.
- Live trading remains disabled by default; only the fail-closed checks were tested.
- No browser or end-to-end UI tests were run; the frontend build passed.
