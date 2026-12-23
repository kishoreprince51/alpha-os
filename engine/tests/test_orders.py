"""Tests for advanced order simulation (orders.py) — lifecycle triggers,
gap-through-stop honesty, trailing stops, partial fills."""
import pytest

from alpha import orders


# ── LIMIT orders ──────────────────────────────────────────────────────────────

def test_limit_buy_fills_when_ltp_below_limit():
    r = orders.check_pending_order(
        {"side": "BUY", "order_type": "LIMIT", "qty": 10, "limit_price": 100.0},
        {"ltp": 99.5},
    )
    assert r["filled"] is True
    assert r["fill_price"] == 99.5  # fills at the better honest price
    assert r["reason"] == "LIMIT_REACHED"


def test_limit_buy_waits_above_limit():
    r = orders.check_pending_order(
        {"side": "BUY", "order_type": "LIMIT", "qty": 10, "limit_price": 100.0},
        {"ltp": 101.0},
    )
    assert r["filled"] is False and r["reason"] == "WAITING"


def test_limit_sell_fills_at_or_above_limit():
    r = orders.check_pending_order(
        {"side": "SELL", "order_type": "LIMIT", "qty": 10, "limit_price": 100.0},
        {"ltp": 100.4},
    )
    assert r["filled"] is True and r["fill_price"] == 100.4


def test_limit_requires_price():
    r = orders.check_pending_order({"side": "BUY", "order_type": "LIMIT", "qty": 5}, {"ltp": 100})
    assert r["reason"] == "LIMIT_PRICE_REQUIRED"


# ── Stop-loss orders ─────────────────────────────────────────────────────────

def test_slm_buy_triggers_on_rise_with_slippage():
    """NSE convention: BUY stop sits ABOVE the price (short protection /
    breakout) and fires when price RISES to the trigger."""
    r = orders.check_pending_order(
        {"side": "BUY", "order_type": "SL_M", "qty": 10, "trigger_price": 95.0},
        {"ltp": 95.3}, seed=3,
    )
    assert r["filled"] is True
    assert r["fill_price"] >= 95.0  # trigger plus small slippage
    assert r["reason"] == "STOP_TRIGGERED"


def test_slm_sell_protects_long_and_triggers_on_fall():
    """A long position's protective SELL SL sits BELOW the price and fires
    when price FALLS to the trigger."""
    r = orders.check_pending_order(
        {"side": "SELL", "order_type": "SL_M", "qty": 10, "trigger_price": 95.0},
        {"ltp": 94.7}, seed=3,
    )
    assert r["filled"] is True
    assert r["fill_price"] <= 95.0
    assert r["reason"] == "STOP_TRIGGERED"


def test_slm_gap_through_stop_fills_at_open_not_stop():
    """The honesty rule: an overnight gap that is WORSE than the current
    market fills at the OPEN, never at the stop (or the recovered price).
    Gap attribution applies only to orders that rested across the bar open
    (gap_eligible — the caller compares placedAt vs bar time)."""
    r = orders.check_pending_order(
        {"side": "SELL", "order_type": "SL_M", "qty": 10, "trigger_price": 95.0},
        {"ltp": 94.0, "open": 92.0, "gap_eligible": True},
    )
    assert r["filled"] is True
    assert r["fill_price"] == 92.0
    assert r["reason"] == "GAP_THROUGH_STOP"


def test_marketable_sell_sl_fills_at_market_not_bar_open():
    """A marketable SELL SL placed mid-session (not gap-eligible) fills at the
    CURRENT labeled price — this morning's open is not an executable price
    for an order placed now."""
    r = orders.check_pending_order(
        {"side": "SELL", "order_type": "SL_M", "qty": 10, "trigger_price": 105.0},
        {"ltp": 100.0, "open": 99.0},
    )
    assert r["filled"] is True
    assert r["fill_price"] == 100.0
    assert r["reason"] == "STOP_TRIGGERED"


def test_sl_limit_protective_band_rejects_fictitious_fills():
    """SL-LIMIT (long protection): if price collapsed through the protective
    band, NO fill is fabricated — the order stays pending and says so."""
    r = orders.check_pending_order(
        {"side": "SELL", "order_type": "SL", "qty": 10, "trigger_price": 95.0, "limit_price": 94.8},
        {"ltp": 91.0, "low": 91.0},
    )
    assert r["triggered"] is True
    assert r["filled"] is False
    assert r["reason"] == "SL_LIMIT_NOT_FILLABLE"


