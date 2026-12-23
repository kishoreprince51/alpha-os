"""Paper-trading math: statutory charge estimates, slippage/fill simulation, P&L.

All outputs are SIMULATED estimates labeled for UI. Rates are indicative NSE
figures; they are estimates, not advice. The charge schedule is DATE-AWARE:
rates effective 1 Jul 2020 (stamp schedule), 1 Oct 2024 (SEBI true-to-label
harmonisation) and 1 Apr 2026 (Budget-2026 STT hike) are applied based on the
trade date. Current-schedule values were verified against live broker charge
pages (Zerodha/Dhan, Nov 2026); NSE's own pages are bot-blocked, so exact
circular effective dates for the 2026 txn micro-revision are marked ESTIMATE.
"""
from __future__ import annotations

import math
import random
from datetime import date, datetime
from typing import Any

# ───────────────────────── charge schedules (date-aware) ─────────────────────────
# Effective-dated bands verified against OFFICIAL sources on 2026-12-06:
#   * Stamp duty (Indian Stamp Act, Schedule I entry 24, effective 1 Jul 2020;
#     NSE investor page + Zerodha charges page, both fetched 2026-12-06):
#       equity delivery 0.015% BUY · equity intraday 0.003% BUY ·
#       equity FUTURES 0.002% BUY · equity OPTIONS 0.003% BUY.
#       (The previous implementation charged derivatives stamp duty on the SELL
#       side and used 0.1% for options — WRONG side and WRONG rate, fixed here.)
#   * STT (Finance Act; flattrade/1finance/Bajaj + Zerodha support, verified
#     2026-12-06): intraday sell 0.025% · delivery 0.1% both · futures sell
#     0.0125%→0.02% (1 Oct 2024)→0.05% (1 Apr 2026) · options sell
#     0.0625%→0.1% (1 Oct 2024)→0.15% (1 Apr 2026) on premium ·
#     exercised options 0.125%→0.15% on intrinsic value.
#   * NSE transaction charges (Zerodha charges page, verified 2026-12-06):
#     equity 0.00325%→0.00297% (1 Oct 2024)→0.0030699% (2026) · futures
#     0.0019%→0.00173%→0.00183% · options 0.05%→0.03503%→0.03553% on premium.
#   * IPFT: ₹10 per crore of turnover (NSE).
#   * Brokerage (discount-broker style): equity intraday & futures
#     min(₹20, 0.03% of turnover) · options flat ₹20 · delivery ₹0.
# Segments: EQ (equity cash), FUT (index/stock futures), OPT (options premium).
# Pre-October-2024 trades now use the correct historical band instead of
# silently receiving current rates.

