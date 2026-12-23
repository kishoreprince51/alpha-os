# EXISTING_ENGINE_VS_NAUTILUS_COMPARISON.md

**SIMULATION — NOT LIVE TRADING.** Objective: determine whether a second engine adds meaningful validation, not to manufacture agreement. Dataset is a deterministic synthetic **TEST_ONLY** fixture (300 daily bars, RELIANCE, EQUITY, 1D) — not market data.

## 1. Method

- Fixture: `experiments/nautilus_poc/fixtures/test_only_RELIANCE_daily_240.csv` (300 rows, SHA-256 `018bdbe46cf6d640…` — note filename kept for continuity; row count is 300).
- Strategy conditions: SMA crossover fast 20 / slow 50; initial capital ₹100,000; single instrument; long only; same dates.
- **Existing Alpha engine:** `experiments/nautilus_poc/compare_alpha.py` calls `alpha.backtest._simulate()` — the same deterministic kernel used by `run()` — over the full 300 bars. `engine/alpha/*` was not modified.
- **NautilusTrader:** real job `compare-nautilus-001` submitted through the Phase 2B adapter and `service.py` (NautilusTrader 2.0.0rc11, Python 3.14.4, fixed ₹20/fill, qty 10, slippage NONE).
- Output: `experiments/nautilus_poc/out/phase2b_comparison.json`; repeatable (second Nautilus run with a new job id produced identical metrics; comparison is deterministic).
- Cost-modeling skill (`backtest-cost-modeling`) applied: gross and net are reported separately, fee/slippage breakdown is shown, and the Nautilus flat-fee assumption is flagged as non-statutory.

## 2. Results

| Metric | Existing Alpha engine | NautilusTrader | Difference / note |
|---|---|---|---|
| Initial capital (INR) | 100,000.00 | 100,000.00 | same |
| Final equity (INR) | 102,106.73 | 101,112.70 | −994.03 |
| Gross P&L (INR) | 2,144.70 | 1,212.70 | −932.00 |
| Fees and costs (INR) | 23.67 | 100.00 | +76.33 |
| Slippage (INR) | 14.30 | 0.00 | −14.30 |
| Net P&L (INR) | 2,106.73 | 1,112.70 | −994.03 |
| Max drawdown | 1.03% | 1,001.20 INR (0.9856%) | different equity path |
| Win rate | 100% (1 trade) | 100% (2 closed trades) | small sample |
| Profit factor | null (no losses) | 999.0 (cap, no losses) | not comparable |
| Trade count | 1 | 2 closed + 1 open position | different exit rules |
| Orders generated | 2 (entry+exit) | 5 | Nautilus trades every crossover; open position at end |
| Orders filled | 2 | 5 | 0 rejected on either side |
| Rejected orders | 0 | 0 | — |
| Positions | 0 open (liquidated at end) | 3 records: 2 closed, 1 LONG open (marked to market) | data-quality warning raised |
| Execution timing | signal on close → filled NEXT_OPEN | signal on close → market fill at same bar close | deliberate difference |

## 3. Why the engines differ (each attributed)

1. **Bar-processing / execution convention:** Alpha executes a close-computed signal at the **next bar's open** to avoid look-ahead; NautilusTrader's backtest market order fills at the **same bar close** where the strategy submits it. This changes entry/exit prices and explains most of the P&L gap.
2. **Exit logic:** Alpha's `SMA_CROSS` applies its own exit rules and mandatory end-of-period liquidation (one closed trade); Nautilus exits only on the opposite crossover and leaves the third position open at period end (flagged as a data-quality warning, position marked to market at final close).
3. **Position sizing:** Alpha uses fixed-fractional risk sizing (0.3% risk, 10 shares at entry); Nautilus uses the job's fixed quantity (10 shares).
4. **Fees:** Alpha applies date-aware Indian statutory charges (STT, exchange, GST, SEBI, stamp, DP) = ₹23.67; Nautilus uses flat ₹20 per fill = ₹100.00. The flat fee is a simulated assumption and does **not** model Indian statutory costs.
5. **Slippage:** Alpha applies 6 bps spread/impact = ₹14.30; Nautilus contract accepts only `slippage.model: NONE` = ₹0.
6. **Instrument specification:** Alpha treats the fixture as a generic daily OHLC instrument with delivery charges; Nautilus models a simulated XNSE Equity with 2-decimal price precision and lot size 1.
7. **Account valuation:** Nautilus's account report is cash-only; Phase 2B marks open positions to market for equity/drawdown (a defect found and fixed in `service.py` during this phase).
8. **Timestamps:** Both consume the same timestamps; Nautilus report timestamps are UTC (ISO), fixture timestamps are +05:30 — equivalent instants verified by the fill-to-bar matching in the service.

## 4. Does NautilusTrader add meaningful validation?

**Yes, as a second, independent implementation — with limits.** It independently reproduces strategy execution logic, order/fill lifecycle, cash accounting and position tracking with an event-driven Rust core, and it surfaces conventions that Alpha's engine encodes implicitly (next-open execution, end-of-period liquidation, statutory fee schedule). Discrepancies were explainable by documented model differences rather than unexplained arithmetic errors.

**Limits:** With only a synthetic 300-bar fixture, small trade counts and only one strategy family, the comparison cannot establish which engine is "more correct" for Indian equities. Nautilus does not yet provide value beyond Alpha for Indian statutory costs, slippage, partial fills or liquidity, because those models are not configured. This is a validation aid, not a replacement for the existing engine.

## 5. Not covered

Real NSE data, options/F&O, intraday bars, multiple instruments, slippage/partial fills, corporate actions, taxes beyond the flat fee, or historical contract rollover. All are future work requiring separate approval.
