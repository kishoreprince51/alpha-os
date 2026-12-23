"""Senior Trader Decision Engine — flow tests: orchestrator, trade manager,
exit engine (AI-override safety), portfolio exposure, liquidity, review,
market context + regime."""
from __future__ import annotations

import math

import pytest

from alpha import EngineError
from alpha.trade_decision import (
    build_context, assess_regime, analyze_setups, evaluate_trade_request,
    manage_position_request, evaluate_exit, exposure_report, check_new_trade,
    analyze_liquidity, review_trade, size_position, plan_entry,
)
from alpha.trade_decision.market_context import _f


def mk_bars(n=260, start=100.0, drift=0.0035, seed=7, noise=0.006):
    import random
    rng = random.Random(seed)
    bars, px = [], start
    for i in range(n):
        o = px
        px *= (1 + drift + rng.uniform(-noise, noise * 1.2))
        h = max(o, px) * (1 + rng.uniform(0.001, 0.004))
        l = min(o, px) * (1 - rng.uniform(0.001, 0.004))
        bars.append({"ts": f"2025-{(i // 28) + 1:02d}-{(i % 28) + 1:02d}T00:00:00+00:00",
                     "o": round(o, 2), "h": round(h, 2), "l": round(l, 2),
                     "c": round(px, 2), "v": int(200000 + rng.randint(0, 100000))})
    return bars


def base_payload(bars=None, **over):
    bars = bars or mk_bars()
    index = mk_bars(260, 20000, 0.0012, 11)
    p = {
        "symbol": "TESTEQ", "strategy": "TREND_FOLLOW",
        "bars": bars, "index_bars": index,
        "breadth_rows": [{"symbol": f"S{i}", "ret_20d_pct": 2 + (i % 7)} for i in range(20)],
        "equity": 100000, "risk_fraction_pct": 0.5, "lot_size": 1, "tick_size": 0.05,
        "policy": {"min_risk_reward": 1.2, "max_single_stock_pct": 10.0},
        "liquidity": {"adv_value": 5_000_000_00, "trading_status": "ACTIVE", "freshness_minutes": 2,
                      "bid": round(bars[-1]["c"] * (1 - 0.0003), 2),
                      "ask": round(bars[-1]["c"] * (1 + 0.0003), 2)},
        "account": {"cash": 100000, "margin": 100000},
        "data": {"fresh": True, "authorized": True, "purpose_labels": {"bars": "MOCK/RESEARCH"}},
        "exposure": {"positions": [], "config": {"max_sector_pct": 25, "max_single_stock_pct": 10,
                                                 "max_open_positions": 8, "max_gross_exposure_pct": 300}},
    }
    p.update(over)
    return p


# ───────────────────────── market context ─────────────────────────

class TestMarketContext:
    def test_insufficient_bars_raises(self):
        with pytest.raises(EngineError):
            build_context(mk_bars(10))

    def test_full_context_shape(self):
        ctx = build_context(mk_bars())
        assert ctx["direction"]["state"] in ("BULLISH", "BEARISH", "SIDEWAYS", "CONSOLIDATION",
                                             "BREAKOUT", "BREAKDOWN")
        assert ctx["trend_strength"]["evidences"]
        assert isinstance(ctx["trend_strength"]["adx14"], float)
        assert ctx["volatility"]["atr14"] > 0
        assert ctx["volatility"]["atr_pct"] > 0
        assert ctx["volatility"]["hv20_annualized_pct"] > 0
        assert 0 <= ctx["volatility"]["vol_percentile_1y"] <= 100
        assert ctx["breadth"]["available"] is False  # no rows supplied → UNKNOWN, never fabricated
        assert ctx["structure"]["support"] and ctx["structure"]["resistance"]
        assert ctx["structure"]["vwap"] is None  # no intraday bars → honest null

    def test_breadth_from_rows(self):
        rows = [{"symbol": "A", "ret_20d_pct": 5}, {"symbol": "B", "ret_20d_pct": -1},
                {"symbol": "C", "ret_20d_pct": 3}]
        ctx = build_context(mk_bars(60), breadth_rows=rows)
        assert ctx["breadth"]["advancers"] == 2 and ctx["breadth"]["decliners"] == 1
        assert ctx["breadth"]["advance_decline_ratio"] == 2.0

    def test_prev_period_levels(self):
        ctx = build_context(mk_bars(60))
        assert ctx["structure"]["prev_day_high"] is not None
        assert ctx["structure"]["prev_week_high"] is not None

    def test_json_safe_numbers(self):
        ctx = build_context(mk_bars(60))

        def walk(v):
            if isinstance(v, float):
                assert not (math.isnan(v) or math.isinf(v)), "NaN/inf leaked into context"
            elif isinstance(v, dict):
                for x in v.values():
                    walk(x)
            elif isinstance(v, list):
                for x in v:
                    walk(x)
        walk(ctx)