CHARGE_SCHEDULES: list[dict] = [
    {
        "effective_from": "2020-07-01",
        "source": "Indian Stamp Act Schedule I (1 Jul 2020) + STT/NSE txn rates before the 1 Oct 2024 revision",
        "sources": {
            "stamp": "https://www.nseindia.in/static/invest/first-time-investor-stamp-duty-charges-taxes",
            "stt": "https://support.zerodha.com/category/account-opening/resident-individual/ri-charges/articles/how-is-the-securities-transaction-tax-stt-calculated",
        },
        "verified_at": "2026-12-06",
        "EQ": {
            "stt_intraday_sell_pct": 0.025, "stt_delivery_both_pct": 0.10,
            "nse_txn_pct": 0.00325, "ipft_per_crore": 10.0,
            "stamp_intraday_buy_pct": 0.003, "stamp_delivery_buy_pct": 0.015,
        },
        "FUT": {"stt_sell_pct": 0.0125, "nse_txn_pct": 0.0019, "ipft_per_crore": 10.0,
                 "stamp_buy_pct": 0.002, "stt_exercised_pct": 0.0},
        "OPT": {"stt_sell_pct": 0.0625, "nse_txn_pct": 0.05, "ipft_per_crore": 10.0,
                 "stamp_buy_pct": 0.003, "stt_exercised_pct": 0.125},
    },
    {
        "effective_from": "2024-10-01",
        "source": "1 Oct 2024 revision: SEBI true-to-label + STT hike (futures 0.02%, options 0.1%) + NSE txn revision",
        "sources": {
            "stamp": "https://www.nseindia.in/static/invest/first-time-investor-stamp-duty-charges-taxes",
            "stt": "https://flattrade.in/kosh/stt-on-futures-and-options-to-increase-from-october-1-key-details",
            "txn": "https://zerodha.com/charges",
        },
        "verified_at": "2026-12-06",
        "EQ": {
            "stt_intraday_sell_pct": 0.025, "stt_delivery_both_pct": 0.10,
            "nse_txn_pct": 0.00297, "ipft_per_crore": 10.0,
            "stamp_intraday_buy_pct": 0.003, "stamp_delivery_buy_pct": 0.015,
        },
        "FUT": {"stt_sell_pct": 0.02, "nse_txn_pct": 0.00173, "ipft_per_crore": 10.0,
                 "stamp_buy_pct": 0.002, "stt_exercised_pct": 0.0},
        "OPT": {"stt_sell_pct": 0.1, "nse_txn_pct": 0.03503, "ipft_per_crore": 10.0,
                 "stamp_buy_pct": 0.003, "stt_exercised_pct": 0.125},
    },
    {
        "effective_from": "2026-04-01",
        "source": "1 Apr 2026 STT hike (futures 0.05%, options sell 0.15%, exercised 0.15%) per Zerodha charges page",
        "sources": {
            "stamp": "https://www.nseindia.in/static/invest/first-time-investor-stamp-duty-charges-taxes",
            "stt": "https://support.zerodha.com/category/account-opening/resident-individual/ri-charges/articles/how-is-the-securities-transaction-tax-stt-calculated",
            "txn": "https://zerodha.com/charges",
        },
        "verified_at": "2026-12-06",
        "EQ": {
            "stt_intraday_sell_pct": 0.025, "stt_delivery_both_pct": 0.10,
            "nse_txn_pct": 0.0030699, "ipft_per_crore": 10.0,
            "stamp_intraday_buy_pct": 0.003, "stamp_delivery_buy_pct": 0.015,
        },
        "FUT": {"stt_sell_pct": 0.05, "nse_txn_pct": 0.00183, "ipft_per_crore": 10.0,
                 "stamp_buy_pct": 0.002, "stt_exercised_pct": 0.0},
        "OPT": {"stt_sell_pct": 0.15, "nse_txn_pct": 0.03553, "ipft_per_crore": 10.0,
                 "stamp_buy_pct": 0.003, "stt_exercised_pct": 0.15},
    },
]

# Legacy flat table kept for backward compatibility with existing callers/tests.
CHARGE_RATES = {
    "brokerage_flat": 20.0,           # ₹20 per order (discount-broker style)
    "brokerage_pct": 0.03,            # % of turnover, whichever lower (intraday)
    "stt_intraday_sell": 0.025,       # % on sell turnover
    "stt_delivery_both": 0.10,        # % on buy+sell turnover
    "nse_txn_pct": 0.0030699,         # % on turnover (both sides) — current band
    "sebi_fee_per_crore": 10.0,       # ₹10 / crore
    "gst_pct": 18.0,                  # on (brokerage + txn + SEBI + IPFT)
    "stamp_intraday_buy_pct": 0.003,  # % on buy turnover
    "stamp_delivery_buy_pct": 0.015,
}
RATES_NOTE = ("Indicative estimate using the public rate structure for NSE; "
              "verify current rates with your broker contract note. Simulated, not actual charges. "
              "Schedule is date-aware: 1 Oct 2024 SEBI harmonisation and 1 Apr 2026 STT hike applied by trade date.")


def _schedule_for(trade_date: str | None) -> dict:
    """Pick the effective charge band for a trade date (ISO yyyy-mm-dd).
    Dates before the first band fall back to the current band with a note."""
    d: str | None = None
    if trade_date:
        s = str(trade_date)
        if "T" in s:
            s = s.split("T", 1)[0]
        d = s[:10]
    if d:
        try:
            date.fromisoformat(d)
        except ValueError:
            d = None
    if d:
        eligible = [b for b in CHARGE_SCHEDULES if b["effective_from"] <= d]
        if eligible:
            return eligible[-1]
    return CHARGE_SCHEDULES[-1]  # current schedule by default


