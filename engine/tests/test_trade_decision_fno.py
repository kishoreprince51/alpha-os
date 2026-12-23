"""F&O strategy layer tests — validation, greeks aggregation, margin
approximation honesty, IV analytics honesty, payoff (leg-level, portfolio
curve), expiry risk (master prompt §19 F&O tests)."""
from __future__ import annotations

import pytest

from alpha import EngineError
from alpha.trade_decision.fno_strategy import (
    iv_analytics, validate_legs, portfolio_greeks, margin_estimate, evaluate_strategy,
    STRATEGY_TEMPLATES,
)


def ic_legs():
    return [
        {"option": "PE", "side": "SELL", "strike": 95, "premium": 2.0, "lots": 1, "lot_size": 75},
        {"option": "PE", "side": "BUY", "strike": 90, "premium": 1.0, "lots": 1, "lot_size": 75},
        {"option": "CE", "side": "SELL", "strike": 105, "premium": 2.0, "lots": 1, "lot_size": 75},
        {"option": "CE", "side": "BUY", "strike": 110, "premium": 1.0, "lots": 1, "lot_size": 75},
    ]


IC_IVS = {("PE", 95): 0.14, ("PE", 90): 0.13, ("CE", 105): 0.15, ("CE", 110): 0.16}


class TestLegValidation:
    def test_valid_iron_condor_passes(self):
        out = validate_legs(ic_legs(), {"lot_size": 75})
        assert out["ok"] is True and out["errors"] == []

    def test_missing_lot_size_fails_closed(self):
        out = validate_legs(ic_legs(), {})
        assert out["ok"] is False and "lot_size missing" in out["errors"][0]

    def test_lot_multiple_enforced(self):
        legs = ic_legs()
        legs[0]["lot_size"] = 50  # disagrees with spec
        out = validate_legs(legs, {"lot_size": 75})
        assert out["ok"] is False

    def test_bad_option_type_rejected(self):
        legs = ic_legs() + [{"option": "XX", "side": "BUY", "strike": 100, "premium": 1, "lots": 1}]
        out = validate_legs(legs, {"lot_size": 75})
        assert out["ok"] is False

    def test_negative_premium_rejected(self):
        legs = ic_legs()
        legs[0]["premium"] = -1
        out = validate_legs(legs, {"lot_size": 75})
        assert out["ok"] is False

    def test_missing_strike_for_option_rejected(self):
        legs = ic_legs()
        del legs[0]["strike"]
        out = validate_legs(legs, {"lot_size": 75})
        assert out["ok"] is False

    def test_mixed_expiry_needs_calendar_annotation(self):
        legs = ic_legs()
        legs[0]["expiry"] = "2025-06-26"
        legs[1]["expiry"] = "2025-07-31"
        out = validate_legs(legs, {"lot_size": 75})
        assert out["ok"] is False


class TestGreeksAggregation:
    def test_long_call_delta_positive(self):
        legs = [{"option": "CE", "side": "BUY", "strike": 100, "premium": 2.0, "lots": 2, "lot_size": 75}]
        out = portfolio_greeks(legs, 100.0, 0.08, ivs={("CE", 100): 0.18})
        assert out["portfolio_greeks"]["delta"] > 0
        assert out["legs_missing_iv"] == []

    def test_buy_sell_cancel_delta(self):
        legs = [{"option": "CE", "side": "BUY", "strike": 100, "premium": 2.0, "lots": 1, "lot_size": 75},
                {"option": "CE", "side": "SELL", "strike": 105, "premium": 1.0, "lots": 1, "lot_size": 75}]
        out = portfolio_greeks(legs, 100.0, 0.08, ivs={("CE", 100): 0.18, ("CE", 105): 0.16})
        assert out["portfolio_greeks"]["delta"] > 0  # bull call spread keeps positive delta
        short_leg = out["per_leg"][1]["greeks"]["delta"]
        assert short_leg < 0  # short leg contributes negative delta

    def test_missing_iv_excluded_not_zeroed(self):
        legs = [{"option": "CE", "side": "BUY", "strike": 100, "premium": 2.0, "lots": 1, "lot_size": 75},
                {"option": "PE", "side": "BUY", "strike": 95, "premium": 1.5, "lots": 1, "lot_size": 75}]
        out = portfolio_greeks(legs, 100.0, 0.08, ivs={("CE", 100): 0.18})  # PE IV missing
        assert out["legs_missing_iv"] == [1]
        assert "never assumed flat" in out["note"]
        # and the PE leg must not appear in per_leg aggregation
        assert all(pl["leg"] != 1 for pl in out["per_leg"])

    def test_futures_delta_directional(self):
        legs = [{"option": "FUT", "side": "BUY", "premium": 100.0, "lots": 1, "lot_size": 75}]
        out = portfolio_greeks(legs, 100.0, 0.08)
        assert out["portfolio_greeks"]["delta"] == 1.0
        legs[0]["side"] = "SELL"
        out = portfolio_greeks(legs, 100.0, 0.08)
        assert out["portfolio_greeks"]["delta"] == -1.0

    def test_short_vega_negative(self):
        legs = [{"option": "CE", "side": "SELL", "strike": 105, "premium": 1.0, "lots": 1, "lot_size": 75}]
        out = portfolio_greeks(legs, 100.0, 0.08, ivs={("CE", 105): 0.16})
        assert out["portfolio_greeks"]["vega"] < 0


