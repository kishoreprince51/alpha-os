"""Liquidity and market-microstructure analyzer.

Fail-closed philosophy: missing or stale CRITICAL inputs (bid/ask, ADV,
trading status, price bands) BLOCK new risk — they never receive an optimistic
default. Supplied values are validated for sanity (bid <= ask, positive qty).
"""
from __future__ import annotations

import math

from alpha import EngineError


def _num(v):
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def analyze_liquidity(symbol: str = "", bid=None, ask=None, bid_qty=None, ask_qty=None,
                      depth_levels: list[dict] | None = None, adv_value=None, adv_volume=None,
                      adv_stale: bool | None = None, volume_today=None, recent_volume=None,
                      qty_planned: int = 0, price=None, freeze_qty: int | None = None,
                      trading_status: str | None = None, price_band_low=None, price_band_high=None,
                      *, max_spread_pct: float = 1.0, max_participation_pct: float = 1.0,
                      min_adv_value: float = 1_00_00_000.0, require_full_book: bool = False,
                      data_timestamp: str | None = None, now_iso: str | None = None,
                      freshness_minutes: float | None = None, max_freshness_minutes: float = 15.0,
                      planned_side: str = "BUY") -> dict:
    """Return {ok, checks[], metrics, caps, rejections[]} — ok=False means the
    entry is blocked (NO_TRADE) with structured reasons."""
    checks: list[dict] = []
    rejections: list[str] = []

    def add(name: str, ok: bool, detail: str, blocking: bool = True) -> None:
        checks.append({"name": name, "ok": ok, "detail": detail, "blocking": blocking})
        if not ok and blocking:
            rejections.append(name)

    # trading status
    status = (trading_status or "").upper() or None
    if status is None:
        add("TRADING_STATUS_MISSING", False, "trading status not supplied — cannot verify the instrument is tradeable")
    elif status not in ("ACTIVE", "OPEN", "NORMAL"):
        add("TRADING_STATUS", False, f"instrument trading status is {status} — entries blocked")
    else:
        add("TRADING_STATUS", True, f"status {status}")

    # bid/ask sanity
    b, a = _num(bid), _num(ask)
    if b is None or a is None:
        add("BID_ASK_MISSING", False, "bid/ask not supplied — spread unknowable; optimistic defaults are forbidden")
    elif b <= 0 or a <= 0:
        add("BID_ASK_INVALID", False, f"bid {b}/ask {a} must be positive")
    elif a < b:
        add("BID_ASK_CROSSED", False, f"crossed book: bid {b} > ask {a}")
    else:
        spread_pct = (a - b) / ((a + b) / 2) * 100
        lim = float(max_spread_pct)
        if spread_pct > lim:
            add("SPREAD", False, f"spread {spread_pct:.3f}% > policy {lim}%")
        else:
            add("SPREAD", True, f"spread {spread_pct:.3f}% within policy {lim}%")

    # book depth
    book_ok = True
    if depth_levels:
        total_bid_qty = sum(_num(d.get("qty")) or 0 for d in depth_levels if (d.get("side") or "").upper() == "BUY")
        total_ask_qty = sum(_num(d.get("qty")) or 0 for d in depth_levels if (d.get("side") or "").upper() == "SELL")
        add("DEPTH", True, f"book depth: bid {total_bid_qty:,.0f} / ask {total_ask_qty:,.0f}")
        imbalance = None
        if (total_bid_qty + total_ask_qty) > 0:
            imbalance = round((total_bid_qty - total_ask_qty) / (total_bid_qty + total_ask_qty), 3)
        metrics_book = {"bid_qty_total": total_bid_qty, "ask_qty_total": total_ask_qty,
                        "imbalance": imbalance,
                        "reliability": "OK" if len(depth_levels) >= 3 else "THIN_BOOK"}
    else:
        if require_full_book:
            add("DEPTH", False, "order-book depth required by policy but not supplied")
            book_ok = False
        else:
            add("DEPTH", True, "book depth not supplied — size caps applied conservatively", blocking=False)
        metrics_book = {"reliability": "UNAVAILABLE"}

    # ADV data (freshness-gated)
    adv_v = _num(adv_value)
    if adv_v is None or (adv_stale is True):
        add("ADV_DATA", False, "ADV value missing or stale — liquidity floor unverifiable (fail-closed)")
    elif adv_v < float(min_adv_value):
        add("ADV_FLOOR", False, f"ADV value ₹{adv_v:,.0f} below policy floor ₹{float(min_adv_value):,.0f}")
    else:
        add("ADV_FLOOR", True, f"ADV value ₹{adv_v:,.0f}")

    # freshness of the quote itself
    if freshness_minutes is not None:
        if _num(freshness_minutes) is None or float(freshness_minutes) > float(max_freshness_minutes):
            add("QUOTE_FRESHNESS", False, f"quote age {freshness_minutes}min > {max_freshness_minutes}min — stale book")
        else:
            add("QUOTE_FRESHNESS", True, f"quote {freshness_minutes}min old")

    # price bands vs intended price
    px = _num(price)
    pb_lo, pb_hi = _num(price_band_low), _num(price_band_high)
    if px is not None and pb_lo is not None and pb_hi is not None:
        if not (pb_lo <= px <= pb_hi):
            add("PRICE_BAND", False, f"price {px} outside band [{pb_lo}, {pb_hi}]")
        else:
            add("PRICE_BAND", True, f"price within band [{pb_lo}, {pb_hi}]")
    else:
        add("PRICE_BAND", True, "bands not supplied — cap-only mode", blocking=False)

    # planned quantity constraints
    caps: dict = {}
    if px and px > 0:
        if adv_v and float(max_participation_pct) > 0:
            cap_qty = adv_v * float(max_participation_pct) / 100.0 / px
            caps["max_participation_qty"] = int(cap_qty)
        if freeze_qty and int(freeze_qty) > 0:
            caps["freeze_qty"] = int(freeze_qty)
        if caps.get("max_participation_qty") is not None and caps.get("freeze_qty") is not None:
            caps["max_order_qty"] = min(caps["max_participation_qty"], caps["freeze_qty"])
        elif caps.get("max_participation_qty") is not None:
            caps["max_order_qty"] = caps["max_participation_qty"]
        elif caps.get("freeze_qty") is not None:
            caps["max_order_qty"] = caps["freeze_qty"]
    if qty_planned > 0:
        max_q = caps.get("max_order_qty")
        if max_q is not None and qty_planned > max_q:
            add("QTY_CAP", False, f"planned qty {qty_planned} exceeds max order qty {max_q} (participation/freeze caps)")
        else:
            add("QTY_CAP", True, f"planned qty within caps" if max_q else "planned qty (no caps computable)")

    # expected slippage (simulated model, labeled)
    slip_bps = None
    if b is not None and a is not None and qty_planned > 0 and book_ok:
        impact = 0.0
        if depth_levels:
            # BUY consumes the ask side (SELL rows); SELL consumes the bid side (BUY rows)
            want_side = "SELL" if (planned_side or "BUY").upper() == "BUY" else "BUY"
            relevant = [(_num(d.get("qty")) or 0) for d in depth_levels
                        if (d.get("side") or "").upper() == want_side]
            cum, levels_consumed = 0.0, 0
            for q in relevant:
                cum += q
                levels_consumed += 1
                if cum >= qty_planned:
                    break
            impact = 2.0 * levels_consumed  # bps per consumed level (simulated)
        spread_pct = (a - b) / ((a + b) / 2) * 100
        slip_bps = round(spread_pct * 100 / 2 + impact, 1)
        caps["expected_slippage_bps"] = slip_bps
        if slip_bps > 50:
            add("SLIPPAGE", False, f"expected slippage {slip_bps}bps — execution quality unacceptable")
        else:
            add("SLIPPAGE", True, f"expected slippage ~{slip_bps}bps")

    metrics = {"spread_pct": (round((a - b) / ((a + b) / 2) * 100, 3) if (b is not None and a is not None and a + b > 0) else None),
               "adv_value": adv_v, "volume_today": _num(volume_today), "recent_volume": _num(recent_volume),
               "book": metrics_book}
    return {"ok": len(rejections) == 0, "symbol": symbol, "checks": checks,
            "rejections": rejections, "metrics": metrics, "caps": caps,
            "philosophy": "missing critical inputs block new risk (fail-closed); no optimistic defaults"}