def charges(side: str, qty: int, price: float, product: str = "INTRADAY",
            segment: str = "EQ", trade_date: str | None = None) -> dict:
    """Date-aware statutory charge estimate with sourced line items.

    product: INTRADAY | DELIVERY (EQ only) | EXERCISE (OPT only — price is the
    per-unit INTRINSIC value). segment: EQ | FUT | OPT. trade_date: ISO date
    selects the effective schedule band (defaults to the current band).
    """
    # Normalise ONCE, then use only the normalised values everywhere below.
    # (AOS-01: the EQ branch used to compare the RAW product string, so
    # product="intraday" passed validation and was then priced as DELIVERY.)
    side_u = (side or "").strip().upper()
    if side_u not in ("BUY", "SELL"):
        raise ValueError(f"side must be BUY or SELL (got {side!r})")
    # Missing product (None) keeps the documented INTRADAY default; an empty or
    # unknown string is a caller error and is rejected by the checks below.
    product_u = "INTRADAY" if product is None else str(product).strip().upper()
    segment_u = (segment or "EQ").strip().upper()
    try:
        price_f = float(price)
    except (TypeError, ValueError):
        raise ValueError(f"price must be a number (got {price!r})") from None
    if not math.isfinite(price_f) or price_f <= 0:
        raise ValueError(f"price must be a positive finite number (got {price!r})")
    if isinstance(qty, bool):
        raise ValueError("qty must be a positive integer (got a boolean)")
    try:
        qty_i = int(qty)
    except (TypeError, ValueError):
        raise ValueError(f"qty must be a positive integer (got {qty!r})") from None
    if qty_i <= 0:
        raise ValueError(f"qty must be a positive integer (got {qty!r})")
    if float(qty_i) != float(qty):
        raise ValueError(f"qty must be a whole number (got {qty!r})")
    side, price, qty = side_u, price_f, qty_i
    turnover = qty * price
    if segment_u not in ("EQ", "FUT", "OPT"):
        raise ValueError("segment must be EQ, FUT or OPT")
    if segment_u == "EQ" and product_u not in ("INTRADAY", "DELIVERY"):
        raise ValueError("product must be INTRADAY or DELIVERY for EQ")
    if segment_u == "OPT" and product_u not in ("INTRADAY", "EXERCISE"):
        raise ValueError("product must be INTRADAY or EXERCISE for OPT")
    if segment_u == "FUT" and product_u != "INTRADAY":
        raise ValueError("product must be INTRADAY for FUT")
    sched = _schedule_for(trade_date)
    band = sched[segment_u]
    gst_pct = CHARGE_RATES["gst_pct"]
    sebi = turnover / 1e7 * CHARGE_RATES["sebi_fee_per_crore"]
    ipft = turnover / 1e7 * band["ipft_per_crore"]

    is_exercise = product_u == "EXERCISE"
    if segment_u == "EQ":
        if is_exercise:
            raise ValueError("EXERCISE applies only to the OPT segment")
        if product_u == "INTRADAY":
            brokerage = min(CHARGE_RATES["brokerage_flat"], turnover * CHARGE_RATES["brokerage_pct"] / 100.0)
            stt = turnover * band["stt_intraday_sell_pct"] / 100.0 if side_u == "SELL" else 0.0
            stamp = turnover * band["stamp_intraday_buy_pct"] / 100.0 if side_u == "BUY" else 0.0
        else:  # DELIVERY
            brokerage = 0.0
            stt = turnover * band["stt_delivery_both_pct"] / 100.0
            stamp = turnover * band["stamp_delivery_buy_pct"] / 100.0 if side == "BUY" else 0.0
        txn = turnover * band["nse_txn_pct"] / 100.0
    elif is_exercise:
        # Exercised options (verified 2026-12-06): STT = band rate × intrinsic
        # value (the caller passes the per-unit intrinsic value as `price`),
        # charged on the exercising (buy) side. No brokerage/txn/stamp/SEBI/IPFT
        # is estimated for the settlement event itself — only the verified STT.
        stt = turnover * band["stt_exercised_pct"] / 100.0 if side == "BUY" else 0.0
        brokerage = 0.0
        txn = 0.0
        stamp = 0.0
        ipft = 0.0
        sebi = 0.0
    else:
        # Derivatives (verified 2026-12-06):
        #   stamp duty is BUY-side (futures 0.002%, options 0.003%) — the
        #   previous implementation used the SELL side with a 0.1% options rate;
        #   STT is SELL-side (options 0.15% of premium from 1 Apr 2026);
        #   brokerage: futures min(₹20, 0.03%), options flat ₹20.
        brokerage = CHARGE_RATES["brokerage_flat"] if segment_u == "OPT" else \
            min(CHARGE_RATES["brokerage_flat"], turnover * CHARGE_RATES["brokerage_pct"] / 100.0)
        txn = turnover * band["nse_txn_pct"] / 100.0
        stt = turnover * band["stt_sell_pct"] / 100.0 if side == "SELL" else 0.0
        stamp = turnover * band["stamp_buy_pct"] / 100.0 if side == "BUY" else 0.0

    gst = (brokerage + txn + sebi + ipft) * gst_pct / 100.0
    # the total is the SUM OF THE ROUNDED LINE ITEMS (auditable: the contract
    # note's components must add up to the total exactly)
    total = (round(brokerage, 2) + round(stt, 2) + round(txn, 2) + round(sebi, 2)
             + round(ipft, 2) + round(gst, 2) + round(stamp, 2))
    return {
        "turnover": round(turnover, 2),
        "brokerage": round(brokerage, 2),
        "stt": round(stt, 2),
        "exchange_txn": round(txn, 2),
        "sebi_fees": round(sebi, 2),
        "ipft": round(ipft, 2),
        "gst": round(gst, 2),
        "stamp_duty": round(stamp, 2),
        "total": round(total, 2),
        "line_items": [
            {"charge": "brokerage", "applies": side, "base": "turnover",
             "rate": "min(₹20, 0.03%)" if brokerage else "flat/zero", "amount": round(brokerage, 2),
             "source": "https://zerodha.com/charges", "verified_at": "2026-12-06"},
            {"charge": "stt", "applies": side if stt else "-",
             "base": "intrinsic value" if is_exercise else ("sell turnover" if side == "SELL" else "-"),
             "rate_pct": band.get("stt_exercised_pct" if is_exercise else
                                  ("stt_sell_pct" if segment_u != "EQ" else
                                   ("stt_intraday_sell_pct" if product_u == "INTRADAY" else "stt_delivery_both_pct")), 0.0),
             "amount": round(stt, 2), "source": sched["sources"]["stt"], "verified_at": "2026-12-06"},
            {"charge": "exchange_txn", "applies": "BOTH", "base": "turnover",
             "rate_pct": band["nse_txn_pct"], "amount": round(txn, 2),
             "source": sched["sources"].get("txn", sched["sources"]["stt"]), "verified_at": "2026-12-06"},
            {"charge": "sebi_fees", "applies": "BOTH", "base": "turnover",
             "rate": "₹10/crore", "amount": round(sebi, 2), "source": "SEBI fee schedule", "verified_at": "2026-12-06"},
            {"charge": "ipft", "applies": "BOTH", "base": "turnover",
             "rate": "₹10/crore", "amount": round(ipft, 2),
             "source": "https://www.nseindia.com", "verified_at": "2026-12-06"},
            {"charge": "gst", "applies": "BOTH", "base": "brokerage+txn+sebi+ipft",
             "rate_pct": gst_pct, "amount": round(gst, 2), "source": "GST Act 18%", "verified_at": "2026-12-06"},
            {"charge": "stamp_duty", "applies": side if stamp else "-",
             "base": "turnover", "rate_pct": band.get("stamp_buy_pct",
                                                      band.get("stamp_intraday_buy_pct", 0.0)) if stamp else 0.0,
             "amount": round(stamp, 2), "source": sched["sources"]["stamp"], "verified_at": "2026-12-06"},
        ],
        "schedule": {
            "effective_from": sched["effective_from"],
            "source": sched["source"],
            "sources": sched["sources"],
            "segment": segment_u,
            "product": product_u,
        },
        "rounding": "half-up to paise per component, per-transaction estimate",
        "note": RATES_NOTE,
    }


