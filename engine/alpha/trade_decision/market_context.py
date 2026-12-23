"""Market context builder — direction, trend strength, volatility, breadth,
structure. Evidence-based: multiple independent sources with recorded
disagreements. No single indicator is authoritative.

Pure function; bars are closed daily OHLCV rows oldest→newest:
    {ts, o, h, l, c, v}
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta

import pandas as pd

from alpha import indicators as ind
from alpha import EngineError


def _f(x) -> float | None:
    """JSON-safe float; None for NaN/inf (never fabricate a number)."""
    if x is None:
        return None
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    if math.isnan(v) or math.isinf(v):
        return None
    return round(v, 6)


def _series_bars(bars: list[dict]) -> pd.DataFrame | None:
    if not bars or len(bars) < 2:
        return None
    df = pd.DataFrame(bars)
    for col in ("o", "h", "l", "c"):
        if col not in df.columns:
            return None
        df[col] = pd.to_numeric(df[col], errors="coerce")
    if "v" not in df.columns:
        df["v"] = 0.0
    df["v"] = pd.to_numeric(df["v"], errors="coerce").fillna(0.0)
    df = df.dropna(subset=["c"])
    return df if len(df) >= 2 else None


def _pivot_points(bars: pd.DataFrame, window: int = 3) -> dict:
    """Count higher-highs/higher-lows and lower-highs/lower-lows pivots over
    the recent window — raw market-structure evidence."""
    highs, lows = bars["h"].tolist(), bars["l"].tolist()
    hh = hl = lh = ll = 0
    step = max(2, window)
    for i in range(step, len(bars), step):
        prev_h, cur_h = max(highs[i - step:i]), max(highs[i - step + 1:i + 1])
        prev_l, cur_l = min(lows[i - step:i]), min(lows[i - step + 1:i + 1])
        if cur_h > prev_h:
            hh += 1
        else:
            lh += 1
        if cur_l > prev_l:
            hl += 1
        else:
            ll += 1
    n = max(1, hh + hl + lh + ll)
    return {"higher_highs": hh, "higher_lows": hl, "lower_highs": lh, "lower_lows": ll,
            "structure_bias": ("UP" if (hh + hl) > (lh + ll) else "DOWN" if (lh + ll) > (hh + hl) else "NEUTRAL"),
            "structure_strength": round(abs((hh + hl) - (lh + ll)) / n, 3)}


def _prev_period_levels(bars: pd.DataFrame) -> dict:
    """Previous day / previous week high & low from DAILY bars."""
    out: dict = {}
    try:
        ts = pd.to_datetime(bars["ts"]) if "ts" in bars.columns else None
    except Exception:
        ts = None
    if ts is not None and len(bars) >= 6:
        week_end_idx = len(bars) - 1
        prev_day = bars.iloc[-2]
        out["prev_day_high"] = _f(prev_day["h"])
        out["prev_day_low"] = _f(prev_day["l"])
        prev_week = bars.iloc[max(0, week_end_idx - 5):week_end_idx]
        if len(prev_week) >= 3:
            out["prev_week_high"] = _f(prev_week["h"].max())
            out["prev_week_low"] = _f(prev_week["l"].min())
    return out


def _opening_range(intraday_bars: list[dict] | None, minutes: int = 15) -> dict | None:
    if not intraday_bars:
        return None
    rows = sorted(intraday_bars, key=lambda b: str(b.get("ts", "")))
    if not rows:
        return None
    start = str(rows[0].get("ts", ""))
    try:
        t0 = datetime.fromisoformat(start.replace("Z", "+00:00"))
    except ValueError:
        return None
    window = [b for b in rows
              if datetime.fromisoformat(str(b.get("ts", "")).replace("Z", "+00:00")) <= t0 + timedelta(minutes=minutes)]
    if len(window) < 2:
        return None
    highs = [float(b["h"]) for b in window if b.get("h") is not None]
    lows = [float(b["l"]) for b in window if b.get("l") is not None]
    if not highs or not lows:
        return None
    return {"minutes": minutes, "high": round(max(highs), 2), "low": round(min(lows), 2),
            "bars": len(window), "note": f"opening range of first {minutes} minutes"}


def _volatility_block(bars: pd.DataFrame) -> dict:
    c = bars["c"]
    atr_s = ind.atr(bars["h"], bars["l"], bars["c"], 14)
    atr = _f(atr_s.iloc[-1])
    last = _f(c.iloc[-1]) or 0.0
    atr_pct = round(atr / last * 100, 3) if atr and last > 0 else None
    rets = c.pct_change().dropna()
    hv20 = _f(rets.tail(20).std() * math.sqrt(252) * 100) if len(rets) >= 21 else None
    hv60 = _f(rets.tail(60).std() * math.sqrt(252) * 100) if len(rets) >= 61 else None
    # volatility percentile: today's 20d realized vol vs trailing year of it
    vol_series = rets.rolling(20).std() * math.sqrt(252) * 100
    vol_series = vol_series.dropna()
    percentile = None
    if len(vol_series) >= 60:
        cur = vol_series.iloc[-1]
        percentile = round(float((vol_series < cur).mean() * 100), 1)
    atr_med = _f(atr_s.tail(120).median()) if len(atr_s.dropna()) >= 30 else None
    expansion = None
    if atr and atr_med and atr_med > 0:
        ratio = atr / atr_med
        expansion = "EXPANSION" if ratio >= 1.25 else "CONTRACTION" if ratio <= 0.75 else "NORMAL"
        atr_ratio = round(ratio, 3)
    else:
        atr_ratio = None
    return {"atr14": atr, "atr_pct": atr_pct, "hv20_annualized_pct": hv20,
            "hv60_annualized_pct": hv60, "vol_percentile_1y": percentile,
            "atr_vs_med120_ratio": atr_ratio, "state": expansion,
            "note": "implied volatility requires an options chain input; not fabricated here"}


def _trend_block(bars: pd.DataFrame) -> dict:
    c = bars["c"]
    ema20 = ind.ema(c, 20)
    ema50 = ind.ema(c, 50)
    sma200 = ind.sma(c, 200) if len(c) >= 200 else None
    adx_d = ind.adx(bars["h"], bars["l"], bars["c"], 14)
    rsi14 = ind.rsi(c, 14)
    last = _f(c.iloc[-1]) or 0.0
    e20, e50 = _f(ema20.iloc[-1]), _f(ema50.iloc[-1])
    s200 = _f(sma200.iloc[-1]) if sma200 is not None else None
    # adx returns Series values — take the last closed-bar scalar
    def _last_scalar(series_obj):
        try:
            return series_obj.iloc[-1]
        except AttributeError:
            return series_obj
    adx_val = _f(_last_scalar(adx_d.get("adx")))
    plus_di = _f(_last_scalar(adx_d.get("plus_di")))
    minus_di = _f(_last_scalar(adx_d.get("minus_di")))
    aligned_up = bool(e20 and e50 and last and e20 > e50 and last > e50)
    aligned_down = bool(e20 and e50 and last and e20 < e50 and last < e50)
    slope = None
    if e50 and len(c) >= 55:
        e50_prev = _f(ema50.iloc[-11])
        if e50_prev:
            slope = round((e50 - e50_prev) / e50_prev * 100, 3)
    piv = _pivot_points(bars)
    evidences = [
        {"source": "ema_alignment", "value": "BULLISH" if aligned_up else "BEARISH" if aligned_down else "MIXED"},
        {"source": "adx", "value": adx_val, "detail": f"+DI {plus_di} / -DI {minus_di}"},
        {"source": "market_structure", "value": piv["structure_bias"], "detail": piv},
        {"source": "ema50_slope_10d_pct", "value": slope},
        {"source": "momentum_rsi14", "value": _f(_last_scalar(rsi14.iloc[-1]))},
    ]
    plus_di_v, minus_di_v = plus_di, minus_di
    votes: list[str] = []
    votes.append("UP" if aligned_up else "DOWN" if aligned_down else "NONE")  # ema alignment
    votes.append("UP" if (plus_di_v or 0) > (minus_di_v or 0) else "DOWN" if (minus_di_v or 0) > (plus_di_v or 0) else "NONE")  # DI
    votes.append(piv["structure_bias"] if piv["structure_bias"] != "NEUTRAL" else "NONE")
    votes.append("UP" if slope is not None and slope > 0.5 else "DOWN" if slope is not None and slope < -0.5 else "NONE")
    rsi_v = _f(_last_scalar(rsi14.iloc[-1]))
    votes.append("UP" if rsi_v is not None and rsi_v > 55 else "DOWN" if rsi_v is not None and rsi_v < 45 else "NONE")
    ups = votes.count("UP")
    downs = votes.count("DOWN")
    disagreements = votes.count("NONE")
    return {"evidences": evidences, "bullish_votes": ups, "bearish_votes": downs,
            "disagreements": disagreements,
            "strength": "STRONG" if max(ups, downs) >= 4 else "MODERATE" if max(ups, downs) >= 3 else "WEAK",
            "ema_alignment_up": aligned_up, "ema_alignment_down": aligned_down,
            "adx14": adx_val, "pivots": piv}


def _direction_block(bars: pd.DataFrame, trend: dict, vol: dict) -> dict:
    c = bars["c"]
    last = _f(c.iloc[-1]) or 0.0
    ret5 = _f(c.iloc[-1] / c.iloc[-6] * 100 - 100) if len(c) >= 6 else None
    ret20 = _f(c.iloc[-1] / c.iloc[-21] * 100 - 100) if len(c) >= 21 else None
    ret60 = _f(c.iloc[-1] / c.iloc[-61] * 100 - 100) if len(c) >= 61 else None
    hi20 = _f(bars["h"].tail(20).max())
    lo20 = _f(bars["l"].tail(20).min())
    range_pct = round((hi20 - lo20) / last * 100, 2) if last and hi20 and lo20 else None
    state = "SIDEWAYS"
    if trend["ema_alignment_up"] and (trend["adx14"] or 0) >= 20:
        state = "BULLISH"
    elif trend["ema_alignment_down"] and (trend["adx14"] or 0) >= 20:
        state = "BEARISH"
    elif last and hi20 and last >= hi20 * 0.995:
        state = "BREAKOUT"
    elif last and lo20 and last <= lo20 * 1.005:
        state = "BREAKDOWN"
    elif range_pct is not None and range_pct < 6 and (trend["adx14"] or 0) < 18:
        state = "CONSOLIDATION"
    # reversal flag: regime flip between 20d and 60d windows
    reversal = None
    if ret20 is not None and ret60 is not None:
        if ret20 > 0 >= ret60:
            reversal = "UP_REVERSAL_CANDIDATE"
        elif ret20 < 0 <= ret60:
            reversal = "DOWN_REVERSAL_CANDIDATE"
    return {"state": state, "ret_5d_pct": ret5, "ret_20d_pct": ret20, "ret_60d_pct": ret60,
            "hi20": hi20, "lo20": lo20, "range20_pct": range_pct, "reversal_flag": reversal,
            "vol_state": vol.get("state")}


def _breadth_block(breadth_rows: list[dict] | None) -> dict:
    """breadth_rows: [{symbol, ret_20d_pct}] across the universe (or sector)."""
    if not breadth_rows:
        return {"available": False, "note": "universe breadth rows not supplied — breadth is UNKNOWN, never assumed"}
    rets = []
    for r in breadth_rows:
        v = r.get("ret_20d_pct")
        try:
            rets.append(float(v))
        except (TypeError, ValueError):
            continue
    if not rets:
        return {"available": False, "note": "no valid breadth rows"}
    adv = sum(1 for r in rets if r > 0)
    dec = sum(1 for r in rets if r < 0)
    ratio = round(adv / dec, 2) if dec > 0 else None
    if ratio is None and adv > 0:
        ratio = float(adv)
    return {"available": True, "advancers": adv, "decliners": dec, "universe": len(rets),
            "advance_decline_ratio": ratio,
            "breadth_pct_positive": round(adv / len(rets) * 100, 1),
            "interpretation": ("STRONG_PARTICIPATION" if (ratio or 0) >= 1.5
                               else "WEAK_PARTICIPATION" if (ratio or 1) < 0.7 else "NEUTRAL")}


def build_context(bars: list[dict], index_bars: list[dict] | None = None,
                  breadth_rows: list[dict] | None = None,
                  intraday_bars: list[dict] | None = None,
                  vix: float | None = None) -> dict:
    """Full market context for one symbol. Raises EngineError INSUFFICIENT_DATA
    below the minimum honest horizon (>=30 bars for a degraded context, >=210
    for the full 200d regime view — the regime module owns that threshold)."""
    df = _series_bars(bars)
    if df is None or len(df) < 30:
        raise EngineError("INSUFFICIENT_DATA", f"market context needs >=30 closed bars, got {len(bars) if bars else 0}")
    trend = _trend_block(df)
    vol = _volatility_block(df)
    direction = _direction_block(df, trend, vol)
    breadth = _breadth_block(breadth_rows)
    swings = ind.swing_levels(df["h"], df["l"], df["c"])
    structure = {
        "support": _f(swings.get("nearest_support")),
        "resistance": _f(swings.get("nearest_resistance")),
        "range_high": _f(swings.get("range_high")),
        "range_low": _f(swings.get("range_low")),
        "levels": [{"kind": "SUPPORT", "price": _f(s)} for s in swings.get("support", [])]
        + [{"kind": "RESISTANCE", "price": _f(s)} for s in swings.get("resistance", [])],
        **_prev_period_levels(df),
        "opening_range": _opening_range(intraday_bars),
    }
    vw = None
    if intraday_bars:
        try:
            vw = _f(ind.vwap(intraday_bars).iloc[-1])
        except Exception:
            vw = None
    structure["vwap"] = vw
    structure["vwap_note"] = "session VWAP from supplied intraday bars" if vw else "session VWAP unavailable (no intraday bars) — not fabricated"
    index_ctx = None
    if index_bars and len(index_bars) >= 30:
        try:
            idf = _series_bars(index_bars)
            idx_trend = _trend_block(idf)
            index_ctx = {"state": _direction_block(idf, idx_trend, _volatility_block(idf))["state"],
                         "adx14": idx_trend["adx14"], "strength": idx_trend["strength"]}
        except EngineError:
            index_ctx = None
    context = {
        "symbol_ok": True,
        "bars_used": len(df),
        "last_close": _f(df["c"].iloc[-1]),
        "direction": direction,
        "trend_strength": trend,
        "volatility": vol,
        "breadth": breadth,
        "structure": structure,
        "index_context": index_ctx,
        "vix": _f(vix),
        "disagreement_recorded": trend["disagreements"] > 0,
        "note": "multiple independent evidence sources; disagreements recorded, none overridable by a single indicator",
    }
    return context
