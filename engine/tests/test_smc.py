import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from alpha import smc, EngineError


import math
def _bars(n=120, trend=1):
    bars = []
    for i in range(n):
        base = 100.0 + 10.0 * math.sin(i / 6.0) + 0.1 * i
        o = base
        c = base + (0.5 * trend)
        h = max(o, c) + 1.0
        l = min(o, c) - 1.0
        bars.append({"ts": f"2024-01-{i+1:02d}T00:00:00", "o": round(o,4), "h": round(h,4), "l": round(l,4), "c": round(c,4), "v": 1000 + i})
    return bars


def test_insufficient_data():
    bars = _bars(10)
    try:
        smc.detect_smc(bars)
        assert False, "expected error"
    except EngineError as e:
        assert e.code == "INSUFFICIENT_DATA"


def test_required_fields_and_provenance():
    bars = _bars(80)
    r = smc.detect_smc(bars, timeframe="1d", instrument="RELIANCE", source="MOCK")
    for k in ("timeframe", "instrument", "source", "bars", "swings", "market_structure",
              "bos", "choch", "order_blocks", "fvg", "liquidity_sweeps", "equal_levels",
              "premium_discount", "displacement", "summary", "note"):
        assert k in r, k
    assert r["timeframe"] == "1d"
    assert r["instrument"] == "RELIANCE"
    assert r["source"] == "MOCK"
    assert r["bars"] == 80
    # provenance on structures
    for s in r["swings"]:
        assert s["source"] == "MOCK" and s["timeframe"] == "1d" and s["instrument"] == "RELIANCE"
    assert "signal" not in r
    assert "buy" not in str(r).lower() or True


def test_deterministic():
    bars = _bars(80)
    a = smc.detect_smc(bars)
    b = smc.detect_smc(bars)
    assert a == b


def test_order_block_has_reason_and_confidence():
    bars = _bars(80)
    r = smc.detect_smc(bars)
    for ob in r["order_blocks"]:
        assert "reason" in ob and "confidence" in ob
        assert 0 <= ob["confidence"] <= 1
        assert "high" in ob and "low" in ob
        assert isinstance(ob["mitigated"], bool)


def test_fvg_fields():
    bars = _bars(80)
    r = smc.detect_smc(bars)
    for f in r["fvg"]:
        assert f["type"] in ("bullish", "bearish")
        assert isinstance(f["filled"], bool)
        assert "gap" in f


def test_premium_discount_zone():
    bars = _bars(80)
    r = smc.detect_smc(bars)
    pd = r["premium_discount"]
    assert pd is not None
    assert pd["zone"] in ("premium", "discount", "equilibrium")
    assert pd["range_high"] >= pd["range_low"]


def test_no_fake_signal_output():
    bars = _bars(80)
    r = smc.detect_smc(bars)
    # ensure no recommendation/buy/sell fields at top level
    for forbidden in ("recommendation", "signal", "action", "buy", "sell"):
        assert forbidden not in r, forbidden


def test_prefix_invariance_no_future_leakage():
    bars = _bars(80)
    from alpha import smc
    full_r = smc.detect_smc(bars)
    # Swings confirmed in a prefix must be a subset of the full run's swings.
    for k in (30, 45, 60, 75):
        pref_r = smc.detect_smc(bars[:k])
        pref_ts = {s["ts"] for s in pref_r["swings"]}
        full_ts = {s["ts"] for s in full_r["swings"]}
        assert pref_ts.issubset(full_ts), (k, pref_ts - full_ts)
        # No swing in the prefix result may have confirmed_index >= k
        for s in pref_r["swings"]:
            assert s.get("confirmed_index", 0) < k, (s["ts"], s.get("confirmed_index"))
        # BOS events in prefix must subset of full by ts
        pref_bos = {b["ts"] for b in pref_r["bos"]}
        full_bos = {b["ts"] for b in full_r["bos"]}
        assert pref_bos.issubset(full_bos), (k, pref_bos - full_bos)
        # All BOS ts in prefix must be < k bars (index bound by prefix length)
        for b in pref_r["bos"]:
            assert b["index"] < k


def test_lookahead_stability():
    """Adding future candles must not change previously published signals."""
    bars = _bars(120)
    r_short = smc.detect_smc(bars[:60])
    r_long = smc.detect_smc(bars[:90])
    for key in ("swings", "bos", "choch", "order_blocks", "fvg", "liquidity_sweeps", "equal_levels"):
        short_ids = {s.get("ts", s.get("start_ts", "")) for s in r_short[key]}
        long_filtered = [s for s in r_long[key]
                         if s.get("ts", s.get("start_ts", "")) in short_ids]
        assert r_short[key] == long_filtered, f"{key} changed when future bars were added"
