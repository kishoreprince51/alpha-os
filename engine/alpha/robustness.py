"""STRATEGY ROBUSTNESS LAB (addendum §E) — deterministic, dependency-free.

- Monte-Carlo trade reshuffling: reorder the realised trade-return sequence to
  build a distribution of equity-curve drawdowns → what does luck (ordering)
  do to the same strategy?
- Bootstrap: resample trade returns with replacement → confidence intervals on
  the mean/median trade, honest uncertainty instead of single numbers.
- Parameter sensitivity: sweep one parameter at a time over a grid, holding
  others fixed → dispersion + stability flag (an overfit-tell).
- Look-ahead regression test lives in tests (backtest causality invariant).

Everything is seeded → reproducible. numpy only.
"""
from __future__ import annotations

from typing import Callable

import numpy as np


def _validate_trades(trade_returns: list[float]) -> np.ndarray:
    arr = np.asarray([float(x) for x in trade_returns], dtype=float)
    if arr.size == 0:
        raise ValueError("trade_returns is empty")
    if not np.all(np.isfinite(arr)):
        raise ValueError("trade_returns contains non-finite values")
    return arr


def max_drawdown(equity: np.ndarray) -> float:
    peak = np.maximum.accumulate(equity)
    dd = (equity - peak) / peak
    return float(dd.min()) if len(dd) else 0.0


def monte_carlo_reshuffle(trade_returns: list[float], sims: int = 1000, seed: int = 7,
                          capital: float = 100_000.0, ruin_level: float = 0.5) -> dict:
    """Reshuffle trade ORDER (same multiset of returns) → distribution of max
    drawdown. Ordering luck is real: two years of the same trades can end with
    very different drawdown pain. Ruin = drawdown worse than -ruin_level."""
    arr = _validate_trades(trade_returns)
    if sims < 1:
        raise ValueError("sims must be >= 1")
    rng = np.random.default_rng(seed)
    dds = np.empty(sims)
    for i in range(sims):
        shuffled = rng.permutation(arr)
        equity = capital * np.cumprod(1.0 + shuffled)
        dds[i] = max_drawdown(equity)
    dds_sorted = np.sort(dds)  # most negative first
    ruin = float((dds <= -abs(ruin_level)).mean())
    return {
        "sims": int(sims),
        "seed": int(seed),
        "p5_max_dd_pct": round(float(np.percentile(dds, 5)) * 100.0, 3),
        "p50_max_dd_pct": round(float(np.percentile(dds, 50)) * 100.0, 3),
        "p95_max_dd_pct": round(float(np.percentile(dds, 95)) * 100.0, 3),
        "worst_max_dd_pct": round(float(dds_sorted[0]) * 100.0, 3),
        "ruin_probability": round(ruin, 4),
        "ruin_level": ruin_level,
        "n_trades": int(arr.size),
        "labels": {"SIMULATED": True},
    }


def bootstrap(trade_returns: list[float], sims: int = 2000, seed: int = 7) -> dict:
    """Bootstrap CI on mean/median trade return (resample with replacement)."""
    arr = _validate_trades(trade_returns)
    if sims < 1:
        raise ValueError("sims must be >= 1")
    rng = np.random.default_rng(seed)
    means = np.empty(sims)
    medians = np.empty(sims)
    for i in range(sims):
        sample = arr[rng.integers(0, arr.size, arr.size)]
        means[i] = sample.mean()
        medians[i] = float(np.median(sample))
    mean = float(arr.mean())
    return {
        "sims": int(sims),
        "seed": int(seed),
        "n_trades": int(arr.size),
        "mean_trade_pct": round(mean * 100.0, 4),
        "mean_ci_p5_pct": round(float(np.percentile(means, 5)) * 100.0, 4),
        "mean_ci_p95_pct": round(float(np.percentile(means, 95)) * 100.0, 4),
        "median_trade_pct": round(float(np.median(arr)) * 100.0, 4),
        "median_ci_p5_pct": round(float(np.percentile(medians, 5)) * 100.0, 4),
        "median_ci_p95_pct": round(float(np.percentile(medians, 95)) * 100.0, 4),
        "ci_contains_zero": bool(np.percentile(means, 5) <= 0.0 <= np.percentile(means, 95)),
        "labels": {"SIMULATED": True},
    }


def parameter_sensitivity(evaluate: Callable, grid: dict[str, list], seed: int = 7) -> dict:
    """One-at-a-time sweep over `grid` (other params held at grid midpoints).

    evaluate(params: dict) -> float (objective, higher = better).
    Returns per-parameter dispersion and a global stability verdict: a strategy
    whose objective collapses when one parameter moves one notch is fragile —
    a classic overfitting tell. Deterministic (no sampling).
    """
    if not grid:
        raise ValueError("grid is empty")
    for name, values in grid.items():
        if not values:
            raise ValueError(f"grid[{name}] is empty")
    base = {k: v[len(v) // 2] for k, v in grid.items()}

    per_param: dict[str, dict] = {}
    for name, values in grid.items():
        results = []
        for v in values:
            params = dict(base)
            params[name] = v
            results.append(float(evaluate(dict(params))))
        spread = float(max(results) - min(results))
        median = float(np.median(results))
        per_param[name] = {
            "values": [float(v) for v in values],
            "objective": [round(r, 6) for r in results],
            "min": round(min(results), 6),
            "median": round(median, 6),
            "max": round(max(results), 6),
            "spread": round(spread, 6),
            "fragile": bool(median != 0 and spread > abs(median)),  # >100% of median
        }

    # full grid ranking (small grids only — documented guardrail)
    total_combos = int(np.prod([len(v) for v in grid.values()]))
    top: list[dict] = []
    if total_combos <= 5000:
        combos: list[tuple[float, dict]] = []

        def recurse(i: int, acc: dict) -> None:
            if i == len(grid):
                combos.append((float(evaluate(dict(acc))), dict(acc)))
                return
            name = list(grid.keys())[i]
            for v in grid[name]:
                acc2 = dict(acc)
                acc2[name] = v
                recurse(i + 1, acc2)

        recurse(0, {})
        combos.sort(key=lambda t: -t[0])
        top = [{"params": p, "objective": round(o, 6)} for o, p in combos[:5]]

    return {
        "base": base,
        "per_parameter": per_param,
        "fragile_parameters": sorted([k for k, v in per_param.items() if v["fragile"]]),
        "stable": len([k for k, v in per_param.items() if v["fragile"]]) == 0,
        "grid_combinations": total_combos,
        "top_combinations": top,
        "labels": {"SIMULATED": True},
    }