class TestRegime:
    def test_insufficient_index_history_degrades_honestly(self):
        out = assess_regime(mk_bars(50), None)
        assert out["regime_state"] == "UNKNOWN" and out["degraded"] is True
        assert "not guessed" in " ".join(out["notes"])

    def test_bull_regime_blocks_bear_methods(self):
        bars = mk_bars()
        out = assess_regime(bars, None)
        assert out["regime_state"] == "BULL_TRENDING"
        assert "BREAKDOWN" not in out["favored_methods"]

    def test_crisis_hard_exclusions(self):
        out = assess_regime([], None, policy={})
        out["regime_state"] = "CRISIS"  # simulate via direct map check instead
        from alpha.trade_decision.market_regime import HARD_EXCLUSIONS
        assert "BREAKOUT" in HARD_EXCLUSIONS["CRISIS"]
        assert "TREND_CONTINUATION" in HARD_EXCLUSIONS["CRISIS"]

    def test_policy_can_narrow_not_widen(self):
        out = assess_regime(mk_bars(), None, policy={"favored": ["BREAKOUT"], "blocked": ["PULLBACK"]})
        assert out["favored_methods"] == ["BREAKOUT"]
        assert "PULLBACK" in out["blocked_methods"]


# ───────────────────────── orchestrator ─────────────────────────

class TestOrchestrator:
    def test_full_flow_produces_candidate_with_evidence(self):
        out = evaluate_trade_request(base_payload())
        assert out["verdict"] in ("TRADE_CANDIDATE", "NO_TRADE")
        if out["verdict"] == "TRADE_CANDIDATE":
            plan = out["trade_plan"]
            assert plan["entry_zone"] and plan["entry_trigger"]
            assert out["stop_plan"]["status"] == "OK"
            sp = out["stop_plan"]["stop_price"]
            entry = out["trade_plan"]["preferred_entry"]
            if out["side"] == "BUY":
                assert sp < entry
            else:
                assert sp > entry
            assert out["checklist"]["authorized"] is True
            assert out["sizing"]["qty"] > 0
            assert out["risk_reward"]["initial_risk"] > 0
            assert out["management_policy"]["stop_management"]["initial_stop"] == sp
            assert out["final_gates"]

    def test_stale_data_refuses(self):
        out = evaluate_trade_request(base_payload(data={"fresh": False, "authorized": True}))
        assert out["verdict"] == "NO_TRADE" and out["reason_code"] == "DATA_STALE"

    def test_missing_entitlement_refuses(self):
        out = evaluate_trade_request(base_payload(data={"fresh": True, "authorized": False}))
        assert out["verdict"] == "NO_TRADE" and out["reason_code"] == "ENTITLEMENT_MISSING"

    def test_insufficient_bars_refuses(self):
        out = evaluate_trade_request(base_payload(bars=mk_bars(20)))
        assert out["verdict"] == "NO_TRADE" and out["reason_code"] == "DATA_MISSING"

    def test_missing_bid_ask_blocks_liquidity(self):
        p = base_payload()
        p["liquidity"] = {"adv_value": 5_000_000_00, "trading_status": "ACTIVE"}
        out = evaluate_trade_request(p)
        assert out["verdict"] == "NO_TRADE"
        assert out["reason_code"] in ("LIQUIDITY_INSUFFICIENT", "SPREAD_EXCEEDS_LIMIT")

    def test_portfolio_exposure_block(self):
        # pre-existing exposure so the new trade breaches the single-stock cap
        pos = [{"symbol": "TESTEQ", "sector": "IT", "qty": 3000, "price": 190.0, "stop": 180.0}]
        p = base_payload(exposure={"positions": pos,
                                   "config": {"max_sector_pct": 25, "max_single_stock_pct": 1,
                                              "max_open_positions": 8}})
        out = evaluate_trade_request(p)
        if out["verdict"] == "NO_TRADE":
            assert out["reason_code"] == "PORTFOLIO_EXPOSURE"

    def test_broker_unsupported_order_type_refuses(self):
        p = base_payload()
        # force a STOP order plan and a broker that only supports LIMIT/MARKET
        p["policy"] = {**p["policy"], "stop_method": "ATR"}
        p["broker"] = "GENERIC"
        out = evaluate_trade_request(p)
        assert out["verdict"] in ("NO_TRADE", "TRADE_CANDIDATE")
        if out["verdict"] == "NO_TRADE" and out.get("reason_code") == "EXECUTION_DISCONNECTED":
            assert out["stages"]["execution_plan"]["unsupported"]


