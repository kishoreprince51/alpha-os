"""Golden calculation tests for the Indian statutory charge schedule.

Every expected value is computed independently from the VERIFIED official
schedule (researched 2026-12-06 against NSE's investor stamp-duty page,
Zerodha's charges page and STT guidance — sources embedded in the schedule
itself). A regression in paper.charges must fail these tests.

VERIFIED SCHEDULE (effective-dated bands):
  Stamp duty (Indian Stamp Act, 1 Jul 2020) — BUY side:
    delivery 0.015% · intraday 0.003% · futures 0.002% · options 0.003%
  STT: intraday 0.025% SELL · delivery 0.1% both · futures 0.0125%→0.02%
    (1 Oct 2024)→0.05% (1 Apr 2026) SELL · options 0.0625%→0.1%→0.15% SELL
    (premium) · exercised 0.125%→0.15% (intrinsic value, BUY side)
  NSE txn: equity 0.00325%→0.00297%→0.0030699% · futures 0.0019%→0.00173%→0.00183%
    · options 0.05%→0.03503%→0.03553% (premium) — BOTH sides
  SEBI ₹10/crore · IPFT ₹10/crore · GST 18% on (brokerage+txn+SEBI+IPFT)
  Brokerage: equity intraday & futures min(₹20, 0.03%) · options flat ₹20 ·
    delivery ₹0
  Rounding: each component half-up to paise; TOTAL = sum of rounded components.

The previously-reported defect: derivatives stamp duty was charged on the SELL
side and options used a 0.1% rate (correct: BUY side, 0.003%). These tests pin
the corrected side and rate — they are NOT derived from the old behaviour.
"""
import pytest

from alpha import paper


# ─────────────── equity ───────────────

def test_eq_intraday_sell_golden():
    # turnover 1,00,000 (100 × ₹1000), band 2024-10-01
    c = paper.charges("SELL", 100, 1000.0, "INTRADAY", "EQ", "2025-01-10")
    assert c["brokerage"] == pytest.approx(20.0)          # min(₹20, 0.03% × 1L = ₹30)
    assert c["stt"] == pytest.approx(25.0)                # 0.025% sell turnover
    assert c["stamp_duty"] == pytest.approx(0.0)          # stamp is BUY-side
    assert c["exchange_txn"] == pytest.approx(2.97)       # 0.00297% × 1L
    assert c["sebi_fees"] == pytest.approx(0.1)           # ₹10/crore
    assert c["ipft"] == pytest.approx(0.1)                # ₹10/crore
    assert c["gst"] == pytest.approx(4.17)                # 18% × (20 + 2.97 + 0.1 + 0.1)
    assert c["total"] == pytest.approx(52.34)             # sum of rounded components


def test_eq_intraday_buy_golden():
    c = paper.charges("BUY", 100, 1000.0, "INTRADAY", "EQ", "2025-01-10")
    assert c["brokerage"] == pytest.approx(20.0)
    assert c["stt"] == pytest.approx(0.0)                 # intraday STT is sell-only
    assert c["stamp_duty"] == pytest.approx(3.0)          # 0.003% BUY turnover
    assert c["total"] == pytest.approx(30.34)


def test_eq_delivery_buy_golden():
    c = paper.charges("BUY", 100, 1000.0, "DELIVERY", "EQ", "2025-01-10")
    assert c["brokerage"] == pytest.approx(0.0)
    assert c["stt"] == pytest.approx(100.0)               # 0.1% both sides
    assert c["stamp_duty"] == pytest.approx(15.0)         # 0.015% BUY turnover
    assert c["gst"] == pytest.approx(0.57)
    assert c["total"] == pytest.approx(118.74)


def test_eq_delivery_sell_stt_both_sides():
    c = paper.charges("SELL", 100, 1000.0, "DELIVERY", "EQ", "2025-01-10")
    assert c["stt"] == pytest.approx(100.0)               # delivery STT is both-sides
    assert c["stamp_duty"] == pytest.approx(0.0)          # stamp is BUY-side only


# ─────────────── futures ───────────────

