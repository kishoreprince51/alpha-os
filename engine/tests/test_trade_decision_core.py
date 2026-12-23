"""Senior Trader Decision Engine — core component tests.

Covers (master prompt §19): stop methods + geometry + safety rules, position
sizing adjustments, target ladders, R/R + expectancy, pre-trade checklist.
Stop-management trailing mechanics remain in test_orders.py (single source).
"""
from __future__ import annotations

import math

import pytest

from alpha import EngineError
from alpha.trade_decision import (
    compute_initial_stop, validate_stop, evaluate_stop_change, stop_management_plan,
    compute_targets, plan_partials, size_position, trade_rr, strategy_expectancy,
    run_checklist, plan_entry, analyze_setups,
)


# ───────────────────────── stop engine ─────────────────────────

class TestStopGeometry:
    def test_long_stop_must_be_below_entry(self):
        out = compute_initial_stop("ATR", "BUY", 100.0, {"atr": 2.0, "atr_mult": 2.0})
        assert out["status"] == "OK" and out["stop_price"] == 96.0
        assert out["stop_price"] < 100.0

    def test_short_stop_must_be_above_entry(self):
        out = compute_initial_stop("ATR", "SELL", 100.0, {"atr": 2.0, "atr_mult": 2.0})
        assert out["status"] == "OK" and out["stop_price"] == 104.0 > 100.0

    def test_fixed_pct_methods(self):
        assert compute_initial_stop("FIXED_PCT", "BUY", 200.0, {"stop_pct": 2.0})["stop_price"] == 196.0
        assert compute_initial_stop("FIXED_PCT", "SELL", 200.0, {"stop_pct": 2.0})["stop_price"] == 204.0
        with pytest.raises(EngineError):
            compute_initial_stop("FIXED_PCT", "BUY", 200.0, {"stop_pct": 0})
        with pytest.raises(EngineError):
            compute_initial_stop("FIXED_PCT", "BUY", 200.0, {"stop_pct": 50})

    def test_swing_stop_from_bars(self):
        bars = [{"h": 105, "l": 99}, {"h": 104, "l": 97.5}, {"h": 103, "l": 98}]
        long = compute_initial_stop("SWING", "BUY", 100.0, {"swing_lookback": 3}, None, bars)
        assert long["status"] == "OK" and long["stop_price"] == 97.5
        short = compute_initial_stop("SWING", "SELL", 100.0, {"swing_lookback": 3}, None, bars)
        assert short["stop_price"] == 105.0

    def test_swing_without_bars_fails_honestly(self):
        out = compute_initial_stop("SWING", "BUY", 100.0, {})
        assert out["status"] == "FAIL" and out["reason"] == "STOP_NOT_CALCULABLE"

    def test_chandelier_from_bars(self):
        bars = [{"h": 100 + i, "l": 95 + i} for i in range(22)]
        out = compute_initial_stop("CHANDELIER", "BUY", 130.0, {"chandelier_lookback": 22,
                                                                "chandelier_mult": 3.0, "atr": 5.0}, None, bars)
        assert out["status"] == "OK" and out["stop_price"] < 130.0

    def test_vol_adjusted_uses_realized_vol(self):
        ctx = {"volatility": {"hv20_annualized_pct": 25.0}}
        out = compute_initial_stop("VOL_ADJUSTED", "BUY", 100.0, {"vol_mult": 1.5}, ctx)
        assert out["status"] == "OK"
        daily = 0.25 / math.sqrt(252)
        assert abs(out["stop_price"] - (100.0 * (1 - 1.5 * daily))) <= 0.05  # tick-rounded

    def test_missing_atr_is_fail_closed_not_defaulted(self):
        out = compute_initial_stop("ATR", "BUY", 100.0, {"atr": None})
        assert out["status"] == "FAIL"
        out2 = compute_initial_stop("VOL_ADJUSTED", "BUY", 100.0, {"vol_mult": 1.5}, {})
        assert out2["status"] == "FAIL"

    def test_disaster_stop_marked_always_active(self):
        out = compute_initial_stop("DISASTER", "BUY", 100.0, {"disaster_pct": 6.0})
        assert out["status"] == "OK" and out["always_active"] is True

    def test_tick_size_rounding(self):
        out = compute_initial_stop("FIXED_PCT", "BUY", 100.0, {"stop_pct": 2.5, "tick_size": 0.05})
        assert abs(out["stop_price"] / 0.05 - round(out["stop_price"] / 0.05)) < 1e-9

    def test_unknown_method_raises(self):
        with pytest.raises(EngineError):
            compute_initial_stop("PSYCHIC", "BUY", 100.0, {})

    def test_non_finite_entry_rejected(self):
        for bad in (float("nan"), float("inf"), 0, -5):
            with pytest.raises(EngineError):
                compute_initial_stop("ATR", "BUY", bad, {"atr": 1.0})


