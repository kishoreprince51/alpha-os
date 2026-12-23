"""Market regime detection (Feature 2 lite) — rule-based statistical classifier.

Uses NIFTY trend structure (EMA50/200, ADX, 60d return) and India VIX levels to
label the regime and list which strategy families are trusted right now.
Deliberately transparent (no black-box ML) so the reasoning is auditable.
"""
from __future__ import annotations

import pandas as pd

from . import EngineError
from .indicators import ema

STRATEGY_FIT = {
    "BULL_TRENDING": {"trend_following": "FAVORED", "breakout": "FAVORED",
                      "mean_reversion": "CAUTION", "option_selling": "CAUTION",
                      "note": "Trend + moderate vol: pullback entries preferred over chasing."},
    "BEAR_TRENDING": {"trend_following": "FAVORED_SHORT", "breakout": "CAUTION",
                      "mean_reversion": "CAUTION", "option_selling": "AVOID_SHORT_CALLS_UNHEDGED",
                      "note": "Downtrend: long breakouts fail more often; short setups need discipline."},
    "SIDEWAYS": {"trend_following": "CAUTION", "breakout": "WAIT_FOR_CONFIRMATION",
                 "mean_reversion": "FAVORED", "option_selling": "CAUTION",
                 "note": "Range regime: breakout signals whipsaw; confirm with volume."},
    "HIGH_VOLATILITY": {"trend_following": "CAUTION", "breakout": "AVOID",
                        "mean_reversion": "CAUTION", "option_selling": "AVOID_UNHEDGED",
                        "note": "Vol expansion: reduce size; gap risk elevated; spreads widen."},
    "LOW_VOLATILITY_CRUSH": {"trend_following": "CAUTION", "breakout": "FAVORED_IF_VOLUME",
                             "mean_reversion": "FAVORED", "option_selling": "CAUTION_EXPIRY",
                             "note": "Compressed vol often precedes expansion — watch event calendar."},
    "CRISIS": {"trend_following": "STAND_ASIDE", "breakout": "AVOID",
               "mean_reversion": "AVOID", "option_selling": "AVOID",
               "note": "VIX extreme: capital preservation first. New entries blocked."},
}


def _df(bars: list[dict]) -> pd.DataFrame:
    df = pd.DataFrame(bars).sort_values("ts").reset_index(drop=True)
    df["c"] = df["c"].astype(float)
    return df


def classify(index_bars: list[dict], vix_bars: list[dict] | None = None) -> dict:
    if not index_bars or len(index_bars) < 210:
        raise EngineError("INSUFFICIENT_DATA", f"need >=210 index bars, got {len(index_bars or [])}")
    df = _df(index_bars)
    c = df["c"]
    e50, e200 = ema(c, 50), ema(c, 200)
    ret60 = float(c.pct_change(60).iloc[-1] * 100)
    ret5 = float(c.pct_change(5).iloc[-1] * 100)
    price = float(c.iloc[-1])

    vix_last, vix_pctile = None, None
    if vix_bars and len(vix_bars) >= 60:
        v = pd.DataFrame(vix_bars).sort_values("ts")["c"].astype(float)
        vix_last = float(v.iloc[-1])
        vix_pctile = float((v < vix_last).mean() * 100.0)

    trend_up = e50.iloc[-1] > e200.iloc[-1] and price > e50.iloc[-1]
    trend_down = e50.iloc[-1] < e200.iloc[-1] and price < e50.iloc[-1]

    if vix_last is None:
        vol_state = "UNKNOWN"
    elif vix_last > 25:
        vol_state = "EXTREME"
    elif vix_last > 18:
        vol_state = "HIGH"
    elif vix_last < 11:
        vol_state = "LOW"
    else:
        vol_state = "NORMAL"

    if vol_state == "EXTREME":
        regime = "CRISIS"
    elif vol_state in ("HIGH", "EXTREME"):
        regime = "HIGH_VOLATILITY"
    elif trend_up and ret60 > 5:
        regime = "BULL_TRENDING"
    elif trend_down and ret60 < -5:
        regime = "BEAR_TRENDING"
    elif vol_state == "LOW":
        regime = "LOW_VOLATILITY_CRUSH"
    else:
        regime = "SIDEWAYS"

    change = None
    reasons = [
        f"EMA50 {'>' if trend_up else ('<' if trend_down else '~')} EMA200 (50d={e50.iloc[-1]:.0f}, 200d={e200.iloc[-1]:.0f})",
        f"60d return {ret60:.1f}%, 5d return {ret5:.1f}%",
        f"India VIX {vix_last:.1f}" if vix_last is not None else "India VIX unavailable",
        f"VIX percentile over sample {vix_pctile:.0f}%" if vix_pctile is not None else None,
    ]
    return {
        "regime": regime,
        "vol_state": vol_state,
        "vix": vix_last,
        "vix_percentile": vix_pctile,
        "index_close": round(price, 2),
        "ret_60d_pct": round(ret60, 2),
        "trend_up": bool(trend_up),
        "trend_down": bool(trend_down),
        "reasons": [r for r in reasons if r],
        "strategy_fit": STRATEGY_FIT[regime],
        "previous_regime": change,
        "note": ("Regime labels are statistical descriptions of past structure; they do not "
                 "predict future returns. Strategies that performed poorly in a regime are "
                 "flagged, not silently disabled."),
    }
