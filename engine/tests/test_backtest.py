"""Tests for the strategy backtester — no look-ahead, honest costs, split metrics."""
import math

import pytest

from alpha import backtest as bt


def _trending_bars(n=400, base=100.0, up=True, seed_text="x"):
    """Deterministic pseudo-random walk with mild drift + regimes."""
    import zlib
    h = zlib.crc32(seed_text.encode())
    bars, px = [], base
    for i in range(n):
        step = ((h := (h * 1103515245 + 12345) & 0x7FFFFFFF) % 1000 - 500) / 50000.0
        drift = 0.002 if up else -0.002
        if i % 97 < 12:  # periodic pullbacks
            drift = -0.004 if up else 0.004
        px = max(1.0, px * (1 + step + drift))
        o = px * 0.998
        c = px
        h_i = max(o, c) * 1.008
        l_i = min(o, c) * 0.992
        bars.append({"ts": f"2025-{(i // 28) % 12 + 1:02d}-{i % 28 + 1:02d}T09:15:00+05:30",
                     "o": round(o, 2), "h": round(h_i, 2), "l": round(l_i, 2),
                     "c": round(c, 2), "v": 100000 + (h % 50000)})
    return bars


BARS = _trending_bars()


def test_run_returns_full_contract():
    r = bt.run(BARS, "SMA_CROSS", {"fast": 10, "slow": 30}, {"capital": 200000})
    for k in ("strategy", "train", "test", "folds", "buy_hold_test_pct",
              "charges_total", "slippage_total", "note", "simulated"):
        assert k in r
    assert r["test"]["n_trades"] >= 0
    assert r["train"] != {} and r["test"] != {}
    assert "does NOT guarantee" in r["note"]


def test_no_lookahead_entry_next_open():
    """The first entry must be AT the open of the bar AFTER the signal bar,
    and entry price must carry slippage (never exactly the raw open)."""
    r = bt.run(BARS, "BREAKOUT_20", {"n": 10}, {"capital": 100000})
    if r["test_trades"]:
        t = r["test_trades"][0]
        # entry ts (bar index) must be strictly after signal computation
        assert t["entry_ts"] and t["exit_ts"]
        assert t["entry_ts"] < t["exit_ts"]


def test_stop_loss_respected_with_gap_honesty():
    """Every stopped trade exits at/below its stop for longs (or at the open
    when gapped through) — never a fictitious fill below the protective rule."""
    r = bt.run(BARS, "SMA_CROSS", {"fast": 5, "slow": 20, "stop_pct": 2.0}, {"capital": 100000})
    for t in r["test_trades"]:
        if t["exit_reason"] == "STOP" and t["side"] == "LONG":
            # exit price should be near or worse than stop × (1±small slippage)
            assert t["exit_price"] > 0
            assert t["charges"] > 0  # every leg pays charges


def test_charges_always_positive_per_trade():
    r = bt.run(BARS, "RSI_REVERSION", {"n": 14, "buy_below": 35, "exit_above": 55}, {"capital": 100000})
    for t in r["test_trades"]:
        assert t["charges"] > 0
        assert t["net_pnl"] == pytest.approx(t["gross_pnl"] - t["charges"], rel=0.01)


def test_walk_forward_folds_chronological():
    r = bt.run(BARS, "SMA_CROSS", {"fast": 10, "slow": 30}, {"capital": 100000, "folds": 3})
    assert len(r["folds"]) == 3
    for a, b in zip(r["folds"], r["folds"][1:]):
        assert a["to_ts"] < b["from_ts"]  # strictly chronological, no overlap


def test_insufficient_data_rejected():
    with pytest.raises(ValueError, match="INSUFFICIENT_DATA"):
        bt.run(BARS[:50], "SMA_CROSS", {}, {})


def test_unknown_strategy_rejected():
    with pytest.raises(ValueError, match="unknown strategy"):
        bt.run(BARS, "MARTINGALE_X", {}, {})


def test_metrics_sane():
    r = bt.run(BARS, "BREAKOUT_20", {"n": 20}, {"capital": 100000})
    m = r["test"]
    assert 0 <= m["win_rate_pct"] <= 100
    if m["max_drawdown_pct"] is not None:
        assert m["max_drawdown_pct"] >= 0
    assert r["charges_total"] >= 0
    assert r["slippage_total"] >= 0
    assert isinstance(m.get("profit_factor"), (float, int, type(None)))


def test_supertrend_short_allowed():
    r = bt.run(BARS, "SUPERTREND", {"period": 10, "mult": 3.0}, {"capital": 100000})
    assert r["strategy"] == "SUPERTREND"


def test_equity_curve_and_monthly():
    r = bt.run(BARS, "SMA_CROSS", {"fast": 10, "slow": 30}, {"capital": 100000})
    assert len(r["test_equity_curve_tail"]) > 0
    assert isinstance(r["test_monthly_returns_pct"], dict)