class TestStopSafetyRules:
    """Safety rules R1–R8 (never widen, tick, stale, authorization, audit)."""

    def test_validate_rejects_wrong_side_stop(self):
        assert validate_stop("BUY", 100.0, 101.0)["ok"] is False
        assert validate_stop("SELL", 100.0, 99.0)["ok"] is False
        assert validate_stop("BUY", 100.0, 96.0)["ok"] is True

    def test_validate_tick_compliance(self):
        assert validate_stop("BUY", 100.0, 96.0, 0.05)["ok"] is True
        bad = validate_stop("BUY", 100.0, 96.03, 0.05)
        assert bad["ok"] is False and bad["code"] == "TICK_SIZE_VIOLATION"

    def test_stale_price_freezes_stop_recalc(self):
        out = validate_stop("BUY", 100.0, 96.0, 0.0, ref_price_age_minutes=90, max_ref_age_minutes=15)
        assert out["ok"] is False and out["code"] == "STALE_PRICE"

    def test_widening_refused_for_losing_trade(self):
        out = evaluate_stop_change("BUY", 100.0, 96.0, 94.0, "hope the trade recovers")
        assert out["allowed"] is False
        assert out["code"] == "STOP_WIDENING_REFUSED"
        assert out["new_stop"] == 96.0  # unchanged
        assert "never" in out["detail"].lower()

    def test_short_widening_refused(self):
        out = evaluate_stop_change("SELL", 100.0, 104.0, 106.0, "widen short stop")
        assert out["allowed"] is False and out["code"] == "STOP_WIDENING_REFUSED"

    def test_tightening_allowed_and_audited(self):
        out = evaluate_stop_change("BUY", 100.0, 96.0, 98.0, "break-even", actor="SYSTEM")
        assert out["allowed"] is True and out["new_stop"] == 98.0
        assert out["audit_required"] is True
        assert out["original_stop"] == 96.0  # audit chain fields present

    def test_stop_change_beyond_risk_authorization_refused(self):
        # tightening (99→94 is NOT widening) yet still beyond the 5/unit authorization
        out = evaluate_stop_change("BUY", 100.0, 90.0, 94.0, "tighten", max_loss_per_unit=5.0)
        assert out["allowed"] is False and out["code"] == "RISK_AUTHORIZATION_EXCEEDED"

    def test_stop_change_worse_than_initial_refused(self):
        out = evaluate_stop_change("BUY", 100.0, 96.0, 95.0, "drift", initial_stop=96.0)
        # 95.0 < current 96.0 → widening anyway; also worse than initial
        assert out["allowed"] is False

    def test_geometry_violation_on_modification(self):
        out = evaluate_stop_change("BUY", 100.0, 96.0, 100.0, "above entry?!")
        assert out["allowed"] is False and out["code"] == "GEOMETRY_VIOLATION"

    def test_management_plan_ladder(self):
        plan = stop_management_plan("LONG", 100.0, 96.0, 2.0)
        assert plan["break_even"]["trigger_move_pct"] == 1.0
        assert plan["profit_protection"]["planned_stop"] == 102.0  # entry + 0.5R(4)


# ───────────────────────── targets & partials ─────────────────────────