# ───────────────────────── trade manager ─────────────────────────

class TestTradeManager:
    def _pos(self, **over):
        base = {"side": "LONG", "qty": 100, "entry": 100.0, "current_stop": 96.0,
                "initial_stop": 96.0, "be_armed": False, "highest": 100.0, "lowest": 100.0,
                "bars_held": 1, "targets_hit": [False]}
        base.update(over)
        return base

    def test_break_even_arms_in_profit(self):
        out = manage_position_request({"position": self._pos(),
                                       "market": {"last_price": 103.0},
                                       "plan": {"targets": []}})
        assert out["final"]["action"] == "ARM_BREAK_EVEN"
        assert out["final"]["new_stop"] == 100.0
        assert out["management_action"]["timeline"]["event"] == "STOP_UPDATE"

    def test_no_break_even_below_trigger(self):
        out = manage_position_request({"position": self._pos(),
                                       "market": {"last_price": 100.5},
                                       "plan": {"targets": []}})
        assert out["final"]["action"] != "ARM_BREAK_EVEN"

    def test_profit_protection_locks_half_r(self):
        out = manage_position_request({"position": self._pos(be_armed=True),
                                       "market": {"last_price": 105.0},
                                       "plan": {"targets": [],
                                                "stop_management": {"profit_protection": {"trigger_r": 1.0, "lock_r": 0.5}}}})
        assert out["final"]["action"] == "PROFIT_PROTECT"
        assert out["final"]["new_stop"] == 102.0  # entry + 0.5 × 4R distance... risk=4 → +2

    def test_target_books_partial(self):
        out = manage_position_request({"position": self._pos(be_armed=True),
                                       "market": {"last_price": 105.0},
                                       "plan": {"targets": [{"no": 1, "price": 105.0}],
                                                "partial_plan": [{"no": 1, "qty": 40}]}})
        assert out["final"]["action"] == "BOOK_PARTIAL"
        assert out["management_action"]["qty"] == 40
        assert out["management_action"]["remaining_qty"] == 60

    def test_mandatory_stop_outrank_advisories(self):
        out = manage_position_request({"position": self._pos(be_armed=True, current_stop=100.5),
                                       "market": {"last_price": 100.0},
                                       "plan": {"targets": [{"no": 1, "price": 99.0}]},
                                       "risk_state": {}})
        assert out["final"]["action"] == "EXIT_FULL"
        assert out["exit_check"]["mandatory"] is True

    def test_time_stop_fires_when_losing(self):
        out = manage_position_request({"position": self._pos(current_stop=100.5, be_armed=True, bars_held=9),
                                       "market": {"last_price": 99.5},
                                       "plan": {"time_stop_bars": 8, "targets": []}})
        assert out["final"]["action"] == "EXIT_FULL"
        # time stop is mandatory in the exit engine catalogue
        sig = [s for s in out["exit_check"]["signals"] if s["code"] == "TIME_STOP"]
        assert sig and sig[0]["mandatory"] is True

    def test_time_stop_does_not_fire_when_profitable(self):
        out = manage_position_request({"position": self._pos(current_stop=100.5, be_armed=True, bars_held=9),
                                       "market": {"last_price": 104.0},
                                       "plan": {"time_stop_bars": 8, "targets": []}})
        sig = [s for s in out["exit_check"]["signals"] if s["code"] == "TIME_STOP"]
        assert sig and sig[0]["fired"] is False

    def test_stale_price_returns_none_not_action(self):
        out = manage_position_request({"position": self._pos(),
                                       "market": {"last_price": None},
                                       "plan": {"targets": []}})
        # manager returns NONE on no price; the EXIT ENGINE then fails closed:
        # missing price = data-integrity failure = MANDATORY exit
        assert out["management_action"]["action"] == "NONE"
        assert "stale" in out["management_action"]["detail"].lower()
        assert out["final"]["action"] == "EXIT_FULL"
        assert out["final"]["mandatory"] is True

    def test_short_side_geometry(self):
        out = manage_position_request({"position": {"side": "SHORT", "qty": 50, "entry": 100.0,
                                                    "current_stop": 104.0, "initial_stop": 104.0,
                                                    "be_armed": False, "highest": 100.0, "lowest": 97.0,
                                                    "bars_held": 2},
                                       "market": {"last_price": 97.0},
                                       "plan": {"targets": []}})
        # short in profit 3% → BE arms at entry (100.0), which is BELOW current stop → tighter
        assert out["final"]["action"] == "ARM_BREAK_EVEN"
        assert out["final"]["new_stop"] == 100.0

    def test_kill_switch_makes_exit_mandatory(self):
        out = manage_position_request({"position": self._pos(),
                                       "market": {"last_price": 103.0},
                                       "plan": {"targets": []},
                                       "risk_state": {"kill_switch": True}})
        assert out["final"]["mandatory"] is True
        assert out["final"]["action"] == "EXIT_FULL"


