"""Advanced paper-order simulation: pending order triggers, gap-through-stop,
trailing stops, partial fills, spread model.

Deterministic: seeded randomness only, no clocks, no I/O. Every output is
labeled SIMULATED. The TS-side lifecycle engine (src/lib/paper-orders.ts)
calls these via `order.*` CLI commands — this module never touches a broker
or the network and never fabricates a fill: a pending order fills ONLY when
the supplied reference data (OHLC bar / labeled LTP) genuinely crosses the
trigger.
"""
from __future__ import annotations

import random
from typing import Any

# Order types supported by the paper lifecycle engine.
ORDER_TYPES = {"MARKET", "LIMIT", "SL", "SL_M", "TARGET", "TRAILING_SL"}
VALIDITIES = {"DAY", "GTC"}


def spread_bps_for(price: float, liquidity_tier: str = "NORMAL") -> float:
    """Simulated bid/ask spread in bps by liquidity tier.

    Tiers: LIQUID (Nifty heavyweights) 4bps, NORMAL 6bps, ILLIQUID 15bps,
    THIN 30bps. Purely a simulation parameter — no real order book is used.
    """
    tiers = {"LIQUID": 4.0, "NORMAL": 6.0, "ILLIQUID": 15.0, "THIN": 30.0}
    return tiers.get((liquidity_tier or "NORMAL").upper(), 6.0)


def market_fill(side: str, qty: int, ref_price: float, spread_bps: float = 6.0,
                seed: int | None = None, qty_total_market: int | None = None) -> dict:
    """MARKET order fill with spread + impact + optional partial fill.

    Partial fills: when the reference bar carries volume and the order is
    large relative to a plausible slice of it (participation cap 10% of the
    supplied volume), the order fills in slices. The caller supplies
    qty_total_market as the traded volume for the minute/bar.
    """
    side = (side or "").upper()
    ref = float(ref_price)
    if ref <= 0 or qty <= 0:
        return {"filled": False, "reason": "INVALID_REF_OR_QTY"}
    rng = random.Random(seed)
    half = spread_bps / 2.0
    impact = 2.0 + rng.random() * 3.0
    jitter = (rng.random() - 0.5) * 2.0
    slip = half + impact + jitter
    price = ref * (1 + slip / 1e4) if side == "BUY" else ref * (1 - slip / 1e4)

    fills = []
    remaining = int(qty)
    # participation-cap partial fill simulation (deterministic slices)
    if qty_total_market and qty_total_market > 0 and qty > qty_total_market * 0.10:
        slice_qty = max(1, int(qty_total_market * 0.10))
        while remaining > 0:
            take = min(slice_qty, remaining)
            j = (rng.random() - 0.5) * 1.5
            p = price * (1 + (j if side == "BUY" else -j) / 1e4)
            fills.append({"qty": take, "price": round(p, 2)})
            remaining -= take
    else:
        fills.append({"qty": int(qty), "price": round(price, 2)})
        remaining = 0

    filled_qty = sum(f["qty"] for f in fills)
    avg = sum(f["qty"] * f["price"] for f in fills) / max(1, filled_qty)
    out = {
        "filled": True,
        "partial": len(fills) > 1,
        "fill_price": round(avg, 2),
        "filled_qty": filled_qty,
        "remaining_qty": remaining,
        "fills": fills,
        "slippage_bps": round(slip, 1),
        "slippage_rs": round(abs(avg - ref) * filled_qty, 2),
        "ref_price": ref,
        "spread_bps": spread_bps,
        "side": side,
        "simulated": True,
        "note": "SIMULATED FILL — not an actual broker execution.",
    }
    if remaining > 0:
        out["status"] = "PARTIAL"
    return out


