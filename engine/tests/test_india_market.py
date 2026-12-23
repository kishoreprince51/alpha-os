"""Tests for alpha.india_market — sessions, symbols, contracts, charges reuse."""
from datetime import date, datetime, timezone

import pytest

from alpha import india_market as im


def test_session_phase_ist():
    # Monday 2026-12-21 10:00 IST = 04:30 UTC -> OPEN
    assert im.session_phase(datetime(2026, 12, 21, 4, 30, tzinfo=timezone.utc)) == "OPEN"
    # 09:05 IST -> PRE_OPEN
    assert im.session_phase(datetime(2026, 12, 21, 3, 35, tzinfo=timezone.utc)) == "PRE_OPEN"
    # 16:00 IST -> CLOSED
    assert im.session_phase(datetime(2026, 12, 21, 10, 30, tzinfo=timezone.utc)) == "CLOSED"
    # Saturday -> CLOSED
    assert im.session_phase(datetime(2026, 12, 19, 5, 0, tzinfo=timezone.utc)) == "CLOSED"


def test_trading_day_with_holiday():
    assert im.is_trading_day(date(2026, 12, 21)) is True
    assert im.is_trading_day(date(2026, 12, 20)) is False
    assert im.is_trading_day(date(2026, 12, 21), holidays={date(2026, 12, 21)}) is False


def test_normalize_symbol():
    out = im.normalize_symbol("reliance", "nse")
    assert out["exchange"] == "NSE" and out["symbol"] == "RELIANCE"
    assert out["instrument_key"] == "NSE:RELIANCE"
    assert out["timezone"] == "Asia/Kolkata"
    with pytest.raises(ValueError):
        im.normalize_symbol("X", "NASDAQ")
    with pytest.raises(ValueError):
        im.normalize_symbol("", "NSE")


def test_validate_contract_derivatives():
    ok = {"exchange": "NSE", "symbol": "NIFTY", "asset_class": "OPTIONS", "lot_size": 75,
          "tick_size": 0.05, "expiry": "2026-12-24", "strike": 24000, "option_type": "CE"}
    assert im.validate_contract(ok) == []
    bad = {"exchange": "NSE", "symbol": "NIFTY", "asset_class": "OPTIONS"}
    probs = im.validate_contract(bad)
    assert "invalid_lot_size" in probs and "missing_expiry" in probs and "invalid_option_type" in probs
    assert im.validate_contract({"exchange": "NSE", "symbol": "RELIANCE", "asset_class": "EQUITY"}) == []


def test_expiry_dates_weekly_and_monthly():
    ref = date(2026, 12, 21)  # Monday
    wk = im.expiry_dates(ref, weekly=True, count=4)
    assert len(wk) == 4
    assert all(d.weekday() == 1 for d in wk)  # configurable default Tuesday
    assert all(d > ref for d in wk)
    # holiday skipped
    first = wk[0]
    wk2 = im.expiry_dates(ref, weekly=True, count=2, holidays={first})
    assert first not in wk2
    mo = im.expiry_dates(ref, weekly=False, count=2)
    assert len(mo) == 2 and all(d.weekday() == 1 for d in mo)


def test_charges_reuses_paper_engine():
    ch = im.estimate_charges("BUY", 100, 100.0, product="DELIVERY", segment="EQ", trade_date="2026-12-18")
    assert "total" in ch and ch["total"] > 0
    opt = im.estimate_charges("SELL", 75, 150.0, product="INTRADAY", segment="OPT", trade_date="2026-12-18")
    assert opt["total"] > 0


def test_margin_estimate_is_labelled_estimate():
    m = im.margin_estimate(100000, segment="EQ", product="INTRADAY")
    assert m["label"] == "ESTIMATE" and m["margin_estimate"] == 20000.0
    assert im.margin_estimate(1000, segment="X", product="Y")["status"] == "UNKNOWN_COMBINATION"
