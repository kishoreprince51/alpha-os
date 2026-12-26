"""Smart Money Concepts (SMC) - deterministic detection engine.

All functions are pure and side-effect free. Input bars are OHLCV dicts
({ts, o, h, l, c, v}) oldest -> newest. Every detected structure carries
timeframe, instrument, timestamp, source and confidence so users can
inspect why it was flagged. No trading signal is produced here.
"""
from __future__ import annotations

import math
from typing import Any

from . import EngineError

SWING_WINDOW = 3
DISPLACEMENT_ATR_MULT = 1.5
FVG_MIN_GAP_PCT = 0.0005
EQUAL_LEVEL_TOL_PCT = 0.001


def _f(x):
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def _atr(bars, n=14):
    if len(bars) < 2:
        return [0.0] * len(bars)
    trs = [0.0]
    for i in range(1, len(bars)):
        h = _f(bars[i]["h"]); l = _f(bars[i]["l"]); pc = _f(bars[i-1]["c"])
        tr = max(h - l, abs(h - pc), abs(l - pc))
        trs.append(tr)
    out = [0.0] * len(bars)
    for i in range(len(bars)):
        window = trs[max(0, i-n+1):i+1]
        out[i] = sum(window) / len(window) if window else 0.0
    return out


def _swings(bars, window=SWING_WINDOW):
    highs = []
    lows = []
    n = len(bars)
    for i in range(window, n - window):
        h = _f(bars[i]["h"]); l = _f(bars[i]["l"])
        left_h = [_f(bars[j]["h"]) for j in range(i-window, i)]
        right_h = [_f(bars[j]["h"]) for j in range(i+1, i+window+1)]
        left_l = [_f(bars[j]["l"]) for j in range(i-window, i)]
        right_l = [_f(bars[j]["l"]) for j in range(i+1, i+window+1)]
        if h is not None and all(h >= x for x in left_h + right_h):
            highs.append({"index": i, "ts": str(bars[i]["ts"]), "price": round(h, 4), "type": "high"})
        if l is not None and all(l <= x for x in left_l + right_l):
            lows.append({"index": i, "ts": str(bars[i]["ts"]), "price": round(l, 4), "type": "low"})
    return highs, lows


def _displacement(bars, atrs):
    out = []
    for i in range(1, len(bars)):
        o = _f(bars[i]["o"]); c = _f(bars[i]["c"]); h = _f(bars[i]["h"]); l = _f(bars[i]["l"])
        if None in (o, c, h, l):
            continue
        body = abs(c - o)
        atr = atrs[i] if atrs[i] > 0 else 1e-9
        body_atr = body / atr
        if body_atr >= DISPLACEMENT_ATR_MULT:
            direction = "bullish" if c > o else "bearish"
            out.append({"index": i, "ts": str(bars[i]["ts"]), "direction": direction,
                        "body": round(body, 4), "body_atr": round(body_atr, 2)})
    return out