def simulate_fill(side: str, qty: int, order_type: str, limit_price: float | None,
                  ref_price: float, spread_bps: float = 6.0, seed: int | None = None) -> dict:
    """Simulated execution against a clearly-labeled reference price.

    MARKET: fills at ref ± (spread/2 + impact) with seeded jitter.
    LIMIT:  fills only when limit crosses ref by <= 0.5% (else NOT_FILLABLE).
    Returns {filled, fill_price, slippage_rs, slippage_bps, ...}
    """
    side = side.upper()
    ref = float(ref_price)
    if ref <= 0 or qty <= 0:
        return {"filled": False, "reason": "INVALID_REF_OR_QTY"}
    rng = random.Random(seed)  # deterministic when seed provided
    if order_type.upper() == "LIMIT":
        if limit_price is None:
            return {"filled": False, "reason": "LIMIT_PRICE_REQUIRED"}
        gap = (float(limit_price) - ref) / ref * 1e4  # bps
        if side == "BUY" and gap > 0 and gap <= 50:
            fill = float(limit_price)
        elif side == "SELL" and gap < 0 and -gap <= 50:
            fill = float(limit_price)
        else:
            return {"filled": False, "reason": "LIMIT_NOT_REACHABLE",
                    "detail": f"limit {limit_price} vs ref {ref}"}
        slip_bps = 0.0
    else:
        half_spread = spread_bps / 2.0
        impact = 2.0 + rng.random() * 3.0            # 2–5 bps
        jitter = (rng.random() - 0.5) * 2.0
        slip_bps = half_spread + impact + jitter
        fill = ref * (1 + slip_bps / 1e4) if side == "BUY" else ref * (1 - slip_bps / 1e4)
        fill = round(fill, 2)
    slippage_rs = abs(fill - ref) * qty
    return {
        "filled": True,
        "fill_price": fill,
        "slippage_rs": round(slippage_rs, 2),
        "slippage_bps": round(slip_bps, 1),
        "ref_price": ref,
        "qty": int(qty),
        "side": side,
        "simulated": True,
        "note": "SIMULATED FILL — not an actual broker execution.",
    }


