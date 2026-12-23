# POSITIVE PAPER TRADING E2E

**Date:** 2026-12-06
**Harness:** `scripts/test_paper_upgrade_e2e.mjs`
**Result:** **85 passed, 0 failed** (exit 0)

## What "positive" means here
The lifecycle is exercised end-to-end against the real HTTP surface on an isolated DB copy, with a MOCK (not live) market-data source. Every fill is explicitly labelled `SIMULATED`. No real money is at risk and `LIVE_TRADING_ENABLED` stays false.

## Sections exercised (all PASS)
- **A. Accounts** — creation, activation, negative capital rejected, capital changes audited, default-account delete blocked, portfolio reports the active account.
- **B. Budget configuration** — materialised defaults capital-coherent, dry-run realistic order passes the coherent gate (was `BUDGET_BLOCKED`), owner config persisted, Telegram bot connected via mock API.
- **C. Universal market-data MCP** — 16+ read-only tools present; OHLC returns MOCK-labelled bars with provenance; financial statements honestly `UNAVAILABLE`; market depth never fabricated; unknown tool rejected.
- **D. Market order lifecycle** — order filled (SIMULATED), honest spread/impact, date-aware charges, full status history, risk plan attached, position opened, protective SL auto-placed, equity identity, Telegram fill event delivered via mock API.
- **E. Risk gates** — oversized order blocked (422), kill switch engages/blocks all (423)/lifts with confirmation, event delivered.
- **F. Limit order lifecycle** — far-below limit stays OPEN (no fictitious fill), paper tick does not fill it, modification recorded, crossed limit fills at the better honest price, cancel recorded.
- **G. Stop-loss market exit** — protective SELL SL_M fires and fills at market price (never above), position closes, exit journalled with STOP reason, charges on both legs.
- **H. Trailing stops** — entry with trailing config fills, position carries trail config, monitor shows stop distance, paper tick runs trailing updates without error.
- **I. Loss forensics** — deterministic loss classification, charges/slippage totals, guardrails (no AI risk escalation).
- **J. Strategy backtesting** — run completes with train/test split, date-aware charges, multi-axis verdict (never EDGE), MOCK source labelled, walk-forward folds chronological, persisted + listed, unknown symbol rejected.
- **K. Data status surface** — freshness audit honest (NO_DATA when no quotes), accounts consistent.
- **L. Paper/live isolation** — every fill labelled SIMULATED in the audit trail, live-trading flags documented false in `.env.example`, real DB untouched (canary).

## Honest limitations
- Market data is MOCK/SIMULATED; no live broker feed or real fills.
- Telegram is a mock API; delivery is verified through it, not a real bot.
- No real-money execution is performed or claimed.