class TestTargets:
    def test_rr_ladder_long(self):
        out = compute_targets("BUY", 100.0, 98.0, {"t1_r": 1.5, "t2_r": 2.5, "t3_r": 3.5})
        assert out["status"] == "OK"
        assert [t["price"] for t in out["targets"]] == [103.0, 105.0, 107.0]
        assert out["reward_risk_ratio"] == 1.5

    def test_rr_ladder_short_direction_correct(self):
        out = compute_targets("SELL", 100.0, 102.0, {})
        assert out["status"] == "OK"
        prices = [t["price"] for t in out["targets"]]
        assert prices[0] == 97.0 and all(p < 100.0 for p in prices)  # below entry for short

    def test_short_target_above_entry_refused(self):
        out = compute_targets("SELL", 100.0, 102.0, {"t1_r": -1.5})
        # negative R flips the target above entry — the ladder must refuse it
        assert out["status"] == "FAIL"

    def test_wrong_side_stop_refused(self):
        assert compute_targets("BUY", 100.0, 102.0, {})["status"] == "FAIL"  # stop above entry for long
        assert compute_targets("SELL", 100.0, 98.0, {})["status"] == "FAIL"

    def test_atr_targets(self):
        out = compute_targets("BUY", 100.0, 98.0, {"target_method": "ATR", "target_atr_mult": 2.0,
                                                   "target_atr_mult_2": 3.0, "target_atr_mult_3": 4.0,
                                                   "atr": 1.0})
        assert out["status"] == "OK"
        assert [t["price"] for t in out["targets"]] == [102.0, 103.0, 104.0]

    def test_atr_targets_missing_atr_fail_closed(self):
        assert compute_targets("BUY", 100.0, 98.0, {"target_method": "ATR"})["status"] == "FAIL"

    def test_sr_targets_use_structure(self):
        ctx = {"structure": {"levels": [{"kind": "RESISTANCE", "price": 104.0},
                                        {"kind": "RESISTANCE", "price": 107.0}]}}
        out = compute_targets("BUY", 100.0, 98.0, {"target_method": "SR"}, ctx)
        assert out["status"] == "OK"
        assert [t["price"] for t in out["targets"]] == [104.0, 107.0]

    def test_partials_sum_to_qty_and_lot_round_down(self):
        out = plan_partials(97, {"partial_plan": [50, 30, 20], "lot_size": 1})
        assert sum(p["qty"] for p in out["partials"]) == 97
        out2 = plan_partials(10, {})
        assert sum(p["qty"] for p in out2["partials"]) == 10
        with pytest.raises(EngineError):
            plan_partials(0, {})
        bad = plan_partials(10, {"partial_plan": [50, 50, 50]})
        assert bad["status"] == "FAIL"


# ───────────────────────── position sizing ─────────────────────────