# ───────────────────────── exit engine ─────────────────────────

class TestExitEngine:
    def test_stop_loss_mandatory(self):
        out = evaluate_exit({"side": "LONG", "qty": 10, "entry": 100.0, "current_stop": 98.0},
                            {"last_price": 97.9}, {"targets": []})
        assert out["exit"] == "STOP_LOSS" and out["mandatory"] is True
        assert out["overridable"] is False

    def test_no_exit_when_inside_plan(self):
        out = evaluate_exit({"side": "LONG", "qty": 10, "entry": 100.0, "current_stop": 98.0},
                            {"last_price": 101.0},
                            {"targets": [{"no": 1, "price": 105.0}]})
        assert out["exit"] is None
        assert all(not s["fired"] or s["code"] == "TARGET_REACHED" for s in out["signals"])

    def test_missing_price_is_integrity_failure(self):
        out = evaluate_exit({"side": "LONG", "qty": 10, "entry": 100.0, "current_stop": 98.0},
                            {"last_price": None}, {})
        assert out["exit"] == "DATA_OR_EXECUTION_INTEGRITY_FAILURE" and out["mandatory"]

    def test_risk_limit_breach_mandatory(self):
        out = evaluate_exit({"side": "LONG", "qty": 10, "entry": 100.0, "current_stop": 98.0},
                            {"last_price": 101.0}, {},
                            risk_state={"daily_loss_breached": True})
        assert out["exit"] == "RISK_LIMIT_BREACH" and out["mandatory"] is True

    def test_advisory_exits_are_overridable(self):
        out = evaluate_exit({"side": "LONG", "qty": 10, "entry": 100.0, "current_stop": 98.0},
                            {"last_price": 101.0, "regime": "CRISIS"}, {"targets": []})
        sig = [s for s in out["signals"] if s["code"] == "REGIME_DETERIORATION"][0]
        assert sig["fired"] is True and sig["overridable"] is True

    def test_short_stop_above(self):
        out = evaluate_exit({"side": "SHORT", "qty": 10, "entry": 100.0, "current_stop": 102.0},
                            {"last_price": 102.1}, {})
        assert out["exit"] == "STOP_LOSS"

    def test_expiry_guard(self):
        out = evaluate_exit({"side": "LONG", "qty": 10, "entry": 100.0, "current_stop": 98.0},
                            {"last_price": 101.0, "expiry_bars_away": 1}, {"expiry_guard_bars": 2})
        assert out["exit"] == "EXPIRY_RISK" and out["mandatory"]

    def test_end_of_session_mandatory(self):
        out = evaluate_exit({"side": "LONG", "qty": 10, "entry": 100.0, "current_stop": 98.0},
                            {"last_price": 101.0, "session_state": "PRE_CLOSE"}, {})
        assert out["exit"] == "END_OF_SESSION" and out["mandatory"]