class TestMargin:
    def test_margin_labeled_approximation(self):
        out = margin_estimate(ic_legs(), 100.0, {"lot_size": 75, "strategy": "IRON_CONDOR"})
        assert out["approximation"] is True
        assert "APPROXIMATION" in out["warning"].upper()
        assert out["margin_total_approx"] > 0
        assert out["defined_risk"] is True
        assert any(c["component"] == "DEFINED_RISK_BENEFIT" for c in out["components"])

    def test_long_options_premium_only(self):
        legs = [{"option": "CE", "side": "BUY", "strike": 100, "premium": 2.0, "lots": 2, "lot_size": 75}]
        out = margin_estimate(legs, 100.0, {"lot_size": 75, "strategy": "LONG_CALL"})
        assert out["margin_total_approx"] == 2.0 * 75 * 2
        assert out["premium_paid"] == 300.0

    def test_short_option_margin_positive_and_sizable(self):
        legs = [{"option": "CE", "side": "SELL", "strike": 105, "premium": 2.0, "lots": 1, "lot_size": 75}]
        out = margin_estimate(legs, 100.0, {"lot_size": 75})
        # premium + 6% of notional, floor 4% of notional → ≥ 0.06 × 105 × 75
        assert out["margin_total_approx"] >= 105 * 75 * 0.06 - 1e-6

    def test_missing_lot_raises(self):
        with pytest.raises(EngineError):
            margin_estimate(ic_legs(), 100.0, {})


class TestIVAnalytics:
    def test_rank_and_percentile_from_history(self):
        hist = [10 + (i % 10) for i in range(120)]  # 10..19
        out = iv_analytics(hist, 14.0)
        assert out["status"] == "OK"
        assert out["iv_rank"] == pytest.approx((14 - 10) / 9 * 100, abs=0.1)
        assert 0 <= out["iv_percentile"] <= 100

    def test_short_history_honest_unknown(self):
        out = iv_analytics([12.0, 13.0, 14.0], 14.0)
        assert out["status"] == "UNKNOWN"
        assert out["iv_rank"] is None
        assert "withheld" in out["limitation"]

    def test_no_history_honest_unknown(self):
        out = iv_analytics(None, 14.0)
        assert out["status"] == "UNKNOWN" and out["sample_size"] == 0

    def test_skew_from_chain(self):
        chain = [{"option": "CE", "strike": 100, "iv": 12.0}, {"option": "PE", "strike": 100, "iv": 15.0}]
        out = iv_analytics([12.0] * 80, 12.0, chain)
        assert out["skew"] == 3.0


