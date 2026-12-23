"""Risk-engine hardening tests (§8.1-§8.3): numerical rejection, liquidity
fail-closed, portfolio VaR/ES and volatility targeting."""
import math

import pytest

from alpha import risk


def _cfg(**over):
    cfg = {"trading_enabled": True, "kill_switch": False, "capital": 1_000_000,
           "daily_loss_limit_pct": 1.5, "weekly_dd_limit_pct": 6.0,
           "max_risk_per_trade_pct": 0.5, "max_single_stock_pct": 10,
           "min_risk_reward": 1.2, "max_daily_orders": 10}
    cfg.update(over)
    return cfg


def _acct(**over):
    acct = {"equity": 1_000_000, "cash": 500_000, "positions": [],
            "today_pnl": 0, "week_pnl": 0, "consecutive_loss_days": 0,
            "consecutive_loss_trades": 0, "daily_orders_count": 0}
    acct.update(over)
    return acct


def _prop(**over):
    p = {"symbol": "TEST", "sector": "IT", "side": "BUY", "entry": 100.0,
         "stop": 97.0, "target1": 105.0, "lot": 1, "ref_price": 100.0}
    p.update(over)
    return p


# ─────────────────── §8.1 numerical safety ───────────────────

@pytest.mark.parametrize("bad", [float("nan"), float("inf"), float("-inf")])
def test_non_finite_entry_is_rejected(bad):
    res = risk.evaluate_trade(_cfg(), _acct(), _prop(entry=bad))
    assert res["verdict"] == "REJECTED"
    assert "NUMERIC_INVALID" in res["halts"]
    assert res["qty"] == 0


@pytest.mark.parametrize("bad", [float("nan"), float("inf")])
def test_non_finite_stop_is_rejected(bad):
    res = risk.evaluate_trade(_cfg(), _acct(), _prop(stop=bad))
    assert res["verdict"] == "REJECTED"
    assert "NUMERIC_INVALID" in res["halts"]


def test_non_finite_target_is_rejected():
    res = risk.evaluate_trade(_cfg(), _acct(), _prop(target1=float("nan")))
    assert res["verdict"] == "REJECTED"
    assert "NUMERIC_INVALID" in res["halts"]


def test_zero_and_negative_prices_rejected():
    for entry in (0, -5):
        res = risk.evaluate_trade(_cfg(), _acct(), _prop(entry=entry))
        assert res["verdict"] == "REJECTED"
        assert "NUMERIC_INVALID" in res["halts"]


def test_negative_equity_rejected():
    res = risk.evaluate_trade(_cfg(), _acct(equity=-1), _prop())
    assert res["verdict"] == "REJECTED"
    assert "NUMERIC_INVALID" in res["halts"]


def test_negative_capital_rejected():
    res = risk.evaluate_trade(_cfg(capital=-100), _acct(), _prop())
    assert res["verdict"] == "REJECTED"


def test_non_integer_qty_rejected():
    res = risk.evaluate_trade(_cfg(), _acct(), _prop(qty=2.5))
    assert res["verdict"] == "REJECTED"
    assert any("qty must be a positive whole number" in c["detail"]
               for c in res["checks"] if c["name"] == "NUMERIC_VALIDITY")


def test_invalid_lot_rejected():
    res = risk.evaluate_trade(_cfg(), _acct(), _prop(lot=0))
    assert res["verdict"] == "REJECTED"
    res2 = risk.evaluate_trade(_cfg(), _acct(), _prop(lot=1.5))
    assert res2["verdict"] == "REJECTED"


def test_valid_proposal_still_passes_numeric_gate():
    res = risk.evaluate_trade(_cfg(), _acct(), _prop())
    numeric = [c for c in res["checks"] if c["name"] == "NUMERIC_VALIDITY"]
    assert numeric and numeric[0]["passed"]


def test_stale_reference_price_rejected():
    res = risk.evaluate_trade(_cfg(max_ref_price_age_minutes=60),
                              _acct(), _prop(ref_price_age_minutes=600))
    freshness = [c for c in res["checks"] if c["name"] == "RISK_INPUT_FRESHNESS"]
    assert freshness and freshness[0]["passed"] is False


# ─────────────────── §8.3 liquidity fail-closed ───────────────────

def test_live_eligible_missing_adv_rejected():
    res = risk.evaluate_trade(_cfg(), _acct(), _prop(execution_mode="LIVE_ELIGIBLE"))
    assert res["verdict"] == "REJECTED"
    assert "LIQUIDITY_DATA_REQUIRED" in res["halts"]


def test_live_eligible_stale_adv_rejected():
    res = risk.evaluate_trade(_cfg(), _acct(),
                              _prop(execution_mode="LIVE_ELIGIBLE",
                                    adv_volume=1_000_000, adv_stale=True))
    assert res["verdict"] == "REJECTED"
    assert "LIQUIDITY_DATA_REQUIRED" in res["halts"]


def test_research_mode_missing_adv_uses_documented_conservative_policy():
    res = risk.evaluate_trade(_cfg(), _acct(), _prop())
    liq = [c for c in res["checks"] if c["name"] == "LIQUIDITY_DATA"]
    assert liq and liq[0]["passed"]
    assert "conservative" in liq[0]["detail"].lower()


def test_labeled_adv_applies_participation_cap():
    res = risk.evaluate_trade(_cfg(max_adv_participation_pct=1.0), _acct(),
                              _prop(adv_volume=10_000))
    liq = [c for c in res["checks"] if c["name"] == "LIQUIDITY_DATA"]
    assert liq and liq[0]["passed"]
    # 1% of 10,000 = 100 units max regardless of risk sizing
    assert res["position_size"] <= 100