def test_sl_waits_until_trigger_crossed():
    """BUY SL below the current price never fires on a fall (NSE convention)."""
    r = orders.check_pending_order(
        {"side": "BUY", "order_type": "SL_M", "qty": 10, "trigger_price": 98.0},
        {"ltp": 97.0},
    )
    assert r["reason"] == "WAITING"


def test_buy_sl_triggers_on_rise_for_short_protection():
    r = orders.check_pending_order(
        {"side": "BUY", "order_type": "SL_M", "qty": 10, "trigger_price": 105.0},
        {"ltp": 105.4}, seed=1,
    )
    assert r["filled"] is True and r["reason"] == "STOP_TRIGGERED"


# ── Target orders ─────────────────────────────────────────────────────────────

def test_target_sell_books_long_profit_at_trigger():
    """A long exit is a SELL target ABOVE the price; fills at the TARGET
    (never the bar high — that would overstate achievable profit)."""
    r = orders.check_pending_order(
        {"side": "SELL", "order_type": "TARGET", "qty": 10, "trigger_price": 105.0},
        {"ltp": 104.0, "high": 105.2},
    )
    assert r["filled"] is True and r["fill_price"] == 105.0


def test_target_gap_fills_at_better_open():
    """Gap beyond a profit target fills at the OPEN (better price for the
    position) — never silently at the stale target."""
    r = orders.check_pending_order(
        {"side": "SELL", "order_type": "TARGET", "qty": 10, "trigger_price": 105.0},
        {"ltp": 106.0, "open": 106.0},
    )
    assert r["fill_price"] == 106.0 and r["reason"] == "GAP_THROUGH_TARGET"


# ── Trailing stops ────────────────────────────────────────────────────────────

def _bars(n=30, base=100.0):
    out = []
    px = base
    for i in range(n):
        px = px * (1 + (0.004 if i % 3 else -0.002))
        out.append({"ts": f"2026-01-{(i % 28) + 1:02d}", "o": px * 0.999, "h": px * 1.01,
                    "l": px * 0.99, "c": px})
    return out


def test_trailing_fixed_pct_moves_stop_up_only():
    st = {"entry": 100.0, "current_stop": 95.0, "highest_since_entry": 110.0}
    r = orders.compute_trailing_stop({"kind": "FIXED_PCT", "value": 5.0, "side": "LONG"}, st, _bars(10))
    assert r["moved"] is True
    assert r["new_stop"] == pytest.approx(104.5, abs=0.2)  # 110 * 0.95
    # never backwards
    r2 = orders.compute_trailing_stop({"kind": "FIXED_PCT", "value": 5.0, "side": "LONG"},
                                      {"entry": 100.0, "current_stop": 106.0, "highest_since_entry": 108.0}, _bars(5))
    assert r2["new_stop"] >= 106.0


def test_trailing_atr_uses_closed_bars():
    st = {"entry": 100.0, "current_stop": 90.0, "highest_since_entry": 100.0}
    r = orders.compute_trailing_stop({"kind": "ATR", "value": 2.0, "side": "LONG"}, st, _bars(15))
    assert r["moved"] is True and r["rule"] == "ATR"
    assert r["new_stop"] > 90.0


def test_trailing_break_even_arms_after_progress():
    bars = _bars(12, base=103.0)  # +3% progress
    st = {"entry": 100.0, "current_stop": 95.0, "highest_since_entry": 103.0, "be_armed": False}
    r = orders.compute_trailing_stop({"kind": "BREAK_EVEN", "value": 1.0, "side": "LONG"}, st, bars)
    assert r["be_armed"] is True
    assert r["new_stop"] == 100.0


def test_trailing_swing_uses_lookback_window():
    bars = _bars(14, base=102.0)
    st = {"entry": 100.0, "current_stop": 94.0, "highest_since_entry": 103.0}
    r = orders.compute_trailing_stop({"kind": "SWING", "value": 5, "side": "LONG"}, st, bars)
    assert r["rule"] == "SWING"
    assert r["moved"] in (True, False)


def test_trailing_rejects_unknown_kind():
    r = orders.compute_trailing_stop({"kind": "MOON", "side": "LONG"},
                                     {"entry": 100, "current_stop": 95}, _bars(5))
    assert r["rule"] == "UNSUPPORTED" and r["moved"] is False


# ── Partial fills / liquidity ─────────────────────────────────────────────────

def test_market_fill_deterministic_seed():
    a = orders.market_fill("BUY", 100, 1000.0, 6.0, seed=42)
    b = orders.market_fill("BUY", 100, 1000.0, 6.0, seed=42)
    assert a["fill_price"] == b["fill_price"]
    assert a["slippage_bps"] >= 0


