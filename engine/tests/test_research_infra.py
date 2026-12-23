"""Tests for corporate-action adjustment and market breadth modules."""
import pytest

from alpha import corporate_actions as ca
from alpha import breadth as br


def _bars(prices, volumes=None, start_day=1):
    out = []
    for i, c in enumerate(prices):
        v = (volumes[i] if volumes else 1000.0)
        out.append({"ts": f"2026-01-{start_day + i:02d}", "o": c, "h": c + 1, "l": c - 1, "c": c, "v": v})
    return out


def test_split_adjusts_only_prior_bars_and_preserves_input():
    bars = _bars([100.0, 102.0, 50.0, 51.0])
    original = [dict(b) for b in bars]
    res = ca.adjust_ohlcv_for_actions(bars, [{"ex_date": "2026-01-03", "type": "SPLIT", "ratio": "1:2"}])
    assert bars == original, "input bars must not be mutated"
    out = res["bars"]
    # days before ex-date are halved; ex-date and after are unchanged
    assert out[0]["c"] == 50.0 and out[1]["c"] == 51.0
    assert out[2]["c"] == 50.0 and out[3]["c"] == 51.0
    assert out[0]["o"] == 50.0 and out[0]["h"] == 50.5 and out[0]["l"] == 49.5
    assert out[0]["v"] == 2000.0 and out[2]["v"] == 1000.0
    assert len(res["applied_actions"]) == 1
    assert res["adjustment_version"]


def test_bonus_and_numeric_ratio():
    bars = _bars([200.0, 100.0])
    res = ca.adjust_ohlcv_for_actions(bars, [{"ex_date": "2026-01-02", "type": "BONUS", "ratio": "1:1"}])
    assert res["bars"][0]["v"] == 2000.0  # 1 bonus for every 1 held -> 2x shares
    assert res["bars"][0]["c"] == 100.0
    assert res["bars"][1]["c"] == 100.0
    rev = ca.adjust_ohlcv_for_actions(bars, [{"ex_date": "2026-01-02", "type": "SPLIT", "ratio": 0.5}])
    assert rev["bars"][0]["c"] == 400.0, "reverse split doubles prior price"


def test_cash_dividend_uses_prior_close():
    bars = _bars([100.0, 98.0])
    res = ca.adjust_ohlcv_for_actions(bars, [{"ex_date": "2026-01-02", "type": "CASH_DIVIDEND", "amount": 5.0}])
    assert res["bars"][0]["c"] == pytest.approx(95.0)
    assert res["bars"][1]["c"] == 98.0
    assert res["applied_actions"][0]["prior_close"] == 100.0
    res2 = ca.adjust_ohlcv_for_actions(bars, [{"ex_date": "2026-01-02", "type": "CASH_DIVIDEND", "amount": 5.0}])
    assert res["adjustment_version"] == res2["adjustment_version"]


def test_cumulative_actions_and_provenance_changes():
    bars = _bars([100.0, 100.0, 100.0])
    actions = [
        {"ex_date": "2026-01-02", "type": "SPLIT", "ratio": 2},
        {"ex_date": "2026-01-03", "type": "BONUS", "ratio": 2},
    ]
    res = ca.adjust_ohlcv_for_actions(bars, actions)
    # bar 1 before both -> /4; bar 2 before bonus only -> /2; bar 3 unchanged
    assert [b["c"] for b in res["bars"]] == pytest.approx([25.0, 50.0, 100.0])
    other = ca.adjust_ohlcv_for_actions(bars, actions[:1])
    assert res["adjustment_version"] != other["adjustment_version"]


def test_invalid_actions_and_bars_raise():
    bars = _bars([100.0, 101.0])
    with pytest.raises(ValueError):
        ca.adjust_ohlcv_for_actions(bars, [{"ex_date": "2026-01-02", "type": "MERGER", "ratio": 1}])
    with pytest.raises(ValueError):
        ca.adjust_ohlcv_for_actions(bars, [{"ex_date": "2026-01-02", "type": "SPLIT", "ratio": 0}])
    with pytest.raises(ValueError):
        ca.adjust_ohlcv_for_actions(bars, [{"ex_date": "2026-01-01", "type": "CASH_DIVIDEND", "amount": 1.0}])
    with pytest.raises(ValueError):
        ca.adjust_ohlcv_for_actions([{"c": 1.0}], [])
    with pytest.raises(ValueError):
        ca.adjust_ohlcv_for_actions(bars, [{"ex_date": "not-a-date", "type": "SPLIT", "ratio": 2}])


def _syms():
    # closing prices across 4 bars: up, down, flat, insufficient
    return {
        "UP": _bars([100.0, 101.0, 102.0, 110.0]),
        "DOWN": _bars([100.0, 99.0, 98.0, 90.0]),
        "FLAT": _bars([100.0, 100.0, 100.0, 100.0]),
        "SHORT": _bars([50.0]),
    }


def test_breadth_basic_counts_and_sma():
    res = br.compute_breadth(_syms(), lookback=3, sma_short=3, sma_long=5)
    assert res["available"] is True
    assert res["symbols_counted"] == 3
    assert (res["advancers"], res["decliners"], res["unchanged"]) == (1, 1, 1)
    assert res["advance_decline_ratio"] == 1.0
    assert res["breadth_pct_positive"] == pytest.approx(33.33)
    # UP close 110 > sma 101; DOWN close 90 < sma 97; FLAT 100 == sma => 1 above / 3
    assert res["pct_above_sma_short"] == pytest.approx(33.33)
    assert res["pct_above_sma_long"] is None
    assert res["skipped"] == [{"symbol": "SHORT", "reason": "insufficient_bars"}]


def test_breadth_reports_skipped_lookback_and_no_fabrication():
    res = br.compute_breadth({"A": _bars([1, 2, 3]), "B": _bars([1, 2])}, lookback=5)
    assert res["available"] is False
    assert res["symbols_counted"] == 0
    assert {s["symbol"] for s in res["skipped"]} == {"A", "B"}
    empty = br.compute_breadth({})
    assert empty["available"] is False
    assert "advancers" not in empty


def test_advance_decline_line_skips_unavailable():
    series = [
        {"ts": "2026-01-01", "available": True, "advancers": 3, "decliners": 1},
        {"ts": "2026-01-02", "available": False},
        {"ts": "2026-01-03", "breadth": {"available": True, "advancers": 2, "decliners": 5}},
        {"ts": "2026-01-04", "available": True, "advancers": 4, "decliners": 2},
    ]
    line = br.advance_decline_line(series)
    assert [r["ad_line"] for r in line] == [2, -1, 1]
    assert [r["net_advances"] for r in line] == [2, -3, 2]
    assert br.advance_decline_line([]) == []