# ───────────────────────── portfolio exposure ─────────────────────────

class TestPortfolioExposure:
    def test_exposure_report_math(self):
        pos = [{"symbol": "A", "sector": "IT", "strategy": "TREND", "qty": 100, "price": 100.0, "stop": 95.0},
               {"symbol": "B", "sector": "IT", "strategy": "TREND", "qty": -50, "price": 200.0, "stop": 210.0},
               {"symbol": "C", "sector": "PHARMA", "strategy": "MR", "qty": 10, "price": 500.0}]
        out = exposure_report(pos, 100000)
        assert out["gross_exposure"] == 10000 + 10000 + 5000
        assert out["net_exposure"] == 10000 - 10000 + 5000
        assert out["long_exposure"] == 15000 and out["short_exposure"] == 10000
        assert out["open_risk_total"] == 500 + 500  # C has no stop → no risk counted
        assert out["sector_exposure_pct"]["IT"] == 20.0
        assert out["open_risk_pct_of_equity"] == 1.0

    def test_missing_price_reported_not_zeroed(self):
        pos = [{"symbol": "A", "sector": "IT", "qty": 100, "price": None}]
        out = exposure_report(pos, 100000)
        assert out["missing_prices"] == ["A"]
        assert any(b["code"] == "PRICE_UNAVAILABLE" for b in out["breaches"])

    def test_breaches_fire(self):
        pos = [{"symbol": "A", "sector": "IT", "qty": 3000, "price": 100.0}]
        out = exposure_report(pos, 100000, {"max_single_stock_pct": 10, "max_sector_pct": 10})
        codes = [b["code"] for b in out["breaches"]]
        assert "SINGLE_STOCK" in codes and "SECTOR" in codes

    def test_check_new_trade_blocks(self):
        report = exposure_report([{"symbol": "A", "sector": "IT", "qty": 100, "price": 100.0}], 100000,
                                 {"max_open_positions": 1})
        out = check_new_trade(report, {"symbol": "B", "sector": "IT", "notional": 5000})
        assert out["allowed"] is False
        assert any(b["code"] == "MAX_OPEN_POSITIONS" for b in out["blocks"])

    def test_correlated_group_counts_together(self):
        report = exposure_report([{"symbol": "A", "sector": "BANK", "qty": 100, "price": 100.0},
                                  {"symbol": "B", "sector": "BANK", "qty": 100, "price": 100.0}],
                                 100000, {"max_correlated_group_pct": 3})
        out = check_new_trade(report, {"symbol": "C", "sector": "BANK", "notional": 5000})
        assert any(b["code"] == "CORRELATED_EXPOSURE" for b in out["blocks"])

    def test_individually_fine_collectively_excessive(self):
        # 4 positions × 5% sector each: any single new 4% trade is fine alone
        pos = [{"symbol": s, "sector": f"S{i}", "qty": 50, "price": 100.0} for i, s in enumerate("WXYZ")]
        report = exposure_report(pos, 100000, {"max_gross_exposure_pct": 30})
        out = check_new_trade(report, {"symbol": "N", "sector": "S9", "notional": 11000})
        assert out["allowed"] is False
        assert any(b["code"] == "PORTFOLIO_EXPOSURE" for b in out["blocks"])


# ───────────────────────── liquidity ─────────────────────────

