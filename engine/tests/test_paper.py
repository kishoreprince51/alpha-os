"""Unit tests — paper trading math + scenario simulations."""
from alpha.paper import (assert_no_martingale, charges, exit_trigger_check,
                         portfolio_valuation, position_pnl, simulate_fill)


def test_charges_intraday_buy_and_sell():
    b = charges("BUY", 100, 1280.0, "INTRADAY")
    s = charges("SELL", 100, 1280.0, "INTRADAY")
    assert b["brokerage"] == 20.0  # min(20, 0.03% of 128000=38.4)
    assert b["stt"] == 0.0 and s["stt"] > 0
    assert b["stamp_duty"] > 0 and s["stamp_duty"] == 0
    assert b["total"] > b["brokerage"]


def test_charges_delivery():
    d = charges("BUY", 100, 1280.0, "DELIVERY")
    assert d["brokerage"] == 0.0
    assert d["stt"] == 128.0  # 0.1% both sides
    assert d["stamp_duty"] == 19.2  # 0.015%


def test_fill_market_deterministic_with_seed():
    a = simulate_fill("BUY", 100, "MARKET", None, 1280.0, seed=123)
    b = simulate_fill("BUY", 100, "MARKET", None, 1280.0, seed=123)
    assert a["filled"] and a["fill_price"] == b["fill_price"]
    assert a["fill_price"] > 1280.0  # buy slips up
    assert 0 < a["slippage_rs"] < 160  # sane slippage (~12 bps max on 100 shares @1280)
    c = simulate_fill("SELL", 100, "MARKET", None, 1280.0, seed=5)
    assert c["fill_price"] < 1280.0


def test_fill_limit_rules():
    r = simulate_fill("BUY", 100, "LIMIT", 1281.0, 1280.0)
    assert r["filled"] and r["fill_price"] == 1281.0
    far = simulate_fill("BUY", 100, "LIMIT", 1300.0, 1280.0)  # 156 bps above ref → not reachable
    assert not far["filled"]
    bad = simulate_fill("BUY", 100, "LIMIT", None, 1280.0)
    assert not bad["filled"]


def test_pnl_and_exit_triggers():
    p = position_pnl("LONG", 1280, 1320, 100, 40, 45)
    assert p["gross_pnl"] == 4000 and p["net_pnl"] == 4000 - 85
    long_stop = exit_trigger_check("LONG", 100, 1240, 1360, 1230.0)
    assert long_stop["trigger"] == "STOP"
    long_target = exit_trigger_check("LONG", 100, 1240, 1360, 1370.0)
    assert long_target["trigger"] == "TARGET"
    none = exit_trigger_check("LONG", 100, 1240, 1360, 1300.0)
    assert none["trigger"] is None
    short_stop = exit_trigger_check("SHORT", 100, 1320, 1200, 1325.0)
    assert short_stop["trigger"] == "STOP"


def test_valuation_excludes_unavailable_prices():
    v = portfolio_valuation(
        [{"symbol": "A", "netQty": 10, "avgPrice": 100}, {"symbol": "B", "netQty": 5, "avgPrice": 50}],
        {"A": 110.0},
    )
    assert v["market_value"] == 1100
    assert any(r["status"] == "PRICE_UNAVAILABLE" for r in v["positions"])


def test_no_martingale_guard():
    assert assert_no_martingale([10, 10, 10], [-100, -100, 200])
    assert not assert_no_martingale([10, 20], [-100, 0])  # size doubled after a loss


# ─────────────────── Scenario simulations (spec §16) ───────────────────

def test_scenario_sudden_market_crash_blocks_new_trades():
    """Crash day: portfolio -2% today → engine must refuse new entries + demand kill switch."""
    from alpha.risk import evaluate_halt, evaluate_trade
    cfg = {"capital": 1_000_000, "max_risk_per_trade_pct": 0.5, "daily_loss_limit_pct": 1.5,
           "weekly_dd_limit_pct": 6.0, "max_single_stock_pct": 10, "max_sector_pct": 25,
           "max_open_positions": 8, "max_daily_orders": 10, "consecutive_loss_days_halt": 3,
           "min_risk_reward": 1.2, "event_block_hours_before": 4, "trading_enabled": True,
           "kill_switch": False, "leverage_enabled": False}
    acct = {"equity": 980_000, "cash": 500_000, "positions": [
        {"symbol": "RELIANCE", "sector": "ENERGY", "qty": 500, "avg": 1280, "last": 1200, "stop": 1240},
    ], "today_pnl": -40_000, "week_pnl": -40_000, "consecutive_loss_days": 0, "daily_orders_count": 0}
    proposal = {"symbol": "INFY", "sector": "IT", "side": "BUY", "entry": 1620,
                "stop": 1590, "target1": 1680, "lot": 1}
    r = evaluate_trade(cfg, acct, proposal)
    assert r["verdict"] == "BLOCKED"
    assert "DAILY_LOSS_LIMIT_BREACH" in r["halts"]
    assert evaluate_halt(cfg, acct)["should_halt"]


def test_scenario_gap_down_beyond_stop():
    """Gap through stop: realized loss exceeds stop level — forensic note must acknowledge."""
    from alpha.forensic import report
    trade = {"id": "t1", "entryPrice": 1280, "exitPrice": 1210, "pnl": -7000,
             "charges": 95, "exitReason": "STOP", "slippageRs": 0}
    rec = {"recommendation": "BUY", "entry_zone": [1270, 1285], "stop_loss": 1240,
           "target_1": 1360, "agents_participated": ["TECHNICAL_ANALYST", "BULL_RESEARCHER"]}
    rep = report(trade, rec)
    assert rep["expected_vs_actual"]["actual_exit"] < rep["expected_vs_actual"]["expected_stop"]
    assert any("Stop-loss executed" in f for f in rep["findings"])


def test_scenario_stale_feed_rejects_fill_inputs():
    """simulate_fill must refuse nonsense refs (stale/zero price) instead of inventing."""
    r = simulate_fill("BUY", 100, "MARKET", None, 0.0)
    assert not r["filled"] and r["reason"] == "INVALID_REF_OR_QTY"


def test_scenario_daily_loss_limit_sequence():
    """Three losing days in a row → third day must trip the consecutive-loss halt."""
    from alpha.risk import evaluate_halt
    cfg = {"capital": 1_000_000, "daily_loss_limit_pct": 1.5, "weekly_dd_limit_pct": 6.0,
           "consecutive_loss_days_halt": 3}
    acct = {"equity": 985_000, "today_pnl": -5000, "week_pnl": -15_000,
            "consecutive_loss_days": 3}
    h = evaluate_halt(cfg, acct)
    assert h["should_halt"] and "CONSECUTIVE_LOSS_DAYS_HALT" in h["reasons"]


def test_scenario_broker_outage_shown_as_unavailable():
    """Valuation with no prices → PRICE_UNAVAILABLE rows, never fabricated prices."""
    v = portfolio_valuation([{"symbol": "X", "netQty": 10, "avgPrice": 100}], {})
    assert v["positions"][0]["status"] == "PRICE_UNAVAILABLE"
    assert v["market_value"] == 0
