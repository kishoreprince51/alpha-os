"""AOS-01 regression tests: product/side normalisation in charges().

Before the fix, `product="intraday"` passed validation but the EQ branch
compared the RAW string, so the order was priced as DELIVERY (no brokerage,
wrong STT side).
"""
from __future__ import annotations

import pytest

from alpha.paper import CHARGE_RATES, charges


def test_intraday_casing_variants_are_identical():
    results = [charges("BUY", 100, 250.0, p) for p in ("intraday", "INTRADAY", "InTrAdAy", "  IntraDay ")]
    first = results[0]
    for other in results[1:]:
        assert other == first
    # INTRADAY must charge brokerage and charge STT on the SELL side only.
    assert first["brokerage"] > 0
    assert first["stt"] == 0.0
    assert first["schedule"]["product"] == "INTRADAY"


def test_delivery_is_priced_as_delivery_regardless_of_case():
    for product in ("DELIVERY", "delivery", "DeLiVeRy"):
        buy = charges("BUY", 100, 250.0, product)
        assert buy["brokerage"] == 0.0
        assert buy["stt"] > 0.0            # delivery STT applies on both sides
        assert buy["stamp_duty"] > 0.0     # stamp duty is buy-side
        assert buy["schedule"]["product"] == "DELIVERY"
        sell = charges("SELL", 100, 250.0, product)
        assert sell["stt"] == buy["stt"]
        assert sell["stamp_duty"] == 0.0


def test_intraday_and_delivery_differ_on_the_same_trade():
    intraday = charges("BUY", 100, 250.0, "INTRADAY")
    delivery = charges("BUY", 100, 250.0, "DELIVERY")
    assert intraday["total"] != delivery["total"]
    assert intraday["brokerage"] != delivery["brokerage"]


def test_sell_side_charges():
    sell = charges("SELL", 100, 250.0, "INTRADAY")
    assert sell["stt"] > 0.0
    assert sell["stamp_duty"] == 0.0
    buy = charges("BUY", 100, 250.0, "INTRADAY")
    assert buy["stt"] == 0.0
    assert buy["stamp_duty"] > 0.0


@pytest.mark.parametrize("side", ["HOLD", "", "buyy", None, "B", "SELLS"])
def test_invalid_side_is_rejected(side):
    with pytest.raises(ValueError):
        charges(side, 100, 250.0, "INTRADAY")


@pytest.mark.parametrize("product", ["FOO", "MTF", "CNC", "", None, "DELIVERI"])
def test_invalid_product_is_rejected(product):
    # None falls back to the documented INTRADAY default; everything else is refused.
    if product is None:
        assert charges("BUY", 100, 250.0, None)["schedule"]["product"] == "INTRADAY"
        return
    with pytest.raises(ValueError):
        charges("BUY", 100, 250.0, product)


@pytest.mark.parametrize("qty", [0, -1, -100, True, "abc", 1.5])
def test_invalid_quantity_is_rejected(qty):
    with pytest.raises(ValueError):
        charges("BUY", qty, 250.0, "INTRADAY")


@pytest.mark.parametrize("price", [0, -5.0, float("nan"), float("inf"), "abc"])
def test_invalid_price_is_rejected(price):
    with pytest.raises(ValueError):
        charges("BUY", 100, price, "INTRADAY")


def test_rounding_is_paise_and_total_sums_line_items():
    result = charges("SELL", 137, 1234.56, "DELIVERY")
    for key in ("turnover", "brokerage", "stt", "exchange_txn", "sebi_fees", "ipft", "gst", "stamp_duty", "total"):
        value = result[key]
        assert value == round(value, 2), f"{key} is not rounded to paise"
    components = (result["brokerage"] + result["stt"] + result["exchange_txn"] + result["sebi_fees"]
                  + result["ipft"] + result["gst"] + result["stamp_duty"])
    assert result["total"] == round(components, 2)


def test_intraday_brokerage_is_capped():
    # min(flat 20, 0.03% of turnover): small ticket -> 0.03%, large -> flat cap
    small = charges("BUY", 1, 100.0, "INTRADAY")["brokerage"]
    large = charges("BUY", 100000, 100.0, "INTRADAY")["brokerage"]
    assert small == round(100.0 * CHARGE_RATES["brokerage_pct"] / 100.0, 2)
    assert large == CHARGE_RATES["brokerage_flat"]
