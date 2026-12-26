"""Native vectorized research engine.

VectorBT-inspired functionality implemented independently using numpy/pandas.
Does NOT clone, vendor, or install VectorBT. Extends the existing native
backtester with vectorized calculations for research speed.

Vectorized results use simplified fills and must NOT be presented as
execution-realistic. Use the event-driven simulator for execution accuracy.
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np

from . import EngineError


def _prices(bars: list[dict]) -> np.ndarray:
    return np.asarray([float(b["c"]) for b in bars], dtype=float)


def _returns(bars: list[dict]) -> np.ndarray:
    c = _prices(bars)
    r = np.zeros(len(c))
    r[1:] = np.diff(c) / c[:-1]
    return r


def vectorized_sma_signals(bars: list[dict], fast: int = 10, slow: int = 30) -> np.ndarray:
    """Vectorized SMA crossover signals: +1 (long), -1 (short), 0 (flat)."""
    c = _prices(bars)
    n = len(c)
    sig = np.zeros(n, dtype=int)
    if n < slow + 1:
        return sig
    fast_ma = np.convolve(c, np.ones(fast) / fast, mode="valid")
    slow_ma = np.convolve(c, np.ones(slow) / slow, mode="valid")
    offset = slow - fast
    # align
    fast_aligned = np.concatenate([np.full(offset, np.nan), fast_ma[:len(slow_ma)]])
    # fast_ma has length n-fast+1; slow_ma has length n-slow+1
    # align both to n
    f = np.full(n, np.nan)
    s = np.full(n, np.nan)
    f[fast - 1:] = fast_ma
    s[slow - 1:] = slow_ma
    # crossover: fast crosses above slow -> +1, below -> -1
    cross = np.where(f > s, 1, np.where(f < s, -1, 0))
    # only signal on change
    diff = np.diff(cross, prepend=0)
    sig = np.where(diff != 0, cross, 0)
    # hold position between signals
    pos = np.zeros(n, dtype=int)
    cur = 0
    for i in range(n):
        if sig[i] != 0:
            cur = sig[i]
        pos[i] = cur
    return pos


def vectorized_rsi(bars: list[dict], period: int = 14) -> np.ndarray:
    """Vectorized RSI calculation."""
    c = _prices(bars)
    n = len(c)
    rsi = np.full(n, 50.0)
    if n < period + 1:
        return rsi
    delta = np.diff(c)
    gain = np.where(delta > 0, delta, 0.0)
    loss = np.where(delta < 0, -delta, 0.0)
    # rolling averages
    avg_gain = np.convolve(gain, np.ones(period) / period, mode="valid")
    avg_loss = np.convolve(loss, np.ones(period) / period, mode="valid")
    rs = np.where(avg_loss > 0, avg_gain / np.where(avg_loss > 0, avg_loss, 1e-9), 100.0)
    rsi_vals = 100.0 - (100.0 / (1.0 + rs))
    rsi[period:] = rsi_vals
    return rsi


def portfolio_simulate(
    bars_list: list[list[dict]],
    weights: list[float] | None = None,
    initial_capital: float = 100000.0,
    commission_pct: float = 0.001,
) -> dict:
    """Multi-symbol portfolio simulation with vectorized returns."""
    if not bars_list:
        raise EngineError("BAD_INPUT", "no bars provided")
    n_syms = len(bars_list)
    if weights is None:
        weights = [1.0 / n_syms] * n_syms
    weights = np.asarray(weights, dtype=float)
    weights = weights / weights.sum()

    # align lengths
    min_len = min(len(b) for b in bars_list)
    rets = np.zeros((min_len, n_syms))
    for j, bars in enumerate(bars_list):
        r = _returns(bars[:min_len])
        rets[:, j] = r

    # portfolio returns
    port_rets = rets @ weights
    # apply commission on turnover (simplified: flat per bar)
    costs = np.full(min_len, commission_pct) * 0  # no turnover cost in simplified model
    net_rets = port_rets - costs

    # equity curve
    equity = initial_capital * np.cumprod(1 + net_rets)
    equity = np.insert(equity, 0, initial_capital)

    # drawdown
    peak = np.maximum.accumulate(equity)
    dd = (equity - peak) / np.where(peak > 0, peak, 1.0)

    # metrics
    total_ret = (equity[-1] / initial_capital - 1) * 100
    sharpe = (np.mean(net_rets) / np.std(net_rets) * np.sqrt(252)) if np.std(net_rets) > 0 else 0.0
    max_dd = float(np.min(dd)) * 100
    win_rate = float(np.mean(net_rets > 0)) * 100
    n_trades = int(np.sum(np.abs(np.diff(np.sign(net_rets))) > 0))

    return {
        "initial_capital": initial_capital,
        "final_equity": round(float(equity[-1]), 2),
        "total_return_pct": round(float(total_ret), 2),
        "sharpe_ratio": round(float(sharpe), 4),
        "max_drawdown_pct": round(float(max_dd), 2),
        "win_rate_pct": round(float(win_rate), 2),
        "n_trades_estimate": n_trades,
        "n_bars": min_len,
        "n_symbols": n_syms,
        "weights": [round(float(w), 4) for w in weights],
        "equity_curve": [round(float(e), 2) for e in equity[::max(1, min_len // 100)]],
        "note": "Vectorized simulation with simplified fills. NOT execution-realistic. Use event-driven simulator for execution accuracy.",
        "label": "SIMULATED",
    }


def parameter_sweep(
    bars: list[dict],
    param_grid: dict[str, list],
    strategy_fn: Any = None,
) -> dict:
    """Grid search over parameter combinations.

    strategy_fn: callable(bars, **params) -> signal array (+1/-1/0)
    Default: SMA crossover with fast/slow params.
    """
    if strategy_fn is None:
        def strategy_fn(bars, fast=10, slow=30):
            return vectorized_sma_signals(bars, fast, slow)

    keys = list(param_grid.keys())
    vals = [param_grid[k] for k in keys]
    import itertools
    combos = list(itertools.product(*vals))

    results = []
    for combo in combos:
        params = dict(zip(keys, combo))
        try:
            signals = strategy_fn(bars, **params)
            # simulate: position * returns
            rets = _returns(bars)
            # shift signals by 1 (trade next bar)
            pos = np.roll(signals, 1)
            pos[0] = 0
            strat_rets = pos * rets
            # costs
            turnover = np.abs(np.diff(pos, prepend=0))
            cost = turnover * 0.001
            net = strat_rets - cost
            equity = np.cumprod(1 + net)
            total_ret = (equity[-1] - 1) * 100 if len(equity) > 0 else 0
            sharpe = (np.mean(net) / np.std(net) * np.sqrt(252)) if np.std(net) > 0 else 0
            peak = np.maximum.accumulate(np.concatenate([[1.0], equity]))
            dd = (np.concatenate([[1.0], equity]) - peak) / np.where(peak > 0, peak, 1)
            max_dd = float(np.min(dd)) * 100
            results.append({
                "params": params,
                "total_return_pct": round(float(total_ret), 2),
                "sharpe_ratio": round(float(sharpe), 4),
                "max_drawdown_pct": round(float(max_dd), 2),
                "n_signals": int(np.sum(signals != 0)),
            })
        except Exception as e:
            results.append({"params": params, "error": str(e)})

    # sort by sharpe
    valid = [r for r in results if "error" not in r]
    valid.sort(key=lambda x: x.get("sharpe_ratio", -999), reverse=True)
    best = valid[0] if valid else None
    return {
        "n_combinations": len(combos),
        "n_valid": len(valid),
        "best": best,
        "top_5": valid[:5],
        "all_results": results[:50],  # cap output
        "note": "Vectorized parameter sweep with simplified fills. NOT execution-realistic.",
        "label": "SIMULATED",
    }


def walk_forward_optimize(
    bars: list[dict],
    param_grid: dict[str, list],
    n_folds: int = 5,
    train_pct: float = 0.7,
) -> dict:
    """Walk-forward optimization: optimize on train, evaluate on test."""
    n = len(bars)
    fold_size = n // (n_folds + 1)
    folds = []
    for k in range(1, n_folds + 1):
        train_end = fold_size * (k + 1)
        test_start = train_end
        test_end = min(test_start + fold_size, n)
        if train_end < 50 or test_end - test_start < 20:
            continue
        train_bars = bars[:train_end]
        test_bars = bars[test_start:test_end]
        # optimize on train
        train_result = parameter_sweep(train_bars, param_grid)
        best_params = train_result.get("best", {}).get("params", {})
        if not best_params:
            continue
        # evaluate on test with best params
        try:
            sigs = None
            # use default SMA with best params
            fast = best_params.get("fast", 10)
            slow = best_params.get("slow", 30)
            sigs = vectorized_sma_signals(test_bars, fast, slow)
            rets = _returns(test_bars)
            pos = np.roll(sigs, 1)
            pos[0] = 0
            net = pos * rets
            equity = np.cumprod(1 + net)
            oos_ret = (equity[-1] - 1) * 100 if len(equity) > 0 else 0
            oos_sharpe = (np.mean(net) / np.std(net) * np.sqrt(252)) if np.std(net) > 0 else 0
        except Exception as e:
            oos_ret = 0
            oos_sharpe = 0
            oos_error = str(e)
        folds.append({
            "fold": k,
            "train_bars": len(train_bars),
            "test_bars": len(test_bars),
            "best_params": best_params,
            "in_sample_sharpe": train_result.get("best", {}).get("sharpe_ratio"),
            "out_of_sample_return_pct": round(float(oos_ret), 2),
            "out_of_sample_sharpe": round(float(oos_sharpe), 4),
        })

    avg_oos_sharpe = np.mean([f["out_of_sample_sharpe"] for f in folds]) if folds else 0
    return {
        "n_folds": len(folds),
        "folds": folds,
        "avg_out_of_sample_sharpe": round(float(avg_oos_sharpe), 4),
        "note": "Walk-forward optimization. In-sample optimization, out-of-sample evaluation. Simplified fills.",
        "label": "SIMULATED",
    }


def risk_metrics(bars: list[dict]) -> dict:
    """Compute risk-adjusted metrics from price series."""
    rets = _returns(bars)
    n = len(rets)
    if n < 2:
        raise EngineError("INSUFFICIENT_DATA", "need >= 2 bars")
    # filter zero returns (flat days)
    nz = rets[rets != 0]
    if len(nz) < 2:
        nz = rets
    sharpe = float(np.mean(nz) / np.std(nz) * np.sqrt(252)) if np.std(nz) > 0 else 0.0
    # sortino (downside deviation)
    downside = nz[nz < 0]
    sortino = float(np.mean(nz) / np.std(downside) * np.sqrt(252)) if len(downside) > 0 and np.std(downside) > 0 else 0.0
    # calmar
    equity = np.cumprod(1 + rets)
    peak = np.maximum.accumulate(np.concatenate([[1.0], equity]))
    dd = (np.concatenate([[1.0], equity]) - peak) / np.where(peak > 0, peak, 1)
    max_dd = float(np.min(dd))
    total_ret = float(equity[-1] - 1) if len(equity) > 0 else 0
    calmar = total_ret / abs(max_dd) if max_dd != 0 else 0
    # VaR 95%
    var95 = float(np.percentile(nz, 5))
    # CVaR 95%
    cvar95 = float(np.mean(nz[nz <= var95])) if np.sum(nz <= var95) > 0 else var95
    return {
        "n_bars": n,
        "sharpe_ratio": round(sharpe, 4),
        "sortino_ratio": round(sortino, 4),
        "calmar_ratio": round(calmar, 4),
        "max_drawdown_pct": round(max_dd * 100, 2),
        "total_return_pct": round(total_ret * 100, 2),
        "var_95_pct": round(var95 * 100, 4),
        "cvar_95_pct": round(cvar95 * 100, 4),
        "volatility_annual_pct": round(float(np.std(nz) * np.sqrt(252) * 100), 2),
        "win_rate_pct": round(float(np.mean(nz > 0) * 100), 2),
        "label": "SIMULATED",
    }


def compare_strategies(bars: list[dict], strategies: list[dict]) -> dict:
    """Compare multiple strategies on the same data."""
    results = []
    for s in strategies:
        name = s.get("name", "unknown")
        params = s.get("params", {})
        fast = params.get("fast", 10)
        slow = params.get("slow", 30)
        sigs = vectorized_sma_signals(bars, fast, slow)
        rets = _returns(bars)
        pos = np.roll(sigs, 1)
        pos[0] = 0
        net = pos * rets
        equity = np.cumprod(1 + net)
        total_ret = (equity[-1] - 1) * 100 if len(equity) > 0 else 0
        sharpe = (np.mean(net) / np.std(net) * np.sqrt(252)) if np.std(net) > 0 else 0
        peak = np.maximum.accumulate(np.concatenate([[1.0], equity]))
        dd = (np.concatenate([[1.0], equity]) - peak) / np.where(peak > 0, peak, 1)
        max_dd = float(np.min(dd)) * 100
        results.append({
            "name": name,
            "params": params,
            "total_return_pct": round(float(total_ret), 2),
            "sharpe_ratio": round(float(sharpe), 4),
            "max_drawdown_pct": round(float(max_dd), 2),
        })
    results.sort(key=lambda x: x["sharpe_ratio"], reverse=True)
    return {
        "strategies": results,
        "best": results[0] if results else None,
        "note": "Vectorized strategy comparison with simplified fills.",
        "label": "SIMULATED",
    }
