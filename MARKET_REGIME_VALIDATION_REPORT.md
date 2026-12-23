# MARKET-REGIME VALIDATION REPORT — Phase 3

Date: 2026-12-21. Engine: `alpha_strategy_intelligence/regime.py` (`detect`, `strategy_regime_performance`). Dataset: **TEST_ONLY synthetic fixture** `experiments/validation/fixtures/test_only_regime_daily.csv` (2,168 daily bars, 2015-01-02 → 2023-04-25, generator seed 20260303). **This is not market data.**

## 1. Method

- Point-in-time labels from 20-day return and 20-day annualised volatility; 75th-percentile volatility = `HIGH_VOLATILITY`; `ret_20 > +5%` = `BULL_TREND`; `< -5%` = `BEAR_TREND`; otherwise `RANGE_BOUND`.
- Trades are attributed to the regime at entry; expectancy is mean net return on deployed notional (R multiple).
- A cell is **published** only when `n >= min_sample`. Untested or thin cells are reported, never filled with fabricated data.

## 2. Detected observations (full fixture)

| Regime | Rows | Share |
|---|---|---|
| BULL_TREND | 798 | 36.9% |
| HIGH_VOLATILITY | 537 | 24.9% |
| RANGE_BOUND | 479 | 22.2% |
| BEAR_TREND | 334 | 15.5% |

## 3. Baseline strategy: Donchian 10 long/short (`BREAKOUT_20`, n=10, stop 4%, allow_short)

Full-period simulated trades: 80. Cell results at `min_sample=5`:

| Regime | n | Expectancy (R) | Published |
|---|---|---|---|
| RANGE_BOUND | 38 | +0.0999 | yes |
| HIGH_VOLATILITY | 28 | +0.0225 | yes |
| BULL_TREND | 7 | +0.0563 | yes (n≥5 only) |
| BEAR_TREND | 6 | +0.0029 | yes (n≥5 only) |

**With the default policy gate `min_regime_samples=10`:** only RANGE_BOUND and HIGH_VOLATILITY are published. BULL_TREND (n=7) and BEAR_TREND (n=6) are reported as **untested**, so Stage 9 returns `REQUIRES_REVIEW` and the pipeline returns `INSUFFICIENT_EVIDENCE`. This is the intended honest result: the fixture does not contain enough regime-specific trades under the policy threshold.

## 4. What is not observable with daily OHLC bars

- Gap-open events as a separate regime (daily bars show the open, but not the auction path).
- Expiry-related conditions for derivatives (no derivatives data in the fixture).
- High-frequency liquidity sessions and order-book conditions.
- Low-liquidity sessions (volume is synthetic and not tied to real participation).
These are listed in every Stage 9 record (`conditions_not_observable`); they are not claimed as tested.

## 5. Conclusion

- Regime *labelling and sample discipline* work and are reproducible.
- The synthetic strategy shows no negative published regime cell, but **no regime claim is a qualification**: bull/bear samples are thin, and results come from synthetic data.
- A strategy can only publish regime evidence when a genuine, verified dataset supplies enough trades in each required regime. No data was manufactured to fill gaps.
- Status: regime engine **TESTED**; regime qualification evidence **INSUFFICIENT** for the fixture and absent for any real strategy.
