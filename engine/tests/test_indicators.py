"""Unit tests — indicators."""
import math

import pytest

from alpha import EngineError
from alpha.indicators import (adx, atr, bollinger, candle_pattern, compute_snapshot,
                              ema, macd, multi_timeframe_confluence, rsi, sma,
                              supertrend, swing_levels, vwap)


def _mk(n=260, drift=0.001, seed=None):
    import random
    rng = random.Random(seed or 42)
    bars, price = [], 100.0
    ts = 1700000000000
    for i in range(n):
        ret = rng.gauss(drift, 0.012)
        o = price
        c = price * (1 + ret)
        h = max(o, c) * (1 + abs(rng.gauss(0, 0.004)))
        l = min(o, c) * (1 - abs(rng.gauss(0, 0.004)))
        bars.append({"ts": ts + i * 86400000, "o": round(o, 2), "h": round(h, 2),
                     "l": round(l, 2), "c": round(c, 2), "v": int(1e5 * (1 + rng.random()))})
        price = c
    return bars


def test_rsi_bounds_and_wilder():
    bars = _mk()
    closes = [b["c"] for b in bars]
    r = rsi(closes)
    vals = r.dropna()
    assert vals.between(0, 100).all()
    # monotonic rally → RSI > 70
    up = [100 + i * 1.0 for i in range(60)]
    assert rsi(up).iloc[-1] > 70
    # monotonic fall → RSI < 30
    dn = [160 - i * 1.0 for i in range(60)]
    assert rsi(dn).iloc[-1] < 30


def test_macd_bollinger_atr_shapes():
    bars = _mk()
    closes = [b["c"] for b in bars]
    m = macd(closes)
    assert m["macd"].notna().all()
    bb = bollinger(closes)
    last = closes[-1]
    assert bb["lower"].iloc[-1] <= bb["mid"].iloc[-1] <= bb["upper"].iloc[-1]
    a = atr([b["h"] for b in bars], [b["l"] for b in bars], closes)
    assert a.iloc[-1] > 0


def test_supertrend_direction_flips():
    up = [{"ts": i, "o": 100 + i, "h": 101 + i, "l": 99 + i, "c": 100 + i, "v": 1000} for i in range(80)]
    dn = [{"ts": i, "o": 180 - i, "h": 181 - i, "l": 179 - i, "c": 180 - i, "v": 1000} for i in range(80)]
    su = supertrend([b["h"] for b in up], [b["l"] for b in up], [b["c"] for b in up])
    sd = supertrend([b["h"] for b in dn], [b["l"] for b in dn], [b["c"] for b in dn])
    assert su["direction"].iloc[-1] == 1
    assert sd["direction"].iloc[-1] == -1


def test_adx_trending_market():
    bars = _mk(200, drift=0.004, seed=7)
    a = adx([b["h"] for b in bars], [b["l"] for b in bars], [b["c"] for b in bars])
    assert a["adx"].dropna().iloc[-1] > 20


def test_vwap_and_swing_levels():
    bars = _mk(120)
    vw = vwap(bars)
    assert math.isfinite(vw.iloc[-1])
    lv = swing_levels([b["h"] for b in bars], [b["l"] for b in bars], [b["c"] for b in bars])
    assert lv["range_high"] >= lv["range_low"]
    assert lv["range_high"] >= lv["nearest_resistance"] if lv["nearest_resistance"] else True


def test_patterns():
    bull = [{"o": 11.0, "h": 12, "l": 9.8, "c": 9.9}, {"o": 9.9, "h": 11.5, "l": 9.8, "c": 11.4}]
    assert candle_pattern(bull) == "BULLISH_ENGULFING"
    doji = [{"o": 10, "h": 10.1, "l": 9.9, "c": 10.0}, {"o": 10, "h": 10.06, "l": 9.94, "c": 10.005}]
    assert candle_pattern(doji) == "DOJI"


def test_snapshot_requires_data():
    with pytest.raises(EngineError):
        compute_snapshot([{"ts": 1, "o": 1, "h": 1, "l": 1, "c": 1, "v": 1}] * 10)


def test_snapshot_fields():
    snap = compute_snapshot(_mk())
    for key in ["close", "rsi14", "macd", "ema20", "ema50", "trend_ema", "adx14",
                "atr14", "bb", "supertrend", "swing_levels", "pattern", "vol_ratio_20"]:
        assert key in snap, key
    assert snap["data_points"] >= 60


def test_confluence_scores():
    up = compute_snapshot(_mk(120, drift=0.004, seed=3))
    dn = compute_snapshot(_mk(120, drift=-0.004, seed=4))
    res = multi_timeframe_confluence({"1w": dn, "1d": up})
    assert "conflicts" in res and res["conflicts"]
    same = multi_timeframe_confluence({"1w": up, "1d": up})
    assert same["alignment_score"] > 0