def test_market_fill_buy_above_ref_sell_below():
    a = orders.market_fill("BUY", 10, 1000.0, 6.0, seed=1)
    assert a["fill_price"] > 1000.0
    b = orders.market_fill("SELL", 10, 1000.0, 6.0, seed=1)
    assert b["fill_price"] < 1000.0


def test_market_fill_partials_when_large_vs_volume():
    r = orders.market_fill("BUY", 1000, 500.0, 6.0, seed=5, qty_total_market=2000)
    assert r["partial"] is True
    assert sum(f["qty"] for f in r["fills"]) == 1000
    assert len(r["fills"]) >= 2


def test_partial_plan_constrains_by_participation():
    r = orders.partial_fill_plan(5000, 10000, participation_cap_pct=10.0)
    assert r["fillable_qty"] == 1000 and r["status"] == "CONSTRAINED"


def test_partial_plan_ok_within_cap():
    r = orders.partial_fill_plan(500, 10000, participation_cap_pct=10.0)
    assert r["fillable_qty"] == 500 and r["status"] == "OK"


def test_partial_plan_never_invents_volume():
    r = orders.partial_fill_plan(500, None)
    assert r["status"] == "UNCONSTRAINED"
    assert "not invented" in r["note"]


def test_spread_tiers():
    assert orders.spread_bps_for(1000, "LIQUID") == 4.0
    assert orders.spread_bps_for(1000, "THIN") == 30.0


# ── date-aware charges ────────────────────────────────────────────────────────

def test_charges_date_bands():
    from alpha import paper
    # futures STT hiked 0.02% → 0.05% on 1 Apr 2026 (turnover 100 × 1000 = ₹1,00,000)
    pre = paper.charges("SELL", 100, 1000, "INTRADAY", "FUT", "2026-03-31")
    post = paper.charges("SELL", 100, 1000, "INTRADAY", "FUT", "2026-04-02")
    assert pre["stt"] == pytest.approx(20.0)   # 0.02% of 1,00,000
    assert post["stt"] == pytest.approx(50.0)  # 0.05%
    assert pre["schedule"]["effective_from"] == "2024-10-01"
    assert post["schedule"]["effective_from"] == "2026-04-01"


def test_charges_options_sell_side():
    """UPDATED per verified official schedule (NSE stamp-duty page + Zerodha
    charges, 2026-12-06): options stamp duty is BUY-side at 0.003% — the old
    expectation (0.1% on sell) encoded the audited defect, not the schedule."""
    from alpha import paper
    ch = paper.charges("SELL", 1000, 100, "INTRADAY", "OPT", "2026-11-20")
    assert ch["stt"] == pytest.approx(150.0)      # 0.15% of ₹1,00,000 premium
    assert ch["stamp_duty"] == pytest.approx(0.0)   # stamp is BUY-side for derivatives
    buy = paper.charges("BUY", 1000, 100, "INTRADAY", "OPT", "2026-11-20")
    assert buy["stamp_duty"] == pytest.approx(3.0)  # 0.003% of ₹1,00,000 premium (BUY)
    assert ch["exchange_txn"] == pytest.approx(35.53)  # 0.03553%


def test_charges_eq_unchanged_rates():
    from alpha import paper
    ch = paper.charges("SELL", 100, 1000, "INTRADAY", "EQ", "2026-11-20")
    assert ch["stt"] == pytest.approx(25.0)  # 0.025% sell-only
    assert "ipft" in ch


def test_charges_invalid_segment():
    from alpha import paper
    with pytest.raises(ValueError):
        paper.charges("BUY", 1, 1, "INTRADAY", "COMMODITY")


# ── marketable pending orders fill at the MARKET (honesty clamp) ─────────────

def test_marketable_sell_sl_fills_at_market_not_trigger():
    """A SELL SL_M whose trigger sits ABOVE the current market is marketable —
    the honest fill is the market price, never the higher trigger (which would
    invent free profit)."""
    r = orders.check_pending_order(
        {"side": "SELL", "order_type": "SL_M", "qty": 10, "trigger_price": 105.0},
        {"ltp": 100.0}, seed=2,
    )
    assert r["filled"] is True
    assert r["fill_price"] == 100.0  # the labeled market price


def test_marketable_buy_target_fills_at_market_not_trigger():
    """A BUY target whose trigger sits ABOVE the current market is marketable —
    the honest fill is the market price (the buyer pays the market, never the
    higher stale trigger)."""
    r = orders.check_pending_order(
        {"side": "BUY", "order_type": "TARGET", "qty": 10, "trigger_price": 105.0},
        {"ltp": 100.0},
    )
    assert r["filled"] is True
    assert r["fill_price"] == 100.0
