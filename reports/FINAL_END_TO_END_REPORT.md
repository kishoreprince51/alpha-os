# FINAL END-TO-END REPORT

**Date:** 2026-12-06

## Executed E2E harnesses
| Harness | Result |
|---|---|
| `scripts/test_alpha3_e2e.mjs` | 61 passed, 0 failed |
| `scripts/test_paper_upgrade_e2e.mjs` | 85 passed, 0 failed |

## Engine suites
| Suite | Result |
|---|---|
| Backtest verdict (golden) | 32 passed, 0 failed |
| ML training pipeline | champion approved, challenger rejected, rollback verified |
| Strategy tournament | 1 accepted, 4 rejected |

## Build/typecheck
- `bunx tsc --noEmit` — exit 0.
- `bun run build` — exit 0.
- `bun audit` — 3 residual (dev-only).

## End-to-end flow demonstrated (mock data)
Owner → departments → budget → market data (MCP) → paper market order → risk gate →
kill switch → limit order → stop-loss exit → trailing stop → loss forensics →
backtest (multi-axis verdict, never EDGE) → committee meeting → decision ledger →
skills discovery → evaluation → training → proposal → approval → deploy → rollback →
two-way Telegram (wrong-user denial, replay protection) → intraday multi-timeframe.

## Not demonstrated (honest)
- Live broker fills, live market data, live Telegram bot, live LLM, Kronos inference,
  Docker build, CI scanners, browser UI walkthrough.

## Evidence
- `/tmp/alpha3-run2.log`, `/tmp/paper-run4.log`.
- `reports/evidence/`.
