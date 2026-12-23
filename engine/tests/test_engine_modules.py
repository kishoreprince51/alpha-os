"""Tests — scanner, quant, regime, fno, mockgen, events, forensic."""
import math
from datetime import datetime, timedelta, timezone

import pytest

from alpha import EngineError
from alpha.events import event_proximity
from alpha.fno import bs_greeks, chain_metrics, payoff, validate_liquidity
from alpha.mockgen import generate_all, generate_chain
from alpha.quant import make_labels, make_features, walk_forward, predict_latest
from alpha.regime import classify
from alpha.scanner import scan


def _mk(n=300, drift=0.001, seed=11):
    import random
    rng = random.Random(seed)
    bars, price, ts = [], 100.0, 1700000000000
    for i in range(n):
        ret = rng.gauss(drift, 0.014)
        o = price
        c = price * (1 + ret)
        h = max(o, c) * (1 + abs(rng.gauss(0, 0.005)))
        l = min(o, c) * (1 - abs(rng.gauss(0, 0.005)))
        bars.append({"ts": ts + i * 86400000, "o": o, "h": h, "l": l, "c": c,
                     "v": int(1e5 * (1 + rng.random()))})
        price = c
    return bars


def _iso(dt):
    return dt.isoformat()


def test_scanner_ranks_and_flags():
    strong = _mk(120, drift=0.005, seed=1)
    weak = _mk(120, drift=-0.005, seed=2)
    res = scan([{"symbol": "STRONG", "bars": strong}, {"symbol": "WEAK", "bars": weak}],
               strong, {"top_n": 5})
    assert res["results"][0]["symbol"] == "STRONG"
    assert len(res["results"]) == 2
    top = res["results"][0]
    assert 0 <= top["composite"] <= 100
    assert "components" in top and "metrics" in top


def test_scanner_skips_bad_data():
    res = scan([{"symbol": "BAD", "bars": _mk(30)}], [], {})
    assert res["all_count"] == 0 and res["skipped"][0]["reason"] == "INSUFFICIENT_DATA"


def test_quant_walk_forward_runs_and_reports_honestly():
    bars = _mk(520, seed=21)
    out = walk_forward(bars, horizon=5, n_folds=4, min_train=250)
    assert out["rows"] > 250
    for name, m in out["models"].items():
        assert m["status"] in ("OK", "FAILED")
        if m["status"] == "OK":
            assert 0 <= m["accuracy"] <= 1
            assert m["verdict"] in ("EDGE", "NO_EDGE")
            assert m["brier"] >= 0


def test_quant_predict_latest():
    bars = _mk(420, seed=31)
    out = predict_latest(bars, horizon=5)
    assert 0 <= out["prob_up"] <= 1
    assert "NOTE" in out["note"].upper() or "model" in out["note"]


def test_quant_insufficient_data():
    with pytest.raises(EngineError):
        walk_forward(_mk(120), horizon=5, n_folds=2, min_train=300)


def test_regime_classification():
    nifty = _mk(280, drift=0.002, seed=41)
    vix = [{"ts": b["ts"], "o": 13, "h": 14, "l": 12, "c": 13.5, "v": 0} for b in nifty]
    r = classify(nifty, vix)
    assert r["regime"] in {"BULL_TRENDING", "BEAR_TRENDING", "SIDEWAYS", "HIGH_VOLATILITY",
                           "LOW_VOLATILITY_CRUSH", "CRISIS"}
    assert "strategy_fit" in r and r["reasons"]
    crash = _mk(280, drift=-0.004, seed=42)
    r2 = classify(crash, [{"ts": b["ts"], "o": 28, "h": 30, "l": 27, "c": 29, "v": 0} for b in crash])
    assert r2["regime"] in ("BEAR_TRENDING", "HIGH_VOLATILITY", "CRISIS")


