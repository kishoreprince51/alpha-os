# 12 — RISK AND PORTFOLIO MANAGEMENT QA (PHASE J)

**Verdict:** The deterministic risk gateway works and cannot be bypassed through the observed API paths; LLM/agents cannot place orders. Portfolio risk analytics are broader in code than the tests exercised, and stress/VaR paths were not independently validated.

## 1. Live controls demonstrated

| Control | Evidence |
|---|---|
| Per-symbol exposure cap | 100,000-share BUY → 422 `MAX_SINGLE_STOCK` (₹101,120 > ₹100,000) |
| Kill switch | Engage 200 with reason; order → **423**; disengage requires confirmation (`confirm:true`), then risk state clean |
| Emergency cancel-all | Invoked on engage; reported `{cancelled:[], failed:[]}` |
| Exposure summary | gross/net 0.128%, open risk 0.004%, positions 1 |
| Auth on risk endpoints | ownerGuard; unauth mutation returns 401 (global gate) |
| Risk config validation | ranges enforced; `leverageEnabled:true` explicitly rejected with audit (`LEVERAGE_PROHIBITED`) |
| LLM override | Skills-manager tests assert no order source allows agent-initiated execution; decision API never places orders |

## 2. Unit/integration evidence

- `test_risk.py`, `test_risk_hardening.py` (inside 453 engine tests and the 150 targeted subset): NaN/infinity rejection, invalid sides, invalid stop geometry, negative qty, missing liquidity, numeric invalid halts.
- `test_md_permissions.mjs`: 17/17 — data-permission bypass attempts (not risk limits, but adjacent fail-closed controls).
- Paper ledger: budget/risk checks before order creation; risk-blocked orders do not write fills.
- Risk config defaults: paper-first, no leverage, max risk per trade 0.5%, daily loss 2%, weekly DD 5%, 5 open positions, min RR 1.5 (as exposed by defaults/tests).

## 3. Implemented risk analytics (source inspection)

`engine/alpha/risk.py` includes the deterministic gate, halts, liquidity checks, capital-preservation snapshot, stop-hit and double-volatility stress estimates, VaR/Expected Shortfall outputs, and margin checks. `portfolio.py` provides correlation/min-variance/mean-variance utilities. Presence is not proof: VaR/ES/stress were **not exercised by an independent scenario test** in this audit, and no live portfolio exists to validate them.

## 4. Gaps and defects

| ID | Severity | Finding |
|---|---|---|
| RSK-01 | Medium | Kill switch and limits are verified on a fresh account; multi-position, sector-concentration and correlation limits were not induced live. |
| RSK-02 | Medium | VaR/Expected Shortfall and stress outputs are untested by this audit and should carry confidence/limitation labels in the UI. |
| RSK-03 | Low | Daily/weekly loss halts depend on portfolio history; only the no-halt state was observed. |
| RSK-04 | Low | Emergency cancel-all silently swallows failures into a `failed[]` list — correct, but the UI must surface it prominently. |

## 5. Classification

| Area | Status |
|---|---|
| Deterministic pre-trade gate | PASS |
| Exposure caps / position count | PASS (single-symbol live) |
| Kill switch + cancel-all | PASS |
| Agent/LLM override prevention | PASS (source + tests) |
| Sector/correlation/drawdown halts | PARTIAL / NOT_TESTED live |
| VaR / ES / stress | NOT_TESTED |
| Margin | PARTIAL (approximate) |
