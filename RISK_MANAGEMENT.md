# RISK_MANAGEMENT.md — Project Alpha v1

**Principle:** the risk engine is deterministic Python (`engine/alpha/risk.py`), pure-function, fully unit-tested. Agents (including the LLM) may *propose* trades; only the engine *disposes*. There is no code path — and no prompt — by which an AI agent can modify sizing, limits, or bypass a block.

---

## 1. Sizing contract (fixed-fractional, cap-adjusted down)

```
risk_amount      = equity × max_risk_per_trade_pct
per_share_risk   = |entry − stop|
qty_risk         = floor(risk_amount / per_share_risk / lot) × lot
qty_cap          = floor(equity × max_single_stock_pct / entry / lot) × lot   ← exposure cap
qty              = min(qty_risk, qty_cap)        # ONLY reduced, never increased
max_loss         = qty × per_share_risk          # ≤ configured per-trade risk, always
```

- Notional is additionally capped at equity (leverage factor 1). `leverage_enabled` has no setter anywhere in the codebase; enabling via API returns `403 LEVERAGE_PROHIBITED` (audited).
- **No martingale, no revenge trading:** after losses equity shrinks ⇒ risk amount shrinks. Tests assert sizing can never grow after a losing trade (`test_no_martingale_after_losses`, `test_wide_stop_gets_sized_down_never_up`, `assert_no_martingale` QA helper).

## 2. Deterministic gate — every order passes ALL checks

| Check | Default | Behavior |
|---|---|---|
| SYSTEM_TRADING_ENABLED | trading on, kill switch off | any order/approval blocked when engaged |
| LEVERAGE_DISABLED | — | always enforced |
| DAILY_LOSS_LIMIT | 1.5% of equity | block + auto-engage kill switch |
| WEEKLY_DRAWDOWN | 6% of equity | block + auto-engage kill switch |
| CONSECUTIVE_LOSS_DAYS | 3 | block + auto-engage kill switch |
| DAILY_ORDER_RATE | 10 orders/day | block |
| EVENT_WINDOW | ≤4 h before high-impact event (sector-matched) | block new entries |
| GEOMETRY | stop on losing side, entry>0 | block |
| MIN_RISK_REWARD | ≥ 1.2 | block (missing target ⇒ block) |
| POSITION_SIZE_NONZERO | — | block if rounds to zero |
| MAX_SINGLE_STOCK | 10% incl. new notional | sizing reduced first; block if still violated |
| SECTOR_CONCENTRATION | 25% incl. new notional | block |
| MAX_OPEN_POSITIONS | 8 | block |
| CASH_AVAILABLE | notional ≤ cash | block |

Output: `{verdict: ALLOWED|BLOCKED, checks:[{name,passed,detail}], halts[], position_size, max_loss_estimate, risk_reward_ratio, sized_down_by_cap}` — rendered verbatim in the UI (Risk → What-if dry run) and stored with recommendations.

## 3. Kill switch

- **Manual:** UI button or `POST /api/risk/kill {engage:true, reason}` — blocks orders/approvals/research runs, cancels pending approvals. Lifting requires `{confirm:true}` and is audited.
- **Automatic triggers (evaluated after every gate):** daily-loss breach, weekly drawdown breach, consecutive-loss halt. Auto-engage writes a CRITICAL `RiskEvent` + audit entry; the UI shows a global banner.
- **QA-verified:** engaging blocks the committee (423), orders (423); lifting without confirm → 428; lifting with confirm re-enables — all covered by the API suite.

## 4. Capital survival report (Feature 5-lite)

Computed live on the Risk page: utilization, remaining daily/weekly budgets, **all-stops-hit stress loss**, **volatility-doubling stress loss**, 10% emergency-reserve target, consecutive-loss counter. Note rendered with the report: *"Estimates use stated stops; gap risk can make real losses exceed stop levels. Never use loss-recovery sizing."*

## 5. Data-truth rules that protect risk math

- Sizing/valuation/exit triggers use **labeled** prices (MOCK/LIVE) only — never UNOFFICIAL Yahoo values.
- Stale inputs (>24 h daily bar) block recommendations; positions with unavailable prices are excluded from valuation and listed as `priceUnavailable` (DATA UNAVAILABLE — never invented).
- Simulated fills carry deterministic slippage (seeded) + statutory charge estimates labeled *indicative*.

## 6. Optional live-trading gate (future work — disabled in v1 code)

Enabling live orders is NOT a settings toggle. It requires, per SEBI circular (Feb 4, 2025) and exchange implementation standards:
1. Broker API subscription + app approval (Kite Connect / SmartAPI / Upstox).
2. Static-IP whitelisting with the broker (self-hosted algos; one IP per client, ≤1 update/week).
3. UCC + exchange Algo-ID tagging on every order (generic ID ≤10 orders/sec; exchange registration above TOPS threshold).
4. Rate limiting ≤10 OPS (engine seam throttles ≤2 by design).
5. Broker-side kill switch + this engine's kill switch wired to broker cancel-all.
6. Explicit operator approval flow (2FA-style confirmation per order) + audit trail retained.
7. Re-run of the full test suite plus paper-forward operation period.

Until every box above is checked, `LIVE_TRADING_ENABLED=false` and no order ever leaves the paper seam.

## 7. Prohibited by design (asserted by tests)

Doubling position size after losses (martingale) · revenge trading (no code path increases risk) · unlimited leverage (403 + no setter) · exceeding daily/weekly/exposure limits (gate + tests) · trading on stale or invented data (freshness gates) · AI override of any limit (engine is pure code; LLM never touches it).

---

## 2026-12-06 Risk Engine Hardening

- **Numerical safety (fail-closed)**: `evaluate_trade` rejects NaN, ±inf, zero/negative prices, non-integer or non-positive quantities, invalid lot sizes, negative equity and negative capital before any sizing. A stale labeled reference price is rejected when the caller supplies its age and the config sets a maximum.
- **Liquidity**: in live-eligible contexts a missing or stale ADV is a REJECTION (`LIQUIDITY_DATA_REQUIRED`), never a silent skip. Research/paper mode applies a documented conservative policy (single-stock notional cap) and says so in the check detail.
- **Portfolio analytics**: `portfolio_risk` returns historical VaR, parametric VaR (normal assumption, understates tails — stated), Expected Shortfall, worst/best return and gross/net/sector exposure. `volatility_target_weight` sizes to a target volatility with a leverage cap and refuses to guess on insufficient history.
- **Ledger integrity**: fills are atomic and idempotent; positions are account-scoped; `reconcilePaperLedger` reports any position/fill divergence without mutating history.
- **Unchanged permanent policy**: `LIVE_TRADING_ENABLED=false`; the deterministic risk service cannot be bypassed by research agents or the LLM; no leverage; loss-limit halts and the kill switch remain deterministic.
