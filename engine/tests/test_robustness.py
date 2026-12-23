"""Strategy Robustness Lab tests (addendum §E).

Monte-Carlo trade reshuffling, bootstrap CIs, parameter sensitivity, and the
backtester's look-ahead causality invariant (regression-protected).
"""
import numpy as np
import pandas as pd
import pytest

from alpha import backtest as bt
from alpha import robustness as rb


def _trades(seed: int = 7, n: int = 120, mean: float = 0.003, vol: float = 0.02) -> list[float]:
    rng = np.random.default_rng(seed)
    return [float(x) for x in rng.normal(mean, vol, n)]


def test_reshuffle_is_deterministic_and_seed_sensitive():
    t = _trades()
    a = rb.monte_carlo_reshuffle(t, sims=400, seed=7)
    b = rb.monte_carlo_reshuffle(t, sims=400, seed=7)
    c = rb.monte_carlo_reshuffle(t, sims=400, seed=8)
    assert a == b
    assert a["p50_max_dd_pct"] != c["p50_max_dd_pct"]


def test_reshuffle_percentiles_are_ordered_and_bounded():
    res = rb.monte_carlo_reshuffle(_trades(), sims=500, seed=7)
    # drawdowns are negative: p5 (5th percentile) is the DEEPEST of the three
    assert res["p5_max_dd_pct"] <= res["p50_max_dd_pct"] <= res["p95_max_dd_pct"] < 0.0
    assert res["worst_max_dd_pct"] <= res["p5_max_dd_pct"]
    assert 0.0 <= res["ruin_probability"] <= 1.0
    assert res["labels"]["SIMULATED"] is True


def test_ruin_probability_rises_with_disaster_trades():
    mild = _trades(mean=0.002, vol=0.01)
    disaster = mild + [-0.6, -0.55, -0.5]  # a few account-ending trades
    r_mild = rb.monte_carlo_reshuffle(mild, sims=300, seed=7, ruin_level=0.5)
    r_bad = rb.monte_carlo_reshuffle(disaster, sims=300, seed=7, ruin_level=0.5)
    assert r_bad["ruin_probability"] > r_mild["ruin_probability"]
    assert r_bad["ruin_probability"] > 0.0


def test_bootstrap_ci_brackets_the_sample_mean():
    t = _trades(mean=0.004, vol=0.015)
    res = rb.bootstrap(t, sims=800, seed=7)
    assert res["mean_ci_p5_pct"] <= res["mean_trade_pct"] <= res["mean_ci_p95_pct"]
    assert res["sims"] == 800 and res["n_trades"] == len(t)
    assert isinstance(res["ci_contains_zero"], bool)


def test_parameter_sensitivity_detects_fragile_vs_stable_parameters():
    # stable: objective barely moves with the parameter
    stable = rb.parameter_sensitivity(lambda p: 10.0 + 0.001 * p["lookback"], {"lookback": [10, 20, 30, 40]})
    assert stable["per_parameter"]["lookback"]["fragile"] is False
    assert stable["stable"] is True
    # fragile: objective collapses off the "magic" value (classic overfit tell)
    fragile = rb.parameter_sensitivity(
        lambda p: 12.0 if p["lookback"] == 21 else -abs(p["lookback"] - 21) * 2.0,
        {"lookback": [5, 10, 15, 21, 30, 40]},
    )
    assert fragile["per_parameter"]["lookback"]["fragile"] is True
    assert fragile["fragile_parameters"] == ["lookback"]
    assert fragile["grid_combinations"] == 6
    assert fragile["top_combinations"][0]["params"]["lookback"] == 21
    with pytest.raises(ValueError):
        rb.parameter_sensitivity(lambda p: 0, {})


def _bars(seed: int = 5, n: int = 260) -> list[dict]:
    rng = np.random.default_rng(seed)
    closes = 100 * np.cumprod(1 + rng.normal(0.0003, 0.012, n))
    bars = []
    for i, c in enumerate(closes):
        o = closes[i - 1] if i else 100.0
        h = max(o, c) * (1 + abs(rng.normal(0, 0.002)))
        l = min(o, c) * (1 - abs(rng.normal(0, 0.002)))
        bars.append({"ts": (pd.Timestamp("2025-01-01") + pd.Timedelta(days=i)).strftime("%Y-%m-%d"),
                     "o": round(o, 2), "h": round(h, 2), "l": round(l, 2), "c": round(c, 2),
                     "v": float(rng.integers(400_000, 1_500_000))})
    return bars


def test_backtest_has_no_lookahead_future_bars_cannot_change_the_past():
    """Causality invariant: changing FUTURE closes must not alter the equity
    curve before the change point. This is the regression guard for the
    backtester's documented 'signal on close t → fill at open t+1' model
    (uses _simulate directly: bt.run is a walk-forward wrapper)."""
    bars = _bars()
    cfg = {"capital": 100_000.0, "spread_bps": 6.0, "seed": 7, "risk_pct_per_trade": 0.5}
    start_idx, end_idx = 60, len(bars)
    cut = len(bars) - 40
    perturbed = [
        dict(b, c=round(b["c"] * 1.35, 2)) if idx >= cut else b
        for idx, b in enumerate(bars)
    ]
    params = {"strategy": "SMA_CROSS", "fast": 10, "slow": 25, "stop_pct": 3.0}
    res_a = bt._simulate(bars, "SMA_CROSS", params, cfg, start_idx, end_idx, 100_000.0)
    res_b = bt._simulate(perturbed, "SMA_CROSS", params, cfg, start_idx, end_idx, 100_000.0)
    curve_a = res_a["equity_curve"]
    curve_b = res_b["equity_curve"]
    assert len(curve_a) == len(curve_b) and len(curve_a) > 100
    prefix = [c for c in curve_a if c["ts"] < bars[cut]["ts"]]
    assert len(prefix) > 100
    for ca in prefix:
        cb = next(c for c in curve_b if c["ts"] == ca["ts"])
        assert ca["equity"] == pytest.approx(cb["equity"], abs=0.01), \
            f"future data leaked into the past at {ca['ts']}: {ca['equity']} vs {cb['equity']}"
