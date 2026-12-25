"""Tests for the Phoenix capability upgrade modules.

Covers: rule-based scanner (nested AND/OR, multi-timeframe, evidence),
F&O analytics (max pain, OI buildup, strategy scenarios), market intelligence
(breadth/sector/regime/report) and extended backtest metrics.
"""
from __future__ import annotations

import random
from datetime import datetime, timedelta

import pytest

from alpha import EngineError, backtest, fno, market_intel, scanner_rules
from alpha.trade_decision import fno_strategy


def _iso(i: int) -> str:
    return (datetime(2023, 1, 1) + timedelta(days=i)).strftime("%Y-%m-%d")


def _mk(n: int = 300, drift: float = 0.001, seed: int = 11) -> list[dict]:
    rng = random.Random(seed)
    bars, price = [], 100.0
    for i in range(n):
        ret = rng.gauss(drift, 0.012)
        o = price
        c = price * (1 + ret)
        h = max(o, c) * (1 + abs(rng.gauss(0, 0.004)))
        l = min(o, c) * (1 - abs(rng.gauss(0, 0.004)))
        bars.append({"ts": _iso(i), "o": o, "h": h, "l": l, "c": c,
                     "v": int(1e5 * (1 + rng.random()))})
        price = c
    return bars


# ── Module A: scanner rules ───────────────────────────────────────────────────

def test_scanner_rules_nested_and_or_ranks_and_explains():
    strong = _mk(160, drift=0.004, seed=1)
    weak = _mk(160, drift=-0.004, seed=2)
    index = _mk(160, drift=0.0005, seed=3)
    ruleset = {
        "logic": "AND",
        "conditions": [
            {"type": "INDICATOR", "indicator": "RSI", "params": {"period": 14},
             "operator": ">", "value": 50},
            {"logic": "OR", "conditions": [
                {"type": "INDICATOR", "indicator": "EMA", "params": {"period": 20},
                 "operator": ">", "valueIndicator": {"indicator": "EMA", "params": {"period": 50}}},
                {"type": "RELATIVE_STRENGTH", "lookback": 20, "operator": ">", "value": 0},
            ]},
        ],
    }
    res = scanner_rules.run_rules(
        [{"symbol": "STRONG", "bars": strong, "sector": "IT", "exchange": "NSE"},
         {"symbol": "WEAK", "bars": weak, "sector": "IT", "exchange": "NSE"}],
        index, ruleset, {"top_n": 10})
    assert res["ruleset"]["condition_count"] == 3
    syms = [r["symbol"] for r in res["results"]]
    assert "STRONG" in syms
    top = next(r for r in res["results"] if r["symbol"] == "STRONG")
    assert top["composite"] >= 0
    # evidence is attached for every leaf condition and nested OR is flattened
    assert len(top["evidence"]) >= 3
    assert all("label" in e and "passed" in e for e in top["evidence"])
    assert "last_ts" in top and "data_source" in top


def test_scanner_rules_multi_timeframe_and_determinism():
    bars = _mk(260, drift=0.003, seed=5)
    index = _mk(260, drift=0.0002, seed=6)
    ruleset = {"logic": "AND", "conditions": [
        {"type": "TIMEFRAME", "timeframe": "1w", "condition": {
            "type": "INDICATOR", "indicator": "RSI", "params": {"period": 14},
            "operator": ">", "value": 40}},
    ]}
    a = scanner_rules.run_rules([{"symbol": "X", "bars": bars}], index, ruleset, {})
    b = scanner_rules.run_rules([{"symbol": "X", "bars": bars}], index, ruleset, {})
    assert a["results"] == b["results"]
    assert a["results"][0]["evidence"][0]["timeframe"] == "1w"


def test_scanner_rules_reject_bad_rulesets_and_skip_short_history():
    with pytest.raises(EngineError):
        scanner_rules.validate_ruleset({})
    with pytest.raises(EngineError):
        scanner_rules.validate_ruleset({"logic": "XOR", "conditions": [{"type": "PRICE", "operator": ">", "value": 1}]})
    with pytest.raises(EngineError):
        scanner_rules.evaluate_symbol(_mk(80), None, {"logic": "AND", "conditions": [
            {"type": "INDICATOR", "indicator": "NOT_A_REAL_INDICATOR", "operator": ">", "value": 1}]})
    res = scanner_rules.run_rules([{"symbol": "SHORT", "bars": _mk(20)}], None, {
        "logic": "AND", "conditions": [{"type": "PRICE", "field": "close", "operator": ">", "value": 0}]},
        {"min_bars": 70})
    assert res["matched_count"] == 0 and res["skipped"][0]["symbol"] == "SHORT"