class TestPositionSizing:
    def test_basic_fixed_fractional(self):
        out = size_position(100000, 0.5, 100.0, 98.0, "BUY")
        # risk budget 500; per-unit risk 2 → 250 raw; cost buffer trims slightly
        assert out["status"] == "OK"
        assert 0 < out["qty"] <= 250
        assert out["qty"] % 1 == 0
        assert out["risk_amount"] <= 500.0 + 1e-9

    def test_long_and_short_share_geometry(self):
        long = size_position(100000, 0.5, 100.0, 98.0, "BUY")
        short = size_position(100000, 0.5, 100.0, 102.0, "SELL")
        assert long["qty"] == short["qty"]  # symmetric risk distance

    def test_zero_stop_distance_blocked(self):
        out = size_position(100000, 0.5, 100.0, 100.0, "BUY")
        assert out["qty"] == 0 and out["reason"] == "INVALID_GEOMETRY"

    def test_wider_stop_smaller_quantity(self):
        tight = size_position(100000, 0.5, 100.0, 99.0, "BUY")["qty"]
        wide = size_position(100000, 0.5, 100.0, 95.0, "BUY")["qty"]
        assert wide < tight

    def test_lot_rounding_never_up(self):
        out = size_position(100000, 0.5, 100.0, 99.5, "BUY", lot_size=25)
        assert out["qty"] % 25 == 0
        raw = 500.0 / 0.5  # 1000 shares theoretical
        assert out["qty"] <= 1000

    def test_contract_multiplier_point_value(self):
        out = size_position(100000, 1.0, 100.0, 98.0, "BUY", point_value=1.0, contract_multiplier=50)
        # per-unit risk = 2 × 50 = 100 → qty ≤ 10 (risk budget 1000)
        assert out["qty"] <= 10
        assert out["risk_amount"] <= 1000 + 1e-9

    def test_insufficient_margin_caps_quantity(self):
        rich = size_position(500000, 1.0, 100.0, 99.0, "BUY")["qty"]
        capped = size_position(500000, 1.0, 100.0, 99.0, "BUY",
                               margin_requirement_per_unit=50.0, available_margin=5000.0)["qty"]
        assert capped <= 100 < rich

    def test_cash_cap_for_equity(self):
        out = size_position(100000, 1.0, 100.0, 99.0, "BUY", available_cash=3000.0)
        assert out["qty"] <= 30

    def test_existing_exposure_enforces_single_stock_cap(self):
        fresh = size_position(100000, 1.0, 100.0, 99.0, "BUY", max_single_stock_pct=10.0)["qty"]
        capped = size_position(100000, 1.0, 100.0, 99.0, "BUY", max_single_stock_pct=10.0,
                               existing_symbol_exposure_value=9999.0)["qty"]
        assert capped < fresh

    def test_liquidity_participation_cap(self):
        out = size_position(100000, 1.0, 100.0, 99.0, "BUY", adv_value=200000.0,
                            max_participation_pct=1.0)
        assert out["qty"] <= 20  # 1% of 200k ADV = 2000 notional = 20 shares

    def test_freeze_quantity_cap(self):
        out = size_position(100000, 5.0, 100.0, 50.0, "BUY", freeze_qty=100)
        assert out["qty"] <= 100

    def test_cost_buffer_reduces_size_never_increases(self):
        # max_single_stock_pct=100 so the concentration cap does not mask the cost effect
        base = size_position(500000, 0.5, 100.0, 98.0, "BUY", max_single_stock_pct=100,
                             spread_bps=0, slippage_bps=0, fee_buffer_pct=0.0)["qty"]
        with_costs = size_position(500000, 0.5, 100.0, 98.0, "BUY", max_single_stock_pct=100,
                                   spread_bps=20, slippage_bps=15, fee_buffer_pct=0.3)["qty"]
        assert with_costs < base

    def test_sized_to_zero_is_blocked_not_negative(self):
        out = size_position(1000, 0.5, 100.0, 50.0, "BUY", lot_size=100)
        assert out["qty"] == 0 and out["status"] == "BLOCKED"

    def test_non_finite_inputs_fail_closed(self):
        for kw in ({"equity": float("nan")}, {"entry": float("inf")}, {"stop": float("nan")}):
            with pytest.raises(EngineError):
                size_position(kw.get("equity", 100000), 0.5, kw.get("entry", 100.0),
                              kw.get("stop", 98.0), "BUY")

    def test_risk_fraction_bounded(self):
        with pytest.raises(EngineError):
            size_position(100000, 0.0, 100.0, 98.0)
        with pytest.raises(EngineError):
            size_position(100000, 50.0, 100.0, 98.0)

    def test_volatility_mode_scales_down_in_high_vol(self):
        calm = size_position(100000, 0.5, 100.0, 98.0, "BUY", mode="VOLATILITY", atr_pct=2.0)["qty"]
        wild = size_position(100000, 0.5, 100.0, 98.0, "BUY", mode="VOLATILITY", atr_pct=6.0)["qty"]
        assert wild < calm  # vol targeting reduces exposure when vol doubles


# ───────────────────────── R/R + expectancy ─────────────────────────