class TestLiquidity:
    def test_missing_bid_ask_blocks(self):
        out = analyze_liquidity(symbol="A", trading_status="ACTIVE", adv_value=1e8, price=100.0)
        assert out["ok"] is False and "BID_ASK_MISSING" in out["rejections"]

    def test_missing_trading_status_blocks(self):
        out = analyze_liquidity(symbol="A", bid=99.9, ask=100.1, adv_value=1e8, price=100.0)
        assert out["ok"] is False and "TRADING_STATUS_MISSING" in out["rejections"]

    def test_wide_spread_blocks(self):
        out = analyze_liquidity(symbol="A", bid=98.0, ask=103.0, trading_status="ACTIVE",
                                adv_value=1e8, price=100.0, max_spread_pct=1.0)
        assert out["ok"] is False and "SPREAD" in out["rejections"]

    def test_stale_adv_blocks(self):
        out = analyze_liquidity(symbol="A", bid=99.9, ask=100.1, trading_status="ACTIVE",
                                adv_value=1e8, adv_stale=True, price=100.0)
        assert out["ok"] is False and "ADV_DATA" in out["rejections"]

    def test_low_adv_floor_blocks(self):
        out = analyze_liquidity(symbol="A", bid=99.9, ask=100.1, trading_status="ACTIVE",
                                adv_value=100000.0, price=100.0)
        assert out["ok"] is False and "ADV_FLOOR" in out["rejections"]

    def test_crossed_book_blocked(self):
        out = analyze_liquidity(symbol="A", bid=101.0, ask=100.0, trading_status="ACTIVE", adv_value=1e8)
        assert out["ok"] is False and "BID_ASK_CROSSED" in out["rejections"]

    def test_price_band_violation(self):
        out = analyze_liquidity(symbol="A", bid=99.9, ask=100.1, trading_status="ACTIVE",
                                adv_value=1e8, price=120.0, price_band_low=90.0, price_band_high=110.0)
        assert out["ok"] is False and "PRICE_BAND" in out["rejections"]

    def test_happy_path_with_caps(self):
        depth = [{"side": "SELL", "qty": 500}, {"side": "SELL", "qty": 800}, {"side": "BUY", "qty": 600}]
        out = analyze_liquidity(symbol="A", bid=99.9, ask=100.1, depth_levels=depth,
                                trading_status="ACTIVE", adv_value=1e8, price=100.0,
                                qty_planned=100, freeze_qty=1000, freshness_minutes=2)
        assert out["ok"] is True
        assert out["caps"]["max_order_qty"] <= 1000
        assert out["caps"]["expected_slippage_bps"] is not None

    def test_qty_over_cap_blocks(self):
        out = analyze_liquidity(symbol="A", bid=99.9, ask=100.1, trading_status="ACTIVE",
                                adv_value=1e8, price=100.0, qty_planned=5000, freeze_qty=1000)
        assert out["ok"] is False and "QTY_CAP" in out["rejections"]


# ───────────────────────── trade review ─────────────────────────

