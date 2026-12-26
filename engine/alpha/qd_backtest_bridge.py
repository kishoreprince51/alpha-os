"""Bridge between QuantDinger adapted strategies and Alpha OS backtesting engine.

Converts QD strategy signals (order_target_percent calls) into the format
expected by alpha.backtest.run().
"""
from __future__ import annotations

from typing import Any, Callable

from alpha import EngineError
from alpha.qd_strategy_adapter import QDStrategyRuntime


def qd_signals_to_directions(signals: list[dict]) -> dict[int, int]:
    """Convert QD signals to a bar_index → direction mapping."""
    dirs = {}
    for s in signals:
        idx = s.get("bar_index", -1)
        tp = s.get("target_pct", 0)
        if tp > 0:
            dirs[idx] = 1
        elif tp < 0:
            dirs[idx] = -1
        else:
            dirs[idx] = 0  # exit/flat
    return dirs


def make_signal_fn(runtime: QDStrategyRuntime) -> Callable:
    """Create a backtest-compatible signal function from a QD runtime.

    Pre-evaluates the strategy on bars and returns directions.
    The signal function looks up the pre-computed direction for bar i.
    """
    # We need bars to pre-evaluate. This is done lazily.
    _cache = {"bars": None, "dirs": None}

    def signal_fn(bars, i, params):
        if _cache["bars"] is not bars:
            _cache["bars"] = bars
            signals = runtime.evaluate(bars)
            _cache["dirs"] = qd_signals_to_directions(signals)
        dirs = _cache["dirs"] or {}
        return dirs.get(i - 1, 0)  # signal on bar i-1, executed on bar i

    return signal_fn


def run_qd_backtest(runtime: QDStrategyRuntime, bars: list[dict],
                    config: dict | None = None) -> dict:
    """Run a QD adapted strategy through Alpha OS backtester.

    Uses the QD runtime's signals as entry/exit triggers.
    """
    import alpha.backtest as bt

    # Pre-evaluate to get signals
    signals = runtime.evaluate(bars)
    dirs = qd_signals_to_directions(signals)

    # Create a custom signal function
    def signal_fn(bars_list, i, params):
        return dirs.get(i - 1, 0) if i > 0 else 0

    # Temporarily register in SIGNAL_FN
    strategy_name = "QD_ADAPTED"
    original = bt.SIGNAL_FN.get(strategy_name)
    bt.SIGNAL_FN[strategy_name] = signal_fn
    bt.STRATEGIES[strategy_name] = {"stop_pct": 3.0, "target_pct": 0, "allow_short": True}

    try:
        result = bt.run(bars, strategy_name, params={}, config=config or {})
    finally:
        # Clean up
        if original is None:
            bt.SIGNAL_FN.pop(strategy_name, None)
            bt.STRATEGIES.pop(strategy_name, None)
        else:
            bt.SIGNAL_FN[strategy_name] = original

    # Add QD-specific metadata
    result["qd_signals"] = signals
    result["qd_signal_count"] = len(signals)
    result["qd_runtime_errors"] = runtime.errors
    return result