class TestRRExpectancy:
    def test_trade_rr_metrics(self):
        out = trade_rr(100.0, 98.0, [103.0, 105.0, 107.0], 100, fee_buffer_per_unit=0.05)
        assert out["initial_risk"] == 200.0
        assert out["potential_rewards_gross"][0] == 300.0
        assert out["potential_rewards_net"][0] == round(300.0 - 10.0, 2)
        assert out["break_even_win_rate_pct"] is not None

    def test_expectancy_from_history(self):
        hist = [{"pnl": 300, "initial_risk": 100, "costs": 10},
                {"pnl": 300, "initial_risk": 100, "costs": 10},
                {"pnl": -100, "initial_risk": 100, "costs": 10}]
        out = strategy_expectancy(hist, "DEMO")
        assert out["status"] == "OK"
        assert out["win_probability"] == round(2 / 3, 4)
        assert out["avg_winner"] == 300 and out["avg_loser"] == 100
        assert out["expectancy"] == round(2 / 3 * 300 - 1 / 3 * 100 - 10, 4)
        assert out["r_multiple"]["min"] == -1.0

    def test_expectancy_unknown_without_history(self):
        out = strategy_expectancy([], "NOHIST")
        assert out["status"] == "UNKNOWN"
        assert "never invented" in out["limitation"]

    def test_zero_risk_trades_excluded(self):
        out = strategy_expectancy([{"pnl": 50, "initial_risk": 0}], "X")
        assert out["status"] == "UNKNOWN" and out["excluded_rows"] == 1

    def test_low_sample_confidence_flagged(self):
        out = strategy_expectancy([{"pnl": 100, "initial_risk": 100}] * 5, "X")
        assert out["confidence"] == "LOW" and out["limitation"]


# ───────────────────────── checklist ─────────────────────────

def _good_inputs():
    return {
        "context": {"trend_strength": {"strength": "STRONG", "disagreements": 0},
                    "structure": {"support": 95.0, "resistance": 105.0},
                    "volatility": {"state": "NORMAL", "atr_pct": 1.5}},
        "regime": {"regime_state": "BULL_TRENDING"},
        "entry_plan": {"method": "PULLBACK", "preferred_entry": 100.0, "entry_zone": [99.0, 101.0],
                       "confirmation_conditions": ["rejection at support"]},
        "stop_plan": {"status": "OK", "stop_price": 97.0, "method": "ATR"},
        "target_plan": {"targets": [{"no": 1, "price": 103.0}, {"no": 2, "price": 105.0}]},
        "sizing": {"qty": 50, "risk_amount": 150.0, "status": "OK"},
        "rr": {"reward_risk_ratios": [1.5], "initial_risk": 150.0},
        "liquidity": {"ok": True, "rejections": [], "metrics": {"spread_pct": 0.08}},
        "exposure_check": {"allowed": True, "blocks": []},
        "data": {"fresh": True, "authorized": True, "purpose_labels": {"bars": "MOCK"}},
        "margin": {"available": 50000, "required": 5000},
        "execution_plan": {"ok": True, "broker_profile": "NSE_PAPER", "order_type": "LIMIT"},
        "event_hours": 24,
    }


class TestChecklist:
    def test_all_pass_authorizes(self):
        out = run_checklist(_good_inputs())
        assert out["authorized"] is True and out["verdict"] == "AUTHORIZED"
        assert out["summary"]["fail"] == 0 and out["summary"]["critical_fail"] == 0
        assert out["summary"]["warning"] >= 1  # volume confirmation recorded as a warning

    def test_missing_stop_is_critical_fail(self):
        inp = _good_inputs()
        inp["stop_plan"] = {"status": "FAIL"}
        out = run_checklist(inp)
        assert out["authorized"] is False
        assert out["summary"]["critical_fail"] >= 1
        assert any("stop-loss" in q for q in out["critical_failures"])

    def test_sized_to_zero_blocks(self):
        inp = _good_inputs()
        inp["sizing"] = {"qty": 0, "risk_amount": 0, "status": "BLOCKED"}
        out = run_checklist(inp)
        assert out["authorized"] is False

    def test_stale_unauthorized_data_blocks(self):
        inp = _good_inputs()
        inp["data"] = {"fresh": False, "authorized": True}
        out = run_checklist(inp)
        assert out["authorized"] is False
        inp2 = _good_inputs()
        inp2["data"] = {"fresh": True, "authorized": False}
        assert run_checklist(inp2)["authorized"] is False

    def test_liquidity_failure_blocks(self):
        inp = _good_inputs()
        inp["liquidity"] = {"ok": False, "rejections": ["SPREAD"]}
        out = run_checklist(inp)
        assert out["authorized"] is False

    def test_margin_shortfall_blocks(self):
        inp = _good_inputs()
        inp["margin"] = {"available": 1000, "required": 5000}
        out = run_checklist(inp)
        assert out["authorized"] is False

    def test_warning_does_not_block(self):
        inp = _good_inputs()
        inp["regime"] = {"regime_state": "UNKNOWN", "degraded": True}
        out = run_checklist(inp)
        assert out["authorized"] is True and out["summary"]["warning"] >= 1

    def test_event_window_blocks(self):
        inp = _good_inputs()
        inp["event_hours"] = 1
        out = run_checklist(inp)
        assert out["authorized"] is False

    def test_all_20_questions_answered(self):
        out = run_checklist(_good_inputs())
        assert [i["no"] for i in out["items"]] == list(range(1, 21))
        states = {i["state"] for i in out["items"]}
        assert states <= {"PASS", "FAIL", "WARNING", "NOT_APPLICABLE"}