def test_futures_sell_2026_band():
    """SELL pays STT (0.05% from 1 Apr 2026) but NO stamp duty (BUY-side only)."""
    c = paper.charges("SELL", 50, 2000.0, "INTRADAY", "FUT", "2026-05-01")
    assert c["schedule"]["effective_from"] == "2026-04-01"
    assert c["brokerage"] == pytest.approx(20.0)          # min(20, 0.03% × 1L = 30)
    assert c["stt"] == pytest.approx(50.0)                # 0.05% × 1L
    assert c["stamp_duty"] == pytest.approx(0.0)          # stamp is BUY-side
    assert c["exchange_txn"] == pytest.approx(1.83)       # 0.00183% × 1L
    assert c["total"] == pytest.approx(76.0)


def test_futures_buy_2026_band_pays_stamp_not_stt():
    """BUY pays stamp duty (0.002% BUY side) but NO STT — the corrected sides."""
    c = paper.charges("BUY", 50, 2000.0, "INTRADAY", "FUT", "2026-05-01")
    assert c["stt"] == pytest.approx(0.0)
    assert c["stamp_duty"] == pytest.approx(2.0)          # 0.002% × 1L, BUY side
    assert c["total"] == pytest.approx(28.0)


def test_futures_sell_before_2026_uses_2024_band():
    c = paper.charges("SELL", 50, 2000.0, "INTRADAY", "FUT", "2025-06-01")
    assert c["schedule"]["effective_from"] == "2024-10-01"
    assert c["stt"] == pytest.approx(20.0)                # 0.02% × 1L
    assert c["exchange_txn"] == pytest.approx(1.73)
    assert c["stamp_duty"] == pytest.approx(0.0)
    assert c["total"] == pytest.approx(45.88)             # 20+20+1.73+0.1+0.1+3.95+0


def test_futures_sell_pre_oct_2024_uses_historical_band():
    """Trades before 1 Oct 2024 use the historical STT (0.0125%) — the old code
    silently applied current rates to historical dates."""
    c = paper.charges("SELL", 50, 2000.0, "INTRADAY", "FUT", "2024-06-01")
    assert c["schedule"]["effective_from"] == "2020-07-01"
    assert c["stt"] == pytest.approx(12.5)                # 0.0125% × 1L
    assert c["exchange_txn"] == pytest.approx(1.9)        # 0.0019% × 1L


def test_futures_brokerage_is_min_flat_or_pct():
    """Futures brokerage = min(₹20, 0.03% of turnover) — the LOWER of the two.
    Small turnover pays the percentage; large turnover pays the ₹20 cap."""
    small = paper.charges("SELL", 10, 200.0, "INTRADAY", "FUT", "2026-05-01")
    assert small["brokerage"] == pytest.approx(0.6)       # 0.03% of ₹2,000 < ₹20
    large = paper.charges("SELL", 5000, 2000.0, "INTRADAY", "FUT", "2026-05-01")
    assert large["brokerage"] == pytest.approx(20.0)      # capped at ₹20


# ─────────────── options ───────────────

def test_options_sell_2026_premium_stt_no_stamp():
    """SELL: STT 0.15% of premium (Apr 2026), NO stamp duty (BUY-side only)."""
    c = paper.charges("SELL", 1000, 50.0, "INTRADAY", "OPT", "2026-05-01")
    assert c["brokerage"] == pytest.approx(20.0)          # options: flat ₹20
    assert c["stt"] == pytest.approx(75.0)                # 0.15% × ₹50,000 premium
    assert c["stamp_duty"] == pytest.approx(0.0)
    assert c["exchange_txn"] == pytest.approx(17.77)      # 0.03553% × ₹50,000 premium
    assert c["total"] == pytest.approx(119.69)


def test_options_buy_2026_stamp_rate_is_0_003_percent():
    """BUY: stamp duty 0.003% of premium — NOT the previously-coded 0.1% sell rate."""
    c = paper.charges("BUY", 1000, 50.0, "INTRADAY", "OPT", "2026-05-01")
    assert c["stt"] == pytest.approx(0.0)
    assert c["stamp_duty"] == pytest.approx(1.5)          # 0.003% × ₹50,000
    assert c["exchange_txn"] == pytest.approx(17.77)
    assert c["total"] == pytest.approx(46.19)