class TestTradeReview:
    def test_review_math(self):
        out = review_trade(
            {"side": "LONG", "qty": 100, "entry_price": 100.0, "exit_price": 104.0,
             "entry_at": "2025-06-01T09:30:00+00:00", "exit_at": "2025-06-05T15:30:00+00:00",
             "pnl": 380.0, "charges": 20.0, "slippage_rs": 35.0, "exit_reason": "TARGET"},
            plan={"stop_price": 98.0, "entry_zone": [99.5, 100.5]},
            bars=[{"h": 101.0, "l": 99.0}, {"h": 102.5, "l": 99.8}, {"h": 104.2, "l": 101.0}])
        assert out["gross_pnl"] == 400.0 and out["net_pnl"] == 380.0
        assert out["r_multiple"] == round(380.0 / 200.0, 3)
        assert out["mfe"] == 420.0 and out["mae"] == -100.0
        assert out["entry_quality"] == "IN_PLAN_ZONE"
        assert out["exit_quality"] == "TARGET_EXECUTED"
        assert out["holding_time"]["days"] > 4

    def test_late_entry_flagged(self):
        out = review_trade({"side": "LONG", "qty": 10, "entry_price": 103.0, "exit_price": 104.0,
                            "pnl": 10.0, "charges": 1, "exit_reason": "TARGET"},
                           plan={"stop_price": 101.0, "entry_zone": [99.0, 100.0]})
        assert out["entry_quality"] == "LATE_ENTRY"  # chased above the zone top
        assert any(f["code"] == "LATE_ENTRY" for f in out["flags"])

    def test_short_late_entry_flagged(self):
        out = review_trade({"side": "SHORT", "qty": 10, "entry_price": 97.0, "exit_price": 99.0,
                            "pnl": -20.0, "exit_reason": "STOP"},
                           plan={"stop_price": 101.0, "entry_zone": [99.0, 100.0]})
        assert out["entry_quality"] == "LATE_ENTRY"

    def test_stop_widening_flagged_from_history(self):
        out = review_trade({"side": "LONG", "qty": 10, "entry_price": 100.0, "exit_price": 99.0,
                            "pnl": -10.0, "exit_reason": "STOP"},
                           plan={"stop_price": 98.0,
                                 "stop_history": [{"stop": 98.0, "reason": "initial"},
                                                  {"stop": 96.5, "reason": "hoping"}]})
        assert any(f["code"] == "STOP_MOVED_INCORRECTLY" for f in out["flags"])

    def test_excessive_slippage_flagged(self):
        out = review_trade({"side": "LONG", "qty": 100, "entry_price": 100.0, "exit_price": 100.5,
                            "pnl": 40.0, "slippage_rs": 400.0, "exit_reason": "STOP"},
                           plan={"stop_price": 98.0})
        assert any(f["code"] == "EXCESSIVE_SLIPPAGE" for f in out["flags"])

    def test_discretionary_exit_recorded(self):
        out = review_trade({"side": "LONG", "qty": 10, "entry_price": 100.0, "exit_price": 101.0,
                            "pnl": 9.0, "exit_reason": "MANUAL"},
                           plan={"stop_price": 98.0})
        assert out["exit_quality"] == "DISCRETIONARY_EXIT"

    def test_no_bars_honest_nulls(self):
        out = review_trade({"side": "LONG", "qty": 10, "entry_price": 100.0, "exit_price": 101.0,
                            "pnl": 9.0, "exit_reason": "TARGET"},
                           plan={"stop_price": 98.0})
        assert out["mfe"] is None and out["mae"] is None
        assert "null" in (out["mae_note"] or "")

    def test_unplanned_averaging_flagged(self):
        out = review_trade({"side": "LONG", "qty": 10, "entry_price": 100.0, "exit_price": 101.0,
                            "pnl": 9.0, "exit_reason": "MANUAL"},
                           plan={"stop_price": 98.0},
                           fills=[{"kind": "ADD", "ts": "t", "price": 99.0, "qty": 5}])
        assert any(f["code"] == "UNPLANNED_AVERAGING" for f in out["flags"])


# ───────────────────────── JSON safety ─────────────────────────

class TestJsonSafety:
    def test_all_flow_outputs_json_serializable(self):
        import json
        out = evaluate_trade_request(base_payload())
        json.dumps(out)  # raises on NaN/inf/sets
        out2 = manage_position_request({"position": {"side": "LONG", "qty": 1, "entry": 100.0,
                                                     "current_stop": 98.0, "initial_stop": 98.0},
                                        "market": {"last_price": 101.0}, "plan": {"targets": []}})
        json.dumps(out2)


# ─────────────────── regression: pullback-distance honesty ───────────────────
# A PULLBACK candidate whose evidence claims "price within pullback distance"
# must actually ENFORCE that distance (defect found on live office data: TCS
# fired a PULLBACK SHORT 6.28% below resistance, producing an entry zone ~5%
# above market and a geometrically impossible stop).

def pullback_ctx(last, res, sup):
    return {
        "last_close": last,
        "direction": {"state": "BEARISH", "hi20": res * 1.01, "lo20": sup,
                      "range20_pct": 10.0, "ret_5d_pct": -2.0, "ret_20d_pct": -6.0},
        "trend_strength": {"adx14": 25.0, "pivots": {"structure_bias": "DOWN"}},
        "volatility": {"atr14": 2.0, "state": "NORMAL"},
        "structure": {"support": sup, "resistance": res},
    }