def detect_smc(bars, timeframe="1d", instrument="UNKNOWN", source="UNKNOWN"):
    if not bars or len(bars) < 20:
        raise EngineError("INSUFFICIENT_DATA", f"need >= 20 bars, got {len(bars or [])}")
    atrs = _atr(bars)
    swing_highs, swing_lows = _swings(bars)
    displacement = _displacement(bars, atrs)

    sh_prices = [s["price"] for s in swing_highs]
    sl_prices = [s["price"] for s in swing_lows]
    trend = "range"
    if len(sh_prices) >= 2 and len(sl_prices) >= 2:
        hh = sh_prices[-1] > sh_prices[-2]
        hl = sl_prices[-1] > sl_prices[-2]
        lh = sh_prices[-1] < sh_prices[-2]
        ll = sl_prices[-1] < sl_prices[-2]
        if hh and hl:
            trend = "uptrend"
        elif lh and ll:
            trend = "downtrend"

    last_sh = swing_highs[-1] if swing_highs else None
    last_sl = swing_lows[-1] if swing_lows else None

    # BOS detection (causal: swing is only confirmed SWING_WINDOW bars later,
    # so scan for the break from the confirmation bar onward)
    bos = []
    for sh in (swing_highs[:-1] if len(swing_highs) > 1 else []):
        level = sh["price"]
        start = sh["index"] + SWING_WINDOW
        for i in range(start, len(bars)):
            c = _f(bars[i]["c"])
            if c is not None and c > level:
                bos.append({"index": i, "ts": str(bars[i]["ts"]), "direction": "bullish",
                            "broken_level": level, "broken_swing_index": sh["index"],
                            "close": round(c, 4)})
                break
    for sl in (swing_lows[:-1] if len(swing_lows) > 1 else []):
        level = sl["price"]
        start = sl["index"] + SWING_WINDOW
        for i in range(start, len(bars)):
            c = _f(bars[i]["c"])
            if c is not None and c < level:
                bos.append({"index": i, "ts": str(bars[i]["ts"]), "direction": "bearish",
                            "broken_level": level, "broken_swing_index": sl["index"],
                            "close": round(c, 4)})
                break
    seen = set()
    uniq_bos = []
    for b in sorted(bos, key=lambda x: x["index"]):
        key = (b["direction"], b["broken_level"])
        if key in seen:
            continue
        seen.add(key)
        uniq_bos.append(b)
    bos = uniq_bos

    # CHoCH
    choch = []
    if trend == "uptrend":
        for b in bos:
            if b["direction"] == "bearish":
                choch.append({**b, "type": "CHoCH", "note": "first bearish break in uptrend"})
                break
    elif trend == "downtrend":
        for b in bos:
            if b["direction"] == "bullish":
                choch.append({**b, "type": "CHoCH", "note": "first bullish break in downtrend"})
                break

    # Order Blocks
    order_blocks = []
    for d in displacement:
        i = d["index"]
        direction = d["direction"]
        j = i - 1
        while j >= 0:
            o = _f(bars[j]["o"]); c = _f(bars[j]["c"])
            if o is None or c is None:
                j -= 1
                continue
            is_opposite = (direction == "bullish" and c < o) or (direction == "bearish" and c > o)
            if is_opposite:
                hi = _f(bars[j]["h"]); lo = _f(bars[j]["l"])
                mitigated = False
                for k in range(i + 1, len(bars)):
                    l_ = _f(bars[k]["l"]); h_ = _f(bars[k]["h"])
                    if l_ is None or h_ is None:
                        continue
                    if direction == "bullish" and l_ <= hi and h_ >= lo:
                        mitigated = True
                        break
                    if direction == "bearish" and h_ >= lo and l_ <= hi:
                        mitigated = True
                        break
                conf = min(0.95, 0.5 + d["body_atr"] * 0.15)
                order_blocks.append({
                    "type": "bullish" if direction == "bullish" else "bearish",
                    "start_index": j, "end_index": j,
                    "start_ts": str(bars[j]["ts"]), "end_ts": str(bars[j]["ts"]),
                    "high": round(hi, 4), "low": round(lo, 4),
                    "displacement_index": i, "displacement_ts": str(bars[i]["ts"]),
                    "mitigated": mitigated,
                    "confidence": round(conf, 2),
                    "source": source, "timeframe": timeframe, "instrument": instrument,
                    "reason": "last opposite candle before displacement (body >= %.1fx ATR)" % DISPLACEMENT_ATR_MULT,
                })
                break
            j -= 1
            if j < max(0, i - 8):
                break

    # FVG
    fvgs = []
    for i in range(2, len(bars)):
        h0 = _f(bars[i-2]["h"]); l0 = _f(bars[i-2]["l"])
        h2 = _f(bars[i]["h"]); l2 = _f(bars[i]["l"])
        o1 = _f(bars[i-1]["o"]); c1 = _f(bars[i-1]["c"])
        if None in (h0, l0, h2, l2, o1, c1):
            continue
        # bullish FVG
        if l2 > h0:
            gap = l2 - h0
            mid_body = abs(c1 - o1)
            atr = atrs[i] if atrs[i] > 0 else 1e-9
            if gap / max(h0, 1e-9) >= FVG_MIN_GAP_PCT and mid_body >= DISPLACEMENT_ATR_MULT * atr * 0.5:
                filled = False
                for k in range(i + 1, len(bars)):
                    l_ = _f(bars[k]["l"])
                    if l_ is not None and l_ <= h0:
                        filled = True
                        break
                fvgs.append({"type": "bullish", "index": i-1, "ts": str(bars[i-1]["ts"]),
                             "high": round(l2, 4), "low": round(h0, 4), "gap": round(gap, 4),
                             "filled": filled, "confidence": 0.7,
                             "source": source, "timeframe": timeframe, "instrument": instrument})
        # bearish FVG
        if h2 < l0:
            gap = l0 - h2
            mid_body = abs(c1 - o1)
            atr = atrs[i] if atrs[i] > 0 else 1e-9
            if gap / max(l0, 1e-9) >= FVG_MIN_GAP_PCT and mid_body >= DISPLACEMENT_ATR_MULT * atr * 0.5:
                filled = False
                for k in range(i + 1, len(bars)):
                    h_ = _f(bars[k]["h"])
                    if h_ is not None and h_ >= l0:
                        filled = True
                        break
                fvgs.append({"type": "bearish", "index": i-1, "ts": str(bars[i-1]["ts"]),
                             "high": round(l0, 4), "low": round(h2, 4), "gap": round(gap, 4),
                             "filled": filled, "confidence": 0.7,
                             "source": source, "timeframe": timeframe, "instrument": instrument})

    # Liquidity sweeps (causal: only after swing confirmation)
    sweeps = []
    for sh in swing_highs:
        level = sh["price"]
        start = sh["index"] + SWING_WINDOW
        for i in range(start, min(start + 6, len(bars))):
            h = _f(bars[i]["h"]); c = _f(bars[i]["c"])
            if h is not None and c is not None and h > level and c < level:
                sweeps.append({"type": "high_sweep", "index": i, "ts": str(bars[i]["ts"]),
                               "level": level, "wick_high": round(h, 4), "close": round(c, 4),
                               "source": source, "timeframe": timeframe, "instrument": instrument})
                break
    for sl in swing_lows:
        level = sl["price"]
        start = sl["index"] + SWING_WINDOW
        for i in range(start, min(start + 6, len(bars))):
            l = _f(bars[i]["l"]); c = _f(bars[i]["c"])
            if l is not None and c is not None and l < level and c > level:
                sweeps.append({"type": "low_sweep", "index": i, "ts": str(bars[i]["ts"]),
                               "level": level, "wick_low": round(l, 4), "close": round(c, 4),
                               "source": source, "timeframe": timeframe, "instrument": instrument})
                break

    # Equal highs/lows
    equal_levels = []
    def _eq(items, kind):
        groups = []
        for s in items:
            placed = False
            for g in groups:
                if abs(s["price"] - g["price"]) / max(g["price"], 1e-9) <= EQUAL_LEVEL_TOL_PCT:
                    g["indices"].append(s["index"])
                    g["prices"].append(s["price"])
                    g["price"] = round(sum(g["prices"]) / len(g["prices"]), 4)
                    placed = True
                    break
            if not placed:
                groups.append({"price": s["price"], "indices": [s["index"]], "prices": [s["price"]]})
        for g in groups:
            if len(g["indices"]) >= 2:
                equal_levels.append({"type": kind, "price": g["price"],
                                    "indices": g["indices"], "count": len(g["indices"]),
                                    "tolerance_pct": EQUAL_LEVEL_TOL_PCT * 100,
                                    "source": source, "timeframe": timeframe, "instrument": instrument})
    _eq(swing_highs, "equal_highs")
    _eq(swing_lows, "equal_lows")

    # Premium/discount
    pd_zone = None
    if last_sh and last_sl:
        rh = last_sh["price"]; rl = last_sl["price"]
        eq = (rh + rl) / 2.0
        last_close = _f(bars[-1]["c"])
        zone = "equilibrium"
        if last_close is not None:
            if last_close > eq:
                zone = "premium"
            elif last_close < eq:
                zone = "discount"
        pd_zone = {"range_high": rh, "range_low": rl, "equilibrium": round(eq, 4),
                   "current_close": last_close, "zone": zone,
                   "source": source, "timeframe": timeframe, "instrument": instrument}

    swings_out = []
    for s in swing_highs + swing_lows:
        swings_out.append({**s, "source": source, "timeframe": timeframe,
                           "instrument": instrument, "confidence": 0.6,
                           "confirmed_index": s["index"] + SWING_WINDOW,
                           "confirmed_ts": str(bars[min(s["index"] + SWING_WINDOW, len(bars)-1)]["ts"])})

    return {
        "timeframe": timeframe,
        "instrument": instrument,
        "source": source,
        "bars": len(bars),
        "swings": swings_out,
        "market_structure": {"trend": trend, "last_swing_high": last_sh, "last_swing_low": last_sl},
        "bos": bos,
        "choch": choch,
        "order_blocks": order_blocks,
        "fvg": fvgs,
        "liquidity_sweeps": sweeps,
        "equal_levels": equal_levels,
        "premium_discount": pd_zone,
        "displacement": displacement,
        "summary": {
            "swings": len(swings_out),
            "bos": len(bos),
            "choch": len(choch),
            "order_blocks": len(order_blocks),
            "fvg": len(fvgs),
            "sweeps": len(sweeps),
            "equal_levels": len(equal_levels),
            "displacement": len(displacement),
        },
        "note": ("Deterministic SMC detection from OHLCV only. Structures are descriptive "
                 "market-structure labels, not trading signals. Source data provenance "
                 "must be verified before any decision use."),
    }