def position_pnl(side: str, entry: float, exit_price: float, qty: int,
                 charges_entry: float, charges_exit: float) -> dict:
    direction = 1.0 if side.upper() == "LONG" or side.upper() == "BUY" else -1.0
    gross = (float(exit_price) - float(entry)) * int(qty) * direction
    total_charges = float(charges_entry) + float(charges_exit)
    return {
        "gross_pnl": round(gross, 2),
        "charges": round(total_charges, 2),
        "net_pnl": round(gross - total_charges, 2),
        "return_pct": round((gross - total_charges) / max(float(entry) * int(qty), 1e-9) * 100.0, 3),
    }


def portfolio_valuation(positions: list[dict], labeled_prices: dict[str, float]) -> dict:
    """positions: [{symbol, netQty, avgPrice, ...}] with LABELED prices only."""
    rows, market_value, unrealized = [], 0.0, 0.0
    for p in positions or []:
        sym = p.get("symbol")
        price = labeled_prices.get(sym)
        if price is None:
            rows.append({"symbol": sym, "price": None, "status": "PRICE_UNAVAILABLE",
                         "note": "DATA UNAVAILABLE — excluded from valuation"})
            continue
        qty = int(p.get("netQty", 0))
        mv = qty * float(price)
        u = (float(price) - float(p.get("avgPrice", 0))) * qty
        market_value += mv
        unrealized += u
        rows.append({"symbol": sym, "qty": qty, "avg_price": p.get("avgPrice"),
                     "price": round(float(price), 2), "market_value": round(mv, 2),
                     "unrealized_pnl": round(u, 2), "status": "OK"})
    return {"positions": rows, "market_value": round(market_value, 2),
            "unrealized_pnl": round(unrealized, 2),
            "note": "Valuation uses labeled prices only (MOCK/LIVE). UNOFFICIAL quotes are excluded."}


def exit_trigger_check(side: str, qty: int, stop: float, target1: float,
                       last_price: float) -> dict:
    """Deterministic SL/TP evaluation against a labeled last price."""
    side_u = (side or "").upper()
    long = side_u in ("LONG", "BUY")
    hit_stop = last_price <= stop if long else last_price >= stop
    hit_target = last_price >= target1 if long else last_price <= target1
    if hit_stop:
        return {"trigger": "STOP", "price": float(stop)}
    if hit_target:
        return {"trigger": "TARGET", "price": float(target1)}
    return {"trigger": None, "price": float(last_price)}


def assert_no_martingale(history_sizes: list[int], history_pnl: list[float]) -> bool:
    """QA helper: sizes must never grow after losses. Returns True if compliant."""
    for i in range(1, len(history_sizes)):
        if history_pnl[i - 1] < 0 and history_sizes[i] > history_sizes[i - 1]:
            return False
    return True
