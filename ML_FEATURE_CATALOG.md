# ML_FEATURE_CATALOG.md

Audit date: 2026-12-18.

## Technical features (computed point-in-time in `alpha_strategy_intelligence/features.py`)

ret_1, ret_5, volatility_20, sma_ratio_20, ema_ratio_50, rsi_14, macd_hist, adx_14, atr_pct, bb_width_20, bb_position_20, stoch_k_14, stoch_d_3, vwap_distance_pct, obv_slope_10, momentum_10, roc_10, volume_ratio_20, volume_change, gap_prev.

## Market features

market_breadth, sector_strength, index_relative_return, liquidity_adv, spread_bps.

## Options features

iv, iv_rank, delta, gamma, theta, vega, oi, oi_change, pcr, iv_skew, term_slope, expiry_days.

## Fundamental features (point-in-time only)

revenue_growth, earnings_growth, roe, debt_to_equity, valuation_pe, profitability, sector_relative_valuation.

## Existing learning-kernel features (engine/alpha/learning/dataset.py)

atr_pct, adx, rsi, macd_hist, vwap_distance_pct, volume_ratio, breadth, relative_strength, spread_bps, adv_log, volatility_pct, iv, oi_change, rr_planned, risk_fraction_pct, stop_distance_atr, entry_vs_plan_pct, holding_plan_hours, regime, setup, strategy, direction.

## Integrity rules

- No forward-fill across timestamps for context features.
- Outcome-like keys are forbidden in feature containers (leakage rejection in existing dataset builder).
- Feature allowlist is explicit.

## Status

Technical + market/options/fundamental columns: IMPLEMENTED. Real options/fundamental data sources: not available (credentials/data), columns remain NaN until point-in-time feeds exist.
