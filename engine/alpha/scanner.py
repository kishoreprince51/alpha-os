"""Stock discovery engine — transparent, configurable scoring.

Ranks candidate securities on composite of: breakout/breakdown, volume anomaly,
momentum, relative strength vs index, trend quality, volatility change.
All sub-scores are returned so the UI can show exactly WHY a symbol ranked high.
"""
from __future__ import annotations

import pandas as pd

from . import EngineError
from .indicators import adx, atr, ema

DEFAULT_WEIGHTS = {
    "breakout": 20, "breakdown": 20, "volume": 15, "momentum": 15,
    "relative_strength": 15, "trend_quality": 10, "volatility_regime": 5,
}


def _bar_df(bars: list[dict]) -> pd.DataFrame:
    df = pd.DataFrame(bars).sort_values("ts").reset_index(drop=True)
    for col in ("o", "h", "l", "c", "v"):
        df[col] = df[col].astype(float)
    return df


def score_symbol(symbol: str, bars: list[dict], index_bars: list[dict], params: dict) -> dict:
    df = _bar_df(bars)
    if len(df) < 70:
        raise EngineError("INSUFFICIENT_DATA", f"{symbol}: need >=70 daily bars, got {len(df)}")
    c, h, l, v = df["c"], df["h"], df["l"], df["v"]
    last = float(c.iloc[-1])
    lookback = int(params.get("breakout_lookback", 20))
    prev_high = float(h.iloc[-lookback - 1:-1].max())
    prev_low = float(l.iloc[-lookback - 1:-1].min())
    vol_avg = float(v.iloc[-21:-1].mean())
    vol_ratio = float(v.iloc[-1] / max(vol_avg, 1e-9))

    # breakout / breakdown strength (-1..1 style sub-scores)
    brk = (last - prev_high) / prev_high          # >0 = above prior 20d high
    brd = (last - prev_low) / prev_low            # <0 = below prior 20d low
    breakout_score = min(max(brk * 400, 0), 100) if vol_ratio >= params.get("breakout_min_vol_ratio", 1.3) else min(max(brk * 400, 0), 60)
    breakdown_score = min(max(-brd * 400, 0), 100) if vol_ratio >= params.get("breakout_min_vol_ratio", 1.3) else min(max(-brd * 400, 0), 60)

    volume_score = min(max((vol_ratio - 1.0) * 80, 0), 100)

    ret20 = float(c.pct_change(20).iloc[-1] * 100)
    ret60 = float(c.pct_change(20 * 3).iloc[-1] * 100) if len(c) >= 61 else 0.0
    momentum_score = min(max((ret20 + ret60) * 2.0, -100), 100)

    # relative strength vs index (same window)
    rs = 0.0
    if index_bars and len(index_bars) >= 21:
        idx = _bar_df(index_bars)
        idx_ret20 = float(idx["c"].pct_change(20).iloc[-1] * 100)
        rs = ret20 - idx_ret20
    rs_score = min(max(rs * 8, -100), 100)

    e20, e50 = ema(c, 20), ema(c, 50)
    adx_ = adx(h, l, c, 14)["adx"].iloc[-1]
    trend_score = 0.0
    if e20.iloc[-1] > e50.iloc[-1] and last > e20.iloc[-1]:
        trend_score += 50
    if adx_ and adx_ > 22:
        trend_score += 50

    atr14 = atr(h, l, c, 14)
    atr_pct = float(atr14.iloc[-1] / last * 100)
    atr_med = float((atr14 / c * 100).tail(60).median())
    vol_regime = atr_pct / max(atr_med, 1e-9)  # ~1 = normal
    vol_regime_score = max(0.0, 100 - abs(vol_regime - 1.0) * 120)  # extreme vol penalized

    weights = {**DEFAULT_WEIGHTS, **(params.get("weights") or {})}
    comp = {
        "breakout": breakout_score, "breakdown": breakdown_score, "volume": volume_score,
        "momentum": momentum_score, "relative_strength": rs_score,
        "trend_quality": trend_score, "volatility_regime": vol_regime_score,
    }
    total_w = sum(weights.values())
    composite = sum(comp[k] * weights.get(k, 0) for k in comp) / max(total_w, 1)

    flags = []
    if brk > 0 and vol_ratio >= params.get("breakout_min_vol_ratio", 1.3):
        flags.append("20D_HIGH_BREAKOUT")
    if -brd > 0 and vol_ratio >= 1.3:
        flags.append("20D_LOW_BREAKDOWN")
    if vol_ratio >= 2.0:
        flags.append("VOLUME_SPIKE")
    if rs > 3:
        flags.append("STRONG_RS")
    if rs < -3:
        flags.append("WEAK_RS")
    if atr_pct / max(atr_med, 1e-9) > 1.8:
        flags.append("VOLATILITY_EXPANSION")

    return {
        "symbol": symbol,
        "close": round(last, 2),
        "composite": round(composite, 2),
        "components": {k: round(vv, 2) for k, vv in comp.items()},
        "flags": flags,
        "metrics": {
            "ret_20d_pct": round(ret20, 2),
            "ret_60d_pct": round(ret60, 2),
            "rs_vs_index_pct": round(rs, 2),
            "vol_ratio": round(vol_ratio, 2),
            "atr_pct": round(atr_pct, 2),
            "dist_20d_high_pct": round(brk * 100, 2),
            "dist_20d_low_pct": round(brd * 100, 2),
            "adx": round(float(adx_), 2) if adx_ else None,
        },
        "last_ts": str(df["ts"].iloc[-1]),
        "data_points": int(len(df)),
    }


def scan(universe: list[dict], index_bars: list[dict], params: dict | None = None) -> dict:
    """universe: [{symbol, bars:[...]}, ...] — raises nothing per-symbol; skips bad data."""
    params = params or {}
    results, skipped = [], []
    for item in universe:
        try:
            r = score_symbol(item["symbol"], item["bars"], index_bars, params)
            results.append(r)
        except EngineError as e:
            skipped.append({"symbol": item.get("symbol"), "reason": e.code, "detail": e.detail})
    results.sort(key=lambda x: x["composite"], reverse=True)
    top = int(params.get("top_n", 10))
    return {
        "results": results[:top],
        "all_count": len(results),
        "skipped": skipped,
        "weights": {**DEFAULT_WEIGHTS, **(params.get("weights") or {})},
        "note": ("Composite score ranks candidates for research attention. It is NOT a probability "
                 "of profit and NOT a trade signal."),
    }