def check_pending_order(order: dict, ref: dict, seed: int | None = None) -> dict:
    """Evaluate ONE pending order against a reference bar/tick.

    order: {side BUY|SELL, order_type LIMIT|SL|SL_M|TARGET, qty,
            limit_price?, trigger_price?}
    ref:   {ltp, open?, high?, low?, close?, volume?, ts?}

    Rules (deterministic):
      LIMIT BUY  fills at min(limit, ltp) when ltp <= limit (priceable).
      LIMIT SELL fills at max(limit, ltp) when ltp >= limit.
      SL (stop-loss-limit) for a LONG: trigger when ltp/high <= trigger;
        fills between trigger and limit if the limit band is available in the
        bar, else NOT_FILLABLE (protective band honoured — no fictitious
        fills below the limit).
      SL_M (stop-loss-market): fills at trigger minus slippage; on a gap
        through the stop (bar open below trigger for a long) fills at the
        OPEN — the honest gap-through-stop simulation.
      TARGET for a LONG: trigger when high >= trigger, fills at trigger
        (limit-style exit) — gap-up opens fill at open (better price).
    Returns {triggered, filled, fill_price, reason, detail...}.
    """
    side = (order.get("side") or "").upper()
    otype = (order.get("order_type") or "").upper()
    qty = int(order.get("qty") or 0)
    if side not in ("BUY", "SELL"):
        return {"triggered": False, "filled": False, "reason": "BAD_SIDE"}
    if otype not in ("LIMIT", "SL", "SL_M", "TARGET"):
        return {"triggered": False, "filled": False, "reason": "UNSUPPORTED_PENDING_TYPE"}
    ltp = ref.get("ltp")
    if not ltp or float(ltp) <= 0:
        return {"triggered": False, "filled": False, "reason": "NO_LABELED_LTP"}
    ltp = float(ltp)
    bar_open = ref.get("open")
    bar_high = ref.get("high")
    bar_low = ref.get("low")
    rng = random.Random(seed)
    slip_bps = 2.0 + rng.random() * 3.0  # 2–5bps market slippage on SL-M

    long = side == "BUY"  # BUY pending = entry for long OR exit-cover for short
    # Trigger-direction convention (NSE style, validated in tests):
    #   SL / SL_M : BUY trigger sits ABOVE the price (protects shorts, or
    #               breakout entries) and fires when price RISES to it;
    #               SELL trigger sits BELOW (protects longs) and fires when
    #               price FALLS to it. Gap-through-stop fills at the OPEN.
    #   TARGET    : profit-taking exit — BUY target sits BELOW (covers shorts
    #               at a lower price), SELL target sits ABOVE (books long
    #               profits). Gap fills at the OPEN when it is BETTER.
    trigger = order.get("trigger_price")
    limit = order.get("limit_price")

    if otype == "LIMIT":
        if not limit:
            return {"triggered": False, "filled": False, "reason": "LIMIT_PRICE_REQUIRED"}
        limit = float(limit)
        if long and ltp <= limit:
            px = min(limit, ltp)
            return {"triggered": True, "filled": True, "fill_price": round(px, 2),
                    "reason": "LIMIT_REACHED", "simulated": True}
        if not long and ltp >= limit:
            px = max(limit, ltp)
            return {"triggered": True, "filled": True, "fill_price": round(px, 2),
                    "reason": "LIMIT_REACHED", "simulated": True}
        return {"triggered": False, "filled": False, "reason": "WAITING",
                "detail": f"ltp {ltp} vs limit {limit}"}

    if otype in ("SL", "SL_M"):
        if not trigger:
            return {"triggered": False, "filled": False, "reason": "TRIGGER_PRICE_REQUIRED"}
        trigger = float(trigger)
        hit = (ltp >= trigger) if long else (ltp <= trigger)
        if bar_high is not None and long and float(bar_high) >= trigger:
            hit = True
        if bar_low is not None and not long and float(bar_low) <= trigger:
            hit = True
        if not hit:
            return {"triggered": False, "filled": False, "reason": "WAITING"}
        # fill price: the WORST honest outcome of (bar open gapped through the
        # trigger) vs (current labeled market) — never better than the market.
        # Gap attribution only applies to orders that RESTED across the bar
        # open (ref.gap_eligible — the caller compares placedAt vs bar time);
        # an order placed mid-session fills at the current market, because
        # this morning's open is not an executable price for it.
        open_beyond = None
        if bar_open is not None:
            open_beyond = (float(bar_open) >= trigger) if long else (float(bar_open) <= trigger)
        gap_eligible = bool(ref.get("gap_eligible"))
        if otype == "SL_M":
            mkt = trigger * (1 + slip_bps / 1e4) if long else trigger * (1 - slip_bps / 1e4)
            px = max(mkt, ltp) if long else min(mkt, ltp)
            reason = "STOP_TRIGGERED"
            if open_beyond and gap_eligible:
                gap_px = max(float(bar_open), ltp) if long else min(float(bar_open), ltp)
                # only a gap that is genuinely WORSE than the current market
                # changes the fill (overnight gap scenario); otherwise the
                # order is simply marketable at the current price
                worse = gap_px > ltp if long else gap_px < ltp
                if worse:
                    px = gap_px
                    reason = "GAP_THROUGH_STOP"
                    return {"triggered": True, "filled": True, "fill_price": round(px, 2),
                            "reason": reason,
                            "detail": f"bar OPENED beyond trigger {trigger}; filled at open (honest gap fill)",
                            "gap_bps": round(abs(px - trigger) / trigger * 1e4, 1),
                            "simulated": True}
            return {"triggered": True, "filled": True, "fill_price": round(px, 2),
                    "reason": reason, "slippage_bps": round(slip_bps, 1), "simulated": True}
        # SL with limit band (BUY: band [trigger, limit]; SELL: band [limit, trigger])
        if not limit:
            return {"triggered": True, "filled": False, "reason": "SL_LIMIT_PRICE_REQUIRED"}
        limit = float(limit)
        band_lo, band_hi = (trigger, limit) if long else (limit, trigger)
        if band_lo > band_hi:
            return {"triggered": True, "filled": False, "reason": "SL_LIMIT_INVALID_BAND"}
        # fill at the worst honest price inside the band that the bar allows
        px = ltp
        if long and px > band_hi:
            if bar_low is not None and band_lo <= float(bar_low) <= band_hi:
                px = float(bar_low)
            else:
                return {"triggered": True, "filled": False, "reason": "SL_LIMIT_NOT_FILLABLE",
                        "detail": f"price rose outside protective band [{band_lo},{band_hi}]; order stays pending (no fictitious fill)"}
        if not long and px < band_lo:
            if bar_high is not None and band_lo <= float(bar_high) <= band_hi:
                px = float(bar_high)
            else:
                return {"triggered": True, "filled": False, "reason": "SL_LIMIT_NOT_FILLABLE",
                        "detail": f"price fell outside protective band [{band_lo},{band_hi}]; order stays pending (no fictitious fill)"}
        return {"triggered": True, "filled": True, "fill_price": round(px, 2),
                "reason": "STOP_TRIGGERED", "simulated": True}

    # TARGET (limit-style profit exit; inverted direction vs SL)
    if not trigger:
        return {"triggered": False, "filled": False, "reason": "TRIGGER_PRICE_REQUIRED"}
    trigger = float(trigger)
    hit = (ltp <= trigger) if long else (ltp >= trigger)
    if bar_low is not None and long and float(bar_low) <= trigger:
        hit = True
    if bar_high is not None and not long and float(bar_high) >= trigger:
        hit = True
    if not hit:
        return {"triggered": False, "filled": False, "reason": "WAITING"}
    if bar_open is not None:
        better_gap = (float(bar_open) <= trigger) if long else (float(bar_open) >= trigger)
        if better_gap:
            return {"triggered": True, "filled": True, "fill_price": round(float(bar_open), 2),
                    "reason": "GAP_THROUGH_TARGET", "simulated": True}
    # never better than the current labeled market price (marketable targets
    # fill at the market, not at a favorable stale trigger)
    px = min(trigger, ltp) if long else max(trigger, ltp)
    return {"triggered": True, "filled": True, "fill_price": round(px, 2),
            "reason": "TARGET_REACHED", "simulated": True}