def test_scanner_presets_are_valid():
    for name, preset in scanner_rules.PRESETS.items():
        meta = scanner_rules.validate_ruleset(preset["ruleset"])
        assert meta["condition_count"] >= 1, name


# ── Module B: F&O analytics ───────────────────────────────────────────────────

def test_max_pain_picks_minimum_payout_strike():
    chain = [
        {"strike": 100, "option": "CE", "oi": 1000, "ltp": 5},
        {"strike": 110, "option": "CE", "oi": 100, "ltp": 1},
        {"strike": 100, "option": "PE", "oi": 200, "ltp": 3},
        {"strike": 110, "option": "PE", "oi": 2000, "ltp": 8},
    ]
    mp = fno.max_pain(chain)
    # strike 100: put payout (110-100)*2000 = 20000; strike 110: call payout (110-100)*1000 = 10000
    assert mp["max_pain_strike"] == 110
    assert mp["source"] == "DERIVED_FROM_CHAIN_OI"
    assert len(mp["pain_table"]) == 2
    with pytest.raises(EngineError):
        fno.max_pain([])


def test_oi_buildup_classifies_all_four_states_and_unknown():
    chain = [
        {"strike": 100, "option": "CE", "oi": 120, "oi_prev": 100, "ltp": 11, "ltp_prev": 10},
        {"strike": 110, "option": "CE", "oi": 120, "oi_prev": 100, "ltp": 9, "ltp_prev": 10},
        {"strike": 100, "option": "PE", "oi": 80, "oi_prev": 100, "ltp": 11, "ltp_prev": 10},
        {"strike": 110, "option": "PE", "oi": 80, "oi_prev": 100, "ltp": 9, "ltp_prev": 10},
        {"strike": 120, "option": "CE", "oi": 50, "oi_prev": 50, "ltp": 5},
    ]
    out = fno.oi_buildup(chain)
    states = {(r["option"], r["strike"]): r["state"] for r in out["rows"]}
    assert states[("CE", 100)] == "LONG_BUILDUP"
    assert states[("CE", 110)] == "SHORT_BUILDUP"
    assert states[("PE", 100)] == "SHORT_COVERING"
    assert states[("PE", 110)] == "LONG_UNWINDING"
    assert states[("CE", 120)] == "UNKNOWN"
    assert out["summary"]["LONG_BUILDUP"] == 1
    assert out["summary"]["UNKNOWN"] == 1


def test_fno_strategy_catalogue_supports_required_structures_and_scenarios():
    for name in ("LONG_CALL", "LONG_PUT", "COVERED_CALL", "PROTECTIVE_PUT",
                 "BULL_CALL_SPREAD", "BEAR_PUT_SPREAD", "IRON_CONDOR",
                 "STRADDLE", "STRANGLE", "BUTTERFLY"):
        assert name in fno_strategy.STRATEGY_TEMPLATES

    straddle_legs = [
        {"option": "CE", "side": "BUY", "strike": 100, "premium": 5, "lot_size": 75, "lots": 1},
        {"option": "PE", "side": "BUY", "strike": 100, "premium": 4, "lot_size": 75, "lots": 1},
    ]
    out = fno_strategy.evaluate_strategy(
        "STRADDLE", straddle_legs, {"lot_size": 75, "atm_iv": 0.18},
        spot=100, t_years=30 / 365.0, ivs={"CE:100": 0.20, "PE:100": 0.20})
    assert out["status"] == "OK"
    assert out["defined_risk"] is True
    assert len(out["scenarios"]) == 7
    assert out["payoff"]["max_loss_in_range"] < 0
    # an ATM straddle is near delta-neutral; gamma and vega must be non-zero
    assert out["greeks"]["portfolio_greeks"]["gamma"] != 0
    assert out["greeks"]["portfolio_greeks"]["vega"] != 0

    butterfly_legs = [
        {"option": "CE", "side": "BUY", "strike": 90, "premium": 12, "lot_size": 75, "lots": 1},
        {"option": "CE", "side": "SELL", "strike": 100, "premium": 6, "lot_size": 75, "lots": 2},
        {"option": "CE", "side": "BUY", "strike": 110, "premium": 3, "lot_size": 75, "lots": 1},
    ]
    bf = fno_strategy.evaluate_strategy(
        "BUTTERFLY", butterfly_legs, {"lot_size": 75},
        spot=100, t_years=30 / 365.0, ivs={"CE:90": 0.2, "CE:100": 0.2, "CE:110": 0.2})
    assert bf["status"] == "OK"
    assert len(bf["scenarios"]) == 7


