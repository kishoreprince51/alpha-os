"""Unit tests — deterministic risk engine (the most important tests in the repo)."""
from alpha.risk import capital_survival_report, evaluate_halt, evaluate_trade, position_size

CONFIG = {
    "capital": 1_000_000, "max_risk_per_trade_pct": 0.5, "daily_loss_limit_pct": 1.5,
    "weekly_dd_limit_pct": 6.0, "max_single_stock_pct": 10, "max_sector_pct": 25,
    "max_open_positions": 8, "max_daily_orders": 10, "consecutive_loss_days_halt": 3,
    "min_risk_reward": 1.2, "event_block_hours_before": 4, "trading_enabled": True,
    "kill_switch": False, "leverage_enabled": False,
}


def _account(**kw):
    base = {"equity": 1_000_000, "cash": 1_000_000, "positions": [], "today_pnl": 0,
            "week_pnl": 0, "consecutive_loss_days": 0, "daily_orders_count": 0}
    base.update(kw)
    return base


def _proposal(**kw):
    base = {"symbol": "RELIANCE", "sector": "ENERGY", "side": "BUY", "entry": 1280.0,
            "stop": 1240.0, "target1": 1360.0, "lot": 1, "event_within_hours": None}
    base.update(kw)
    return base


def test_position_size_fixed_fractional():
    s = position_size(1_000_000, 0.5, 1280, 1240)  # ₹5000 risk, ₹40/share
    assert s["qty"] == 125
    assert abs(s["risk_amount"] - 5000) < 1.0
    # never exceeds notional cap
    s2 = position_size(100_000, 1.0, 100, 99, max_notional=100_000)
    assert s2["notional"] <= 100_000


def test_position_size_capped_by_max_notional():
    s = position_size(50_000, 0.5, 1280, 1279.98, max_notional=50_000)  # risk 250, 0.02/share → notional capped
    assert s["qty"] == 39 and s["notional"] <= 50_000


def test_happy_path_allowed_with_cap_sizing():
    r = evaluate_trade(CONFIG, _account(), _proposal())
    assert r["verdict"] == "ALLOWED", r["checks"]
    # risk-based qty 125 (₹5000 risk) is reduced to 78 by the 10% single-stock cap
    assert r["position_size"] == 78
    assert r["risk_reward_ratio"] == 2.0
    assert r["max_loss_estimate"] == 78 * 40
    assert r["sized_down_by_cap"] is True
    assert r["max_loss_estimate"] <= CONFIG["capital"] * 0.005  # never above configured risk


def test_kill_switch_blocks_everything():
    cfg = {**CONFIG, "kill_switch": True, "kill_switch_reason": "manual"}
    r = evaluate_trade(cfg, _account(), _proposal())
    assert r["verdict"] == "BLOCKED"
    assert any(c["name"] == "SYSTEM_TRADING_ENABLED" and not c["passed"] for c in r["checks"])


def test_daily_loss_limit_breach_blocks_and_halts():
    acct = _account(today_pnl=-16_000)  # 1.6% > 1.5%
    r = evaluate_trade(CONFIG, acct, _proposal())
    assert r["verdict"] == "BLOCKED"
    assert "DAILY_LOSS_LIMIT_BREACH" in r["halts"]
    h = evaluate_halt(CONFIG, acct)
    assert h["should_halt"] and "DAILY_LOSS_LIMIT_BREACH" in h["reasons"]


def test_weekly_drawdown_blocks():
    acct = _account(week_pnl=-61_000)
    r = evaluate_trade(CONFIG, acct, _proposal())
    assert "WEEKLY_DRAWDOWN_BREACH" in r["halts"]
    assert r["verdict"] == "BLOCKED"


def test_consecutive_loss_days_halt():
    acct = _account(consecutive_loss_days=3)
    r = evaluate_trade(CONFIG, acct, _proposal())
    assert "CONSECUTIVE_LOSS_DAYS_HALT" in r["halts"]
    assert r["verdict"] == "BLOCKED"