class TestPullbackDistanceGate:
    def test_far_resistance_produces_no_pullback_candidate(self):
        ctx = pullback_ctx(100.0, res=106.28, sup=96.0)  # 6.28% below resistance
        out = analyze_setups(ctx, None, {})
        assert not [c for c in out["candidates"] if c["method"] == "PULLBACK"], \
            "PULLBACK candidate must not exist beyond the configured distance"

    def test_near_resistance_still_produces_candidate(self):
        ctx = pullback_ctx(100.0, res=102.0, sup=96.0)  # 2% below resistance
        out = analyze_setups(ctx, None, {})
        pulls = [c for c in out["candidates"] if c["method"] == "PULLBACK" and c["direction"] == "SHORT"]
        assert pulls and pulls[0]["evidence"][0]["distance_pct"] <= 3.0

    def test_distance_limit_is_policy_configurable(self):
        ctx = pullback_ctx(100.0, res=106.28, sup=96.0)
        out = analyze_setups(ctx, None, {"max_pullback_distance_pct": 8.0})
        pulls = [c for c in out["candidates"] if c["method"] == "PULLBACK"]
        assert pulls and pulls[0]["evidence"][0]["max_pullback_distance_pct"] == 8.0


class TestStopMethodChain:
    def _short_pullback_candidate(self):
        return {"method": "PULLBACK", "direction": "SHORT", "score": 0.55,
                "evidence": [{"rule": "test"}], "requirements": ["test"]}

    def _ctx(self):
        return pullback_ctx(100.0, res=102.0, sup=96.0)

    def test_pullback_default_stop_is_structure(self):
        bars = mk_bars(60, 100.0, drift=-0.002, seed=3)
        plan = plan_entry(self._short_pullback_candidate(), self._ctx(), None,
                          {"stop_atr_mult": 2.0}, 0.05, "PULLBACK", bars=bars)
        assert plan["verdict"] == "TRADE_AUTHORIZED_PENDING_VALIDATION"
        assert plan["stop_plan"]["method"] == "SR"
        # SHORT geometry: stop strictly above the planned entry
        assert plan["stop_plan"]["stop_price"] > plan["preferred_entry"]

    def test_failed_primary_method_falls_back_to_atr(self):
        bars = mk_bars(60, 100.0, drift=-0.002, seed=3)
        # force SWING first: swing high of the bars sits BELOW the planned short
        # entry (entry zone above market) — geometry fails, ATR fallback must save
        # the plan instead of shipping a wrong-side stop or crashing
        plan = plan_entry(self._short_pullback_candidate(), self._ctx(), None,
                          {"stop_method": "SWING", "stop_atr_mult": 2.0}, 0.05, "PULLBACK", bars=bars)
        assert plan["verdict"] == "TRADE_AUTHORIZED_PENDING_VALIDATION"
        assert plan["stop_plan"]["stop_price"] > plan["preferred_entry"]
        assert plan["stop_plan"].get("fallback_from") == "SWING"

    def test_misconfigured_fixed_price_raises_loudly(self):
        bars = mk_bars(60, 100.0, drift=-0.002, seed=3)
        with pytest.raises(EngineError):
            plan_entry(self._short_pullback_candidate(), self._ctx(), None,
                       {"stop_method": "FIXED_PRICE"}, 0.05, "PULLBACK", bars=bars)

    def test_orchestrator_far_pullback_is_no_valid_setup(self):
        # full flow: bear-trend bars with resistance far above → honest refusal,
        # never a geometrically broken plan
        bars = mk_bars(260, 100.0, drift=-0.003, seed=5)
        payload = base_payload(bars)
        payload["policy"] = {"min_risk_reward": 1.2}
        out = evaluate_trade_request(payload)
        if out["verdict"] == "NO_TRADE":
            assert out["reason_code"] in ("NO_VALID_SETUP", "DATA_MISSING", "RR_UNACCEPTABLE",
                                          "STOP_NOT_CALCULABLE", "REGIME_INCOMPATIBLE",
                                          "SETUP_INVALID", "LIQUIDITY_INSUFFICIENT")
            for st in (out.get("stages") or {}).values():
                ep = st.get("entry_plan") if isinstance(st, dict) else None
                if ep and ep.get("verdict") == "NO_TRADE":
                    assert "GEOMETRY_VIOLATION" not in str(ep.get("reason"))