# ─────────────────── §8.2 portfolio risk ───────────────────

def test_portfolio_var_and_es_on_known_distribution():
    # alternating -1%/+1% days: the 5% historical tail is the -1% days
    rets = [0.01, -0.01] * 25  # 50 returns
    out = risk.portfolio_risk(rets, positions=[
        {"symbol": "A", "sector": "IT", "qty": 10, "last": 100},
        {"symbol": "B", "sector": "BANK", "qty": 5, "last": 200},
    ], config={"var_confidence": 0.95, "equity": 100_000})
    assert out["status"] == "OK"
    assert out["var_historical_pct"] == pytest.approx(1.0, abs=0.01)
    assert out["expected_shortfall_pct"] == pytest.approx(1.0, abs=0.01)
    assert out["worst_return_pct"] == pytest.approx(-1.0, abs=0.01)
    assert out["exposure"]["gross_notional"] == pytest.approx(2000.0)
    assert out["exposure"]["by_sector_notional"]["IT"] == pytest.approx(1000.0)


def test_portfolio_risk_insufficient_history():
    out = risk.portfolio_risk([0.01] * 5)
    assert out["status"] == "INSUFFICIENT_HISTORY"


def test_portfolio_risk_ignores_non_finite_returns():
    rets = [0.01, -0.01] * 25 + [float("nan"), float("inf")]
    out = risk.portfolio_risk(rets)
    assert out["status"] == "OK"
    assert out["n_returns"] == 50


def test_volatility_targeting_bounded():
    rets = [0.01, -0.01] * 60
    out = risk.volatility_target_weight(rets, target_vol_pct=10.0, max_leverage=1.0)
    assert 0.0 < out["weight"] <= 1.0
    assert out["realized_vol_pct"] > 0


def test_volatility_targeting_insufficient_data():
    out = risk.volatility_target_weight([0.01] * 3, 10.0)
    assert out["weight"] == 0.0
    assert out["reason"] == "INSUFFICIENT_HISTORY"


# ─────────────── master-prompt §6 hardening (cycle 4) ───────────────

def test_non_finite_equity_rejected_not_allowed():
    res = risk.evaluate_trade(_cfg(), _acct(equity=float("nan")), _prop())
    assert res["verdict"] == "REJECTED"
    assert "NUMERIC_INVALID" in res["halts"]


def test_infinite_equity_rejected_without_exception():
    res = risk.evaluate_trade(_cfg(), _acct(equity=float("inf")), _prop())
    assert res["verdict"] == "REJECTED"
    assert "NUMERIC_INVALID" in res["halts"]


def test_infinite_today_pnl_rejected():
    res = risk.evaluate_trade(_cfg(), _acct(today_pnl=float("-inf")), _prop())
    assert res["verdict"] == "REJECTED"


@pytest.mark.parametrize("bad_side", ["ROBOT", "", "buy!", "LONG_ONLY", None])
def test_invalid_order_side_rejected(bad_side):
    res = risk.evaluate_trade(_cfg(), _acct(), _prop(side=bad_side))
    assert res["verdict"] == "REJECTED"
    assert any("not BUY or SELL" in c["detail"]
               for c in res["checks"] if c["name"] == "NUMERIC_VALIDITY")


def test_valid_sides_still_pass():
    for side, stop, target in (("BUY", 97.0, 105.0), ("SELL", 103.0, 95.0)):
        res = risk.evaluate_trade(_cfg(), _acct(), _prop(side=side, stop=stop, target1=target))
        assert res["verdict"] == "ALLOWED"


def test_short_target_above_entry_blocked():
    """Reported defect: a short with target ABOVE entry was accepted and its
    distance fed the R:R ratio as if it were profit."""
    res = risk.evaluate_trade(_cfg(), _acct(),
                              _prop(side="SELL", stop=103.0, target1=110.0))
    assert res["verdict"] == "BLOCKED"
    geom = [c for c in res["checks"] if c["name"] == "GEOMETRY"]
    assert geom and geom[0]["passed"] is False
    assert "WRONG side" in geom[0]["detail"]


def test_long_target_below_entry_blocked():
    res = risk.evaluate_trade(_cfg(), _acct(),
                              _prop(side="BUY", stop=97.0, target1=95.0))
    assert res["verdict"] == "BLOCKED"


def test_long_short_geometry_enforced():
    """Long: stop < entry < target. Short: target < entry < stop."""
    ok_long = risk.evaluate_trade(_cfg(), _acct(), _prop(side="BUY", stop=97.0, target1=105.0))
    assert ok_long["verdict"] == "ALLOWED"
    ok_short = risk.evaluate_trade(_cfg(), _acct(), _prop(side="SELL", stop=103.0, target1=95.0))
    assert ok_short["verdict"] == "ALLOWED"


def test_tick_size_violation_rejected():
    res = risk.evaluate_trade(_cfg(), _acct(), _prop(tick_size=2.0))  # stop 97 not a multiple of 2
    assert res["verdict"] == "REJECTED"
    assert any("not a multiple of tick size" in c["detail"]
               for c in res["checks"] if c["name"] == "NUMERIC_VALIDITY")


def test_tick_size_valid_prices_pass():
    res = risk.evaluate_trade(_cfg(), _acct(), _prop(entry=100.0, stop=98.0, target1=106.0, tick_size=2.0))
    assert res["verdict"] == "ALLOWED"