def test_event_window_blocks_new_entries():
    r = evaluate_trade(CONFIG, _account(), _proposal(event_within_hours=2.0))
    assert r["verdict"] == "BLOCKED"
    assert any(c["name"] == "EVENT_WINDOW" and not c["passed"] for c in r["checks"])


def test_risk_reward_gate():
    r = evaluate_trade(CONFIG, _account(), _proposal(target1=1300.0))  # R:R = 0.5
    assert r["verdict"] == "BLOCKED"
    assert any(c["name"] == "MIN_RISK_REWARD" and not c["passed"] for c in r["checks"])


def test_sector_concentration_blocks():
    acct = _account(positions=[
        {"symbol": "ONGC", "sector": "ENERGY", "qty": 1000, "avg": 200, "last": 200},
    ])
    # existing 200k = 20%; adding ~160k (125*1280) → 36% > 25%
    r = evaluate_trade(CONFIG, acct, _proposal())
    assert r["verdict"] == "BLOCKED"
    assert any(c["name"] == "SECTOR_CONCENTRATION" and not c["passed"] for c in r["checks"])


def test_single_stock_cap_blocks_pyramiding():
    acct = _account(positions=[
        {"symbol": "RELIANCE", "sector": "ENERGY", "qty": 700, "avg": 1280, "last": 1280},
    ])
    r = evaluate_trade(CONFIG, acct, _proposal())  # 700*1280=896k already ~90% > 10%
    assert r["verdict"] == "BLOCKED"


def test_max_open_positions_blocks():
    positions = [{"symbol": f"S{i}", "sector": f"SEC{i}", "qty": 1, "avg": 100, "last": 100}
                 for i in range(8)]
    r = evaluate_trade(CONFIG, _account(positions=positions), _proposal(symbol="NEW", sector="NEWSEC"))
    assert r["verdict"] == "BLOCKED"


def test_wide_stop_gets_sized_down_never_up():
    """Wide stop ⇒ bigger risk-based qty ⇒ exposure cap reduces it. Sizing never grows."""
    tight = evaluate_trade(CONFIG, _account(), _proposal(stop=1260.0))   # ₹20 risk/share
    wide = evaluate_trade(CONFIG, _account(), _proposal(stop=1240.0))    # ₹40 risk/share
    assert wide["position_size"] <= tight["position_size"]
    assert wide["max_loss_estimate"] <= CONFIG["capital"] * 0.005
    assert tight["max_loss_estimate"] <= CONFIG["capital"] * 0.005


def test_no_martingale_after_losses():
    """The sizing function must NEVER increase risk after a losing trade."""
    # simulate capital shrinking after losses — risk-per-trade amount shrinks with it
    s_after_loss = position_size(900_000, 0.5, 1280, 1240)
    s_before = position_size(1_000_000, 0.5, 1280, 1240)
    assert s_after_loss["qty"] <= s_before["qty"]
    assert s_after_loss["risk_amount"] <= s_before["risk_amount"]


def test_stop_on_wrong_side_rejected():
    r = evaluate_trade(CONFIG, _account(), _proposal(stop=1300.0))  # stop above entry for BUY
    assert r["verdict"] == "BLOCKED"
    assert any(c["name"] == "GEOMETRY" and not c["passed"] for c in r["checks"])


def test_short_side_geometry():
    r = evaluate_trade(CONFIG, _account(), _proposal(side="SELL", entry=1280, stop=1320, target1=1200))
    assert r["verdict"] == "ALLOWED"
    assert r["risk_reward_ratio"] == 2.0
    assert r["position_size"] == 78


def test_capital_survival_report():
    acct = _account(positions=[
        {"symbol": "RELIANCE", "sector": "ENERGY", "qty": 100, "avg": 1280, "last": 1280, "stop": 1240},
    ])
    rep = capital_survival_report(CONFIG, acct)
    assert rep["all_stops_hit_loss"] == 4000
    assert rep["volatility_doubling_loss"] == 8000
    assert rep["emergency_reserve_target"] == 100_000
    assert rep["capital_utilization_pct"] == 12.8


def test_zero_size_when_geometry_invalid():
    s = position_size(1_000_000, 0.5, 1280, 1280)
    assert s["qty"] == 0