def test_options_stamp_rate_never_exceeds_0_003_pct():
    """Guard against regressing to the incorrect 0.1% options stamp rate."""
    c = paper.charges("BUY", 1, 100000.0, "INTRADAY", "OPT", "2026-05-01")
    assert c["stamp_duty"] == pytest.approx(3.0)          # 0.003% × ₹1,00,000


def test_options_sell_2024_band_stt_0_1_percent():
    c = paper.charges("SELL", 1000, 50.0, "INTRADAY", "OPT", "2025-06-01")
    assert c["schedule"]["effective_from"] == "2024-10-01"
    assert c["stt"] == pytest.approx(50.0)                # 0.1% × ₹50,000 premium


def test_exercised_option_stt_on_intrinsic_value():
    """Exercised long option: STT = 0.15% × INTRINSIC value (Apr 2026 band);
    no brokerage/txn/stamp/SEBI/IPFT is estimated for the settlement event."""
    c = paper.charges("BUY", 75, 500.0, "EXERCISE", "OPT", "2026-05-01")
    assert c["stt"] == pytest.approx(56.25)               # 0.15% × 75 × ₹500 intrinsic
    assert c["brokerage"] == pytest.approx(0.0)
    assert c["exchange_txn"] == pytest.approx(0.0)
    assert c["stamp_duty"] == pytest.approx(0.0)
    assert c["total"] == pytest.approx(56.25)


def test_exercised_option_2024_band_stt_0_125_percent():
    c = paper.charges("BUY", 75, 500.0, "EXERCISE", "OPT", "2025-06-01")
    assert c["stt"] == pytest.approx(46.875, abs=0.01)    # 0.125% × 37,500 (rounded to paise)


def test_exercise_rejected_for_non_option_segments():
    with pytest.raises(ValueError):
        paper.charges("BUY", 1, 100.0, "EXERCISE", "EQ", "2026-05-01")
    with pytest.raises(ValueError):
        paper.charges("BUY", 1, 100.0, "EXERCISE", "FUT", "2026-05-01")


# ─────────────── structural properties ───────────────

def test_charges_scale_linearly_with_turnover():
    a = paper.charges("SELL", 10, 1000.0, "INTRADAY", "EQ", "2025-01-10")
    b = paper.charges("SELL", 20, 1000.0, "INTRADAY", "EQ", "2025-01-10")
    assert b["stt"] == pytest.approx(2 * a["stt"])
    assert b["exchange_txn"] == pytest.approx(2 * a["exchange_txn"], abs=0.02)


def test_total_equals_sum_of_rounded_line_items():
    """The auditable rounding rule: total == Σ rounded components, exactly."""
    for args in (("SELL", 100, 1000.0, "INTRADAY", "EQ", "2025-01-10"),
                 ("BUY", 1000, 50.0, "INTRADAY", "OPT", "2026-05-01"),
                 ("SELL", 50, 2000.0, "INTRADAY", "FUT", "2026-05-01")):
        c = paper.charges(*args)
        s = (c["brokerage"] + c["stt"] + c["exchange_txn"] + c["sebi_fees"]
             + c["ipft"] + c["gst"] + c["stamp_duty"])
        assert c["total"] == pytest.approx(round(s, 2)), args


def test_line_items_carry_sources_and_sides():
    c = paper.charges("SELL", 100, 1000.0, "INTRADAY", "EQ", "2025-01-10")
    items = {i["charge"]: i for i in c["line_items"]}
    assert items["stt"]["applies"] == "SELL"
    assert items["stt"]["source"].startswith("http")
    assert items["stamp_duty"]["applies"] == "-"
    assert items["sebi_fees"]["source"]
    assert all(i.get("verified_at") == "2026-12-06" for i in items.values())


def test_invalid_segment_rejected():
    with pytest.raises(ValueError):
        paper.charges("BUY", 1, 100.0, "INTRADAY", "CRYPTO", "2025-01-10")


def test_invalid_product_rejected():
    with pytest.raises(ValueError):
        paper.charges("BUY", 1, 100.0, "SWING", "EQ", "2025-01-10")


def test_charges_are_effective_dated_not_universal():
    old = paper.charges("SELL", 50, 2000.0, "INTRADAY", "FUT", "2025-06-01")
    new = paper.charges("SELL", 50, 2000.0, "INTRADAY", "FUT", "2026-05-01")
    assert old["total"] != new["total"]
    assert new["stt"] > old["stt"]
