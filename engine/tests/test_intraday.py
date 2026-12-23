"""Intraday multi-timeframe research tests (Alpha 3.0 §11)."""
from __future__ import annotations

import pytest

from alpha import EngineError, intraday


def _bars(n: int = 400, base: float = 100.0) -> list[dict]:
    """Synthetic 5-minute bars with a mild uptrend + volume pattern."""
    from datetime import datetime, timedelta
    t0 = datetime(2026, 11, 10, 9, 15)
    out = []
    for i in range(n):
        o = base + i * 0.05
        c = o + (0.02 if i % 3 else -0.01)
        out.append({
            "ts": (t0 + timedelta(minutes=5 * i)).isoformat(),
            "o": round(o, 2), "h": round(max(o, c) + 0.03, 2),
            "l": round(min(o, c) - 0.03, 2), "c": round(c, 2),
            "v": 1000 + (i % 20) * 50,
        })
    return out


def test_resample_reduces_bar_count_and_preserves_ohlc():
    bars = _bars(300)
    up = intraday.resample(bars, 15)
    assert len(up) == pytest.approx(len(bars) / 3, abs=2)
    # the first 15m bar aggregates the first three 5m bars
    assert up[0]["o"] == bars[0]["o"]
    assert up[0]["c"] == bars[2]["c"]
    assert up[0]["v"] == sum(b["v"] for b in bars[:3])


def test_timeframe_views_honest_availability():
    views = intraday.timeframe_views(_bars(400), 5)
    # 1m/3m cannot be derived from 5m — must be honestly unavailable
    assert views["1m"]["available"] is False
    assert "cannot derive" in views["1m"]["reason"]
    assert views["3m"]["available"] is False
    # 5m/15m/30m have snapshots; 60m needs >= 60 bars (400/12 = 33 → unavailable)
    assert views["5m"]["available"] is True
    assert views["15m"]["available"] is True
    assert views["30m"]["available"] is True
    assert views["60m"]["available"] is False
    assert "only" in views["60m"]["reason"]


def test_research_score_weights_and_range():
    views = intraday.timeframe_views(_bars(600), 5)
    score = intraday.research_score(views, index_trend="UP",
                                    budget={"max_risk_per_position": 50, "daily_deployable": 5000})
    assert 0 <= score["total"] <= 100
    assert score["weights"] == {"liquidity": 20, "trend_momentum": 20, "volume": 15,
                                "technical_setup": 15, "market_conditions": 10,
                                "quantitative": 10, "risk_feasibility": 10}
    # every component carries its inputs (evidence, never a bare number)
    for comp in score["components"].values():
        assert isinstance(comp["inputs"], dict)
    assert "not a probability of profit" in score["note"]


def test_suite_requires_enough_bars():
    with pytest.raises(EngineError):
        intraday.suite(_bars(30))
    out = intraday.suite(_bars(600), index_trend="UP")
    assert "timeframes" in out and "score" in out and "confluence" in out
    assert "15m for structure" in out["confirmation_rule"]