class TestStrategyEvaluation:
    def test_iron_condor_full_evaluation(self):
        out = evaluate_strategy("IRON_CONDOR", ic_legs(), {"lot_size": 75, "spot": 100.0, "strategy": "IRON_CONDOR"},
                                spot=100.0, t_years=0.02, ivs=IC_IVS, dte_days=4,
                                atm_iv_history=[12 + (i % 8) for i in range(80)])
        assert out["status"] == "OK"
        assert out["defined_risk"] is True
        # portfolio-level payoff: defined-risk condor max loss bounded by wing width minus credit
        assert out["payoff"]["max_loss_in_range"] < 0  # there IS a loss scenario (honest)
        # wing-bounded loss: width 5 × 75 − net credit 150 = −225 (portfolio-curve math, not leg sums)
        assert out["payoff"]["max_loss_in_range"] == pytest.approx(-225.0)
        assert out["margin"]["approximation"] is True
        assert out["expiry_risk"]["gamma_risk"].startswith("HIGH")  # 4 DTE
        assert "APPROXIMATION" in out["margin"]["warning"].upper()

    def test_undefined_risk_naked_short_flagged(self):
        legs = [{"option": "CE", "side": "SELL", "strike": 105, "premium": 2.0, "lots": 1, "lot_size": 75}]
        out = evaluate_strategy("BEAR_CALL_SPREAD", legs,
                                {"lot_size": 75, "spot": 100.0, "strategy": "BEAR_CALL_SPREAD"},
                                spot=100.0, t_years=0.02, ivs={("CE", 105): 0.16})
        # a naked short leg → the payoff engine must FLAG the undefined-risk leg
        assert out["status"] == "OK"
        assert out["payoff"]["warnings"], "naked short leg must be flagged"
        assert "UNDEFINED-RISK" in out["payoff"]["warnings"][0].upper()
        # within the evaluated spot range the loss is unbounded-ish (not wing-capped)
        assert out["payoff"]["max_loss_in_range"] <= -(100 - 2.0) * 75 * 0.3

    def test_rejected_legs_short_circuit(self):
        legs = ic_legs()
        legs[0]["lots"] = 0
        out = evaluate_strategy("IRON_CONDOR", legs, {"lot_size": 75}, spot=100.0)
        assert out["status"] == "REJECTED" and out["validation"]["errors"]

    def test_unknown_strategy_raises(self):
        with pytest.raises(EngineError):
            evaluate_strategy("MOONSHOT", [], {}, spot=100.0)

    def test_calendar_spread_uses_both_expiries(self):
        legs = [{"option": "CE", "side": "SELL", "strike": 100, "premium": 3.0, "lots": 1,
                 "lot_size": 75, "near_expiry": True, "expiry": "2025-06-26"},
                {"option": "CE", "side": "BUY", "strike": 100, "premium": 5.0, "lots": 1,
                 "lot_size": 75, "far_expiry": True, "expiry": "2025-07-31"}]
        out = evaluate_strategy("CALENDAR_SPREAD", legs,
                                {"lot_size": 75, "spot": 100.0, "strategy": "CALENDAR_SPREAD"},
                                spot=100.0, t_years=0.03,
                                ivs={("CE", 100): 0.15}, dte_days=30)
        assert out["status"] == "OK"
        assert out["validation"]["ok"] is True

    def test_strategy_catalogue_covers_required_structures(self):
        required = {"LONG_CALL", "LONG_PUT", "COVERED_CALL", "PROTECTIVE_PUT",
                    "BULL_CALL_SPREAD", "BEAR_PUT_SPREAD", "BULL_PUT_SPREAD", "BEAR_CALL_SPREAD",
                    "IRON_CONDOR", "IRON_BUTTERFLY", "CALENDAR_SPREAD"}
        assert required <= set(STRATEGY_TEMPLATES)

    def test_expiry_risk_progression(self):
        legs = ic_legs()
        spec = {"lot_size": 75, "spot": 100.0, "strategy": "IRON_CONDOR"}
        near = evaluate_strategy("IRON_CONDOR", legs, spec, spot=100.0, t_years=0.01, ivs=IC_IVS, dte_days=3)
        far = evaluate_strategy("IRON_CONDOR", legs, spec, spot=100.0, t_years=0.1, ivs=IC_IVS, dte_days=30)
        assert near["expiry_risk"]["gamma_risk"].startswith("HIGH")
        assert far["expiry_risk"]["gamma_risk"].startswith(("MODERATE", "LOW"))