# ───────────────────────── entry planner (NO_TRADE paths) ─────────────────────────

def _mk_ctx(direction="BULLISH", support=95.0, resistance=105.0, atr=2.0, hi20=104.0, lo20=92.0):
    return {"last_close": 100.0,
            "direction": {"state": direction, "hi20": hi20, "lo20": lo20},
            "trend_strength": {"strength": "STRONG", "adx14": 28, "pivots": {"structure_bias": "UP"}},
            "volatility": {"atr14": atr, "state": "NORMAL"},
            "structure": {"support": support, "resistance": resistance, "vwap": None}}


class TestEntryPlanner:
    def test_pullback_produces_full_plan(self):
        cand = {"method": "PULLBACK", "direction": "LONG", "score": 0.6,
                "evidence": [], "requirements": ["hold above support"]}
        out = plan_entry(cand, _mk_ctx(), {"blocked_methods": []}, None, 0.05, "TREND",
                         bars=[{"h": 106.0, "l": 94.0}])
        assert out["verdict"] == "TRADE_AUTHORIZED_PENDING_VALIDATION"
        assert out["side"] == "BUY" and out["stop_plan"]["status"] == "OK"
        assert out["target_plan"]["status"] == "OK"
        assert out["entry_trigger"] and out["invalidation_conditions"]
        assert out["expected_holding_period"]

    def test_regime_excluded_method_refuses(self):
        cand = {"method": "BREAKOUT", "direction": "LONG", "score": 0.7, "evidence": []}
        out = plan_entry(cand, _mk_ctx(), {"blocked_methods": ["BREAKOUT"]})
        assert out["verdict"] == "NO_TRADE" and out["reason_code"] == "REGIME_INCOMPATIBLE"

    def test_low_confidence_refuses(self):
        cand = {"method": "PULLBACK", "direction": "LONG", "score": 0.2, "evidence": []}
        out = plan_entry(cand, _mk_ctx(), {})
        assert out["verdict"] == "NO_TRADE" and out["reason_code"] == "SETUP_INVALID"

    def test_missing_structure_refuses_honestly(self):
        cand = {"method": "PULLBACK", "direction": "LONG", "score": 0.6, "evidence": []}
        ctx = _mk_ctx()
        ctx["structure"]["support"] = None
        out = plan_entry(cand, ctx, {})
        assert out["verdict"] == "NO_TRADE"

    def test_no_atr_refuses_stop(self):
        cand = {"method": "PULLBACK", "direction": "LONG", "score": 0.6, "evidence": []}
        ctx = _mk_ctx()
        ctx["volatility"]["atr14"] = None
        out = plan_entry(cand, ctx, {})
        assert out["verdict"] == "NO_TRADE" and out["reason_code"] == "STOP_NOT_CALCULABLE"

    def test_short_pullback_targets_below(self):
        cand = {"method": "PULLBACK", "direction": "SHORT", "score": 0.6, "evidence": []}
        ctx = _mk_ctx(direction="BEARISH")
        ctx["trend_strength"]["pivots"]["structure_bias"] = "DOWN"
        out = plan_entry(cand, ctx, {}, bars=[{"h": 107.0, "l": 99.0}])
        assert out["verdict"] == "TRADE_AUTHORIZED_PENDING_VALIDATION"
        assert out["side"] == "SELL"
        assert all(t["price"] < out["preferred_entry"] for t in out["target_plan"]["targets"])