# ── Module C: backtest metrics ────────────────────────────────────────────────

def test_backtest_reports_extended_metrics():
    bars = _mk(260, drift=0.002, seed=9)
    res = backtest.run(bars, "SMA_CROSS", {}, {"capital": 100000})
    for section in ("train", "test"):
        m = res[section]
        for key in ("cagr_pct", "net_profit_rs", "recovery_factor", "exposure_pct",
                    "sortino", "expectancy_rs", "avg_win", "avg_loss"):
            assert key in m, f"{section} missing {key}"
        assert m["exposure_pct"] is not None and 0 <= m["exposure_pct"] <= 100
    assert res["simulated"] is True


# ── Module D: market intelligence ─────────────────────────────────────────────

def _intel_inputs():
    nifty = _mk(300, drift=0.0015, seed=21)
    vix = [{"ts": _iso(i), "o": 14, "h": 15, "l": 13, "c": 14.5, "v": 0} for i in range(300)]
    universe = {
        "AAA": _mk(300, drift=0.004, seed=22),
        "BBB": _mk(300, drift=-0.003, seed=23),
        "CCC": _mk(300, drift=0.0005, seed=24),
    }
    sectors = {"AAA": "IT", "BBB": "BANK", "CCC": "IT"}
    return {"indices": {"NIFTY50": nifty, "BANKNIFTY": _mk(300, drift=0.0005, seed=25)},
            "universe": universe, "sectors": sectors, "vix_bars": vix}


def test_market_intelligence_sections_and_regime_metadata():
    inp = _intel_inputs()
    intel = market_intel.build_intelligence(
        inp["indices"], inp["universe"], sectors=inp["sectors"], vix_bars=inp["vix_bars"])
    assert intel["label"] == "DERIVED_FROM_LOCAL_BARS"
    assert intel["indices"]["available"] and len(intel["indices"]["rows"]) == 2
    assert intel["breadth"]["available"] and intel["breadth"]["symbols_counted"] == 3
    assert intel["highs_lows"]["available"] and intel["highs_lows"]["symbols_counted"] == 3
    assert intel["volume_participation"]["available"]
    sectors = intel["sectors"]["sectors"]
    assert [s["sector"] for s in sectors][0] == "IT"  # rank 1 = IT
    assert sectors[1]["relative_strength_vs_index_pct"] is not None
    reg = intel["regime"]
    assert reg["available"]
    assert reg["regime"] in {"BULL_TRENDING", "BEAR_TRENDING", "SIDEWAYS", "HIGH_VOLATILITY",
                             "LOW_VOLATILITY_CRUSH", "CRISIS"}
    assert 0 <= reg["confidence"] <= 100
    assert reg["methodology"]["inputs"] and reg["as_of"] and reg["computed_at"]
    assert "historical_validation" in reg
    assert intel["institutional_activity"]["available"] is False


def test_market_reports_are_deterministic_and_honest():
    inp = _intel_inputs()
    intel = market_intel.build_intelligence(
        inp["indices"], inp["universe"], sectors=inp["sectors"], vix_bars=inp["vix_bars"],
        generated_at="2026-01-01T00:00:00+00:00")
    a = market_intel.generate_report("PRE_MARKET", intel)
    b = market_intel.generate_report("PRE_MARKET", intel)
    assert a == b
    assert "Pre-market briefing" in a["body"]
    assert "UNAVAILABLE" in a["body"]  # institutional activity is honest
    for kind in ("POST_MARKET", "WEEKLY_REVIEW", "SECTOR_ROTATION", "INTRADAY"):
        rep = market_intel.generate_report(kind, intel)
        assert rep["kind"] == kind and rep["body"]
    fno_rep = market_intel.generate_report("FNO_POSITIONING", intel, fno=None)
    assert "No option-chain data supplied" in fno_rep["body"]
    with pytest.raises(EngineError):
        market_intel.generate_report("UNKNOWN_KIND", intel)