def test_bs_greeks_atm_call():
    g = bs_greeks(100, 100, 0.08, 0.065, 0.18, "CE")
    assert 0 < g["delta"] < 0.75
    assert g["price"] > 0
    p = bs_greeks(100, 100, 0.08, 0.065, 0.18, "PE")
    assert -1 < p["delta"] < 0
    # put-call parity: C - P = S - K*e^{-rT}
    parity = g["price"] - p["price"] - (100 - 100 * math.exp(-0.065 * 0.08))
    assert abs(parity) < 0.01


def test_payoff_bull_call_spread():
    legs = [
        {"option": "CE", "side": "BUY", "strike": 100, "premium": 2.0, "lot_size": 75, "lots": 1},
        {"option": "CE", "side": "SELL", "strike": 105, "premium": 1.0, "lot_size": 75, "lots": 1},
    ]
    po = payoff(legs)
    assert po["max_loss_in_range"] == -75.0  # net debit 1.0 × 75
    assert po["max_profit_in_range"] == 300.0  # (5-1)*75
    assert len(po["breakevens"]) == 1 and abs(po["breakevens"][0] - 101.0) < 0.2
    assert any("UNDEFINED-RISK" in w for w in po["warnings"]) is False


def test_payoff_short_call_warns():
    legs = [{"option": "CE", "side": "SELL", "strike": 100, "premium": 2.0, "lot_size": 75, "lots": 1}]
    po = payoff(legs)
    assert any("UNDEFINED-RISK" in w for w in po["warnings"])


def test_chain_metrics_and_liquidity():
    now = datetime.now(timezone.utc)
    ch = generate_chain("TEST", 1000.0, now)["chain"]
    m = chain_metrics(ch, 1000.0)
    assert m["pcr"] > 0 and m["atm_strike"] == 1000
    liq = validate_liquidity(ch)
    assert isinstance(liq["ok"], bool)


def test_mockgen_deterministic_and_complete():
    now = datetime(2026, 11, 11, 10, 0, tzinfo=timezone(timedelta(hours=5, minutes=30)))
    a = generate_all(days=300, now=now)
    b = generate_all(days=300, now=now)
    assert a["daily"]["RELIANCE"] == b["daily"]["RELIANCE"]
    assert len(a["daily"]["RELIANCE"]) == 300
    assert len(a["daily"]["NIFTY50"]) == 300
    assert len(a["intraday"]["RELIANCE"]) > 0
    assert len(a["news"]) > 0 and all(n["sourceType"] == "MOCK" for n in a["news"])
    assert len(a["events"]) > 0
    assert a["chains"]["NIFTY50"]["source"] == "MOCK"
    # VIX stays in sane band
    vix_last = a["daily"]["INDIAVIX"][-1]["c"]
    assert 7 < vix_last < 45


def test_event_proximity_flags_gap_risk():
    now = datetime.now(timezone.utc)
    events = [{"title": "RBI policy", "category": "RBI_POLICY", "impact": "HIGH",
               "eventDate": _iso(now + timedelta(hours=2)),
               "affectedSectors": ["BANK"], "gapRiskNote": "gap risk"}]
    r = event_proximity(events, _iso(now), "BANK")
    assert r["gap_risk_flag"] and r["nearest_high_impact_hours"] <= 2
    r2 = event_proximity(events, _iso(now), "IT")
    assert not r2["gap_risk_flag"]


def test_forensic_report_structure():
    from alpha.forensic import report
    t = {"id": "x", "entryPrice": 1280, "exitPrice": 1355, "pnl": 7450, "charges": 92,
         "exitReason": "TARGET", "slippageRs": 12}
    rec = {"recommendation": "BUY", "entry_zone": [1278, 1286], "stop_loss": 1240,
           "target_1": 1360, "agents_participated": ["TECHNICAL_ANALYST"]}
    rep = report(t, rec)
    assert rep["thesis_check"] == "THESIS_CONFIRMED"
    assert rep["cost_analysis"]["charges"] == 92
    assert rep["improvement_suggestions"]