def compute_trailing_stop(config: dict, state: dict, bars: list[dict]) -> dict:
    """Advance a trailing stop for an open position. Deterministic.

    config: {kind FIXED_PCT|ATR|SWING|BREAK_EVEN, value (pct for FIXED_PCT,
              atr_mult for ATR, swing_lookback for SWING), side LONG|SHORT}
    state:  {entry, current_stop, highest_since_entry, lowest_since_entry,
             be_armed (bool)}
    bars:   closed bars oldest→newest [{ts,o,h,l,c}] — ONLY closed bars are
            used (no look-ahead: the forming bar never moves the stop).

    Returns {new_stop, moved, rule, detail}. A stop only ever moves in the
    position's favour — never backwards.
    """
    kind = (config.get("kind") or "").upper()
    side = (config.get("side") or "LONG").upper()
    long = side == "LONG"
    entry = float(state.get("entry") or 0)
    cur = float(state.get("current_stop") or 0)
    if not bars or entry <= 0:
        return {"new_stop": cur, "moved": False, "rule": kind or "NONE",
                "detail": "no closed bars or entry missing — stop unchanged"}
    last = float(bars[-1]["c"])
    hi = float(state.get("highest_since_entry") or entry)
    lo = float(state.get("lowest_since_entry") or entry)
    hi = max(hi, max(float(b["h"]) for b in bars[-20:]))
    lo = min(lo, min(float(b["l"]) for b in bars[-20:]))
    be_armed = bool(state.get("be_armed", False))

    def better(a: float, b: float) -> float:
        return max(a, b) if long else (min(a, b) if b > 0 else a)

    new = cur
    rule_used = kind or "NONE"
    detail = ""
    if kind == "FIXED_PCT":
        pct = float(config.get("value") or 1.5) / 100.0
        cand = (hi * (1 - pct)) if long else (lo * (1 + pct) if lo > 0 else 0)
        new = better(cand, cur)
        detail = f"{pct*100:.1f}% trail from extreme {hi if long else lo}"
    elif kind == "ATR":
        mult = float(config.get("value") or 2.0)
        trs = []
        for b in bars[-15:]:
            pc = float(b.get("c", b["h"]))
            trs.append(max(float(b["h"]) - float(b["l"]), abs(float(b["h"]) - pc), abs(float(b["l"]) - pc)))
        atr = sum(trs) / max(1, len(trs))
        cand = (hi - mult * atr) if long else (lo + mult * atr) if lo > 0 else 0
        new = better(cand, cur)
        detail = f"ATR({len(trs)})={atr:.2f} ×{mult} from extreme"
    elif kind == "SWING":
        lookback = int(config.get("value") or 10)
        window = bars[-(lookback + 1):-1]  # exclude the forming/current close
        if window:
            sw = min(float(b["l"]) for b in window) if long else max(float(b["h"]) for b in window)
            cand = sw if long else sw
            new = better(cand, cur)
            detail = f"swing {('low' if long else 'high')} of last {lookback} closed bars = {sw:.2f}"
        else:
            detail = "insufficient closed bars for swing — stop unchanged"
    elif kind == "BREAK_EVEN":
        be_at = float(config.get("value") or 1.0) / 100.0
        if not be_armed:
            prog = (last - entry) / entry if long else (entry - last) / entry
            if prog >= be_at:
                be_armed = True
                detail = f"break-even armed at +{prog*100:.2f}% progress"
        if be_armed:
            new = better(entry, cur)
            rule_used = "BREAK_EVEN"
            detail = (detail + "; " if detail else "") + "stop moved to entry (break-even)"
    else:
        return {"new_stop": cur, "moved": False, "rule": "UNSUPPORTED",
                "detail": f"unknown trail kind {kind} — stop unchanged"}

    moved = (new != cur) and ((new > cur) if long else (new < cur or (cur == 0 and new > 0)))
    if long and new <= 0:
        new, moved = cur, False
    return {"new_stop": round(new, 2), "moved": bool(moved), "rule": rule_used,
            "detail": detail, "highest": round(hi, 2), "lowest": round(lo, 2),
            "be_armed": be_armed}


def partial_fill_plan(qty: int, volume: int | None, participation_cap_pct: float = 10.0,
                      seed: int | None = None) -> dict:
    """Liquidity-constrained fill plan: how much of `qty` can realistically
    trade against the supplied bar volume under a participation cap.

    volume must be REAL bar volume from a labeled source; when absent the
    plan reports UNCONSTRAINED (never invents volume)."""
    if qty <= 0:
        return {"fillable_qty": 0, "status": "REJECTED", "reason": "INVALID_QTY"}
    if not volume or int(volume) <= 0:
        return {"fillable_qty": qty, "status": "UNCONSTRAINED",
                "note": "no volume reference supplied — liquidity constraint not applied (data gap recorded, not invented)"}
    cap = int(int(volume) * participation_cap_pct / 100.0)
    fillable = min(qty, max(1, cap))
    return {"fillable_qty": fillable, "status": "CONSTRAINED" if fillable < qty else "OK",
            "volume": int(volume), "participation_cap_pct": participation_cap_pct,
            "note": f"simulated participation cap {participation_cap_pct}% of bar volume"}
