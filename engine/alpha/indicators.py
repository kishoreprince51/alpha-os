"""Technical indicators — pure pandas/numpy implementations.

Every function is deterministic and side-effect free. All inputs are plain
lists of floats/ints or pandas Series so results are identical regardless of
caller (Python tests, CLI, or FastAPI transport).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from . import EngineError


def _series(x) -> pd.Series:
    if isinstance(x, pd.Series):
        return x.astype(float)
    return pd.Series(list(x), dtype=float)


def sma(x, n: int) -> pd.Series:
    return _series(x).rolling(int(n)).mean()


def ema(x, n: int) -> pd.Series:
    return _series(x).ewm(span=int(n), adjust=False).mean()


def rsi(x, n: int = 14) -> pd.Series:
    s = _series(x)
    delta = s.diff()
    gain = delta.clip(lower=0.0)
    loss = (-delta).clip(lower=0.0)
    avg_gain = gain.ewm(alpha=1.0 / n, adjust=False, min_periods=n).mean()
    avg_loss = loss.ewm(alpha=1.0 / n, adjust=False, min_periods=n).mean()
    rs = avg_gain / avg_loss.replace(0.0, np.nan)
    out = 100.0 - 100.0 / (1.0 + rs)
    out = out.where(avg_loss > 0.0, 100.0)          # pure gains → 100
    out = out.where(~((avg_gain == 0.0) & (avg_loss == 0.0)), 50.0)  # flat → 50
    return out


def macd(x, fast: int = 12, slow: int = 26, signal: int = 9) -> dict:
    s = _series(x)
    line = ema(s, fast) - ema(s, slow)
    sig = line.ewm(span=signal, adjust=False).mean()
    hist = line - sig
    return {"macd": line, "signal": sig, "hist": hist}


def bollinger(x, n: int = 20, k: float = 2.0) -> dict:
    s = _series(x)
    mid = s.rolling(n).mean()
    sd = s.rolling(n).std(ddof=1)
    upper = mid + k * sd
    lower = mid - k * sd
    pctb = (s - lower) / (upper - lower).replace(0.0, np.nan)
    width = (upper - lower) / mid * 100.0
    return {"mid": mid, "upper": upper, "lower": lower, "pctb": pctb, "width_pct": width}


def true_range(high: pd.Series, low: pd.Series, close: pd.Series) -> pd.Series:
    pc = close.shift(1)
    return pd.concat(
        [(high - low), (high - pc).abs(), (low - pc).abs()], axis=1
    ).max(axis=1)


def atr(high, low, close, n: int = 14) -> pd.Series:
    tr = true_range(_series(high), _series(low), _series(close))
    return tr.ewm(alpha=1.0 / n, adjust=False, min_periods=n).mean()


def adx(high, low, close, n: int = 14) -> dict:
    h, l, c = _series(high), _series(low), _series(close)
    up = h.diff()
    dn = -l.diff()
    plus_dm = pd.Series(np.where((up > dn) & (up > 0), up, 0.0), index=h.index)
    minus_dm = pd.Series(np.where((dn > up) & (dn > 0), dn, 0.0), index=h.index)
    atr_ = true_range(h, l, c).ewm(alpha=1.0 / n, adjust=False, min_periods=n).mean()
    pdi = 100.0 * plus_dm.ewm(alpha=1.0 / n, adjust=False, min_periods=n).mean() / atr_.replace(0.0, np.nan)
    mdi = 100.0 * minus_dm.ewm(alpha=1.0 / n, adjust=False, min_periods=n).mean() / atr_.replace(0.0, np.nan)
    dx = 100.0 * (pdi - mdi).abs() / (pdi + mdi).replace(0.0, np.nan)
    adx_ = dx.ewm(alpha=1.0 / n, adjust=False, min_periods=n).mean()
    return {"adx": adx_, "plus_di": pdi, "minus_di": mdi}


def vwap(bars: list[dict]) -> pd.Series:
    """bars: [{o,h,l,c,v}] — typically intraday session bars."""
    df = pd.DataFrame(bars)
    tp = (df["h"] + df["l"] + df["c"]) / 3.0
    vol = df["v"].clip(lower=0.0)
    cum_pv = (tp * vol).cumsum()
    cum_v = vol.cumsum().replace(0.0, np.nan)
    return cum_pv / cum_v


def supertrend(high, low, close, n: int = 10, mult: float = 3.0) -> dict:
    """Returns direction series (+1 up / -1 down) and the supertrend level."""
    h, l, c = np.asarray(_series(high)), np.asarray(_series(low)), np.asarray(_series(close))
    atr_ = np.asarray(atr(_series(high), _series(low), _series(close), n))
    hl2 = (h + l) / 2.0
    m = len(c)
    final_ub = np.full(m, np.nan)
    final_lb = np.full(m, np.nan)
    direction = np.ones(m, dtype=int)
    st = np.full(m, np.nan)
    for i in range(m):
        if np.isnan(atr_[i]):
            continue
        ub = hl2[i] + mult * atr_[i]
        lb = hl2[i] - mult * atr_[i]
        if i > 0 and not np.isnan(final_ub[i - 1]):
            final_ub[i] = ub if (ub < final_ub[i - 1] or c[i - 1] > final_ub[i - 1]) else final_ub[i - 1]
            final_lb[i] = lb if (lb > final_lb[i - 1] or c[i - 1] < final_lb[i - 1]) else final_lb[i - 1]
        else:
            final_ub[i], final_lb[i] = ub, lb
        if i > 0 and not np.isnan(st[i - 1]):
            if st[i - 1] == final_ub[i - 1]:
                direction[i] = -1 if c[i] <= final_ub[i] else 1
            else:
                direction[i] = 1 if c[i] >= final_lb[i] else -1
        else:
            direction[i] = 1 if c[i] >= hl2[i] else -1
        st[i] = final_lb[i] if direction[i] == 1 else final_ub[i]
    return {"direction": pd.Series(direction, index=_series(close).index),
            "level": pd.Series(st, index=_series(close).index)}


def swing_levels(high, low, close, window: int = 5, lookback: int = 120, max_levels: int = 6) -> dict:
    """Pivot-based support/resistance clustering."""
    h, l, c = _series(high), _series(low), _series(close)
    tail = min(len(c), lookback)
    h, l, c = h.tail(tail), l.tail(tail), c.tail(tail)
    highs = h[(h == h.rolling(2 * window + 1, center=True, min_periods=1).max())].dropna()
    lows = l[(l == l.rolling(2 * window + 1, center=True, min_periods=1).min())].dropna()
    last = float(c.iloc[-1])
    resist = sorted({round(float(x), 2) for x in highs if x > last})
    support = sorted({round(float(x), 2) for x in lows if x < last}, reverse=True)

    def cluster(vals):
        out: list[float] = []
        for v in vals:
            if out and abs(v - out[-1]) / max(out[-1], 1e-9) < 0.004:
                out[-1] = round((out[-1] + v) / 2.0, 2)
            else:
                out.append(v)
        return out

    return {
        "resistance": cluster(resist)[:max_levels],
        "support": cluster(support)[:max_levels],
        "nearest_support": cluster(support)[0] if support else None,
        "nearest_resistance": cluster(resist)[0] if resist else None,
        "range_high": float(h.max()),
        "range_low": float(l.min()),
    }


def candle_pattern(bars: list[dict]) -> str | None:
    """Pattern on the last completed candle. Returns name or None."""
    if len(bars) < 2:
        return None
    prev, cur = bars[-2], bars[-1]
    o, c, h, l = cur["o"], cur["c"], cur["h"], cur["l"]
    po, pc = prev["o"], prev["c"]
    body = abs(c - o)
    rng = max(h - l, 1e-9)
    upper_wick = h - max(o, c)
    lower_wick = min(o, c) - l
    if body / rng < 0.08:
        return "DOJI"
    if c > o and pc < po and o <= pc and c >= po:
        return "BULLISH_ENGULFING"
    if c < o and pc > po and o >= pc and c <= po:
        return "BEARISH_ENGULFING"
    if lower_wick >= 2.0 * body and upper_wick <= body and c >= o:
        return "HAMMER"
    if upper_wick >= 2.0 * body and lower_wick <= body and c <= o:
        return "SHOOTING_STAR"
    return None


def compute_snapshot(bars: list[dict], timeframe: str = "1d", intraday_bars: list[dict] | None = None) -> dict:
    """Full indicator snapshot over a bar series (oldest → newest).

    bars: [{ts, o, h, l, c, v}]
    Raises EngineError INSUFFICIENT_DATA when fewer than 60 bars.
    """
    if not bars or len(bars) < 60:
        raise EngineError("INSUFFICIENT_DATA", f"need >= 60 bars, got {len(bars or [])}")
    df = pd.DataFrame(bars)
    c, h, l, v = _series(df["c"]), _series(df["h"]), _series(df["l"]), _series(df["v"])

    rsi14 = rsi(c, 14)
    mac = macd(c)
    bb = bollinger(c, 20, 2.0)
    adx_ = adx(h, l, c, 14)
    atr14 = atr(h, l, c, 14)
    st = supertrend(h, l, c, 10, 3.0)
    ema20, ema50 = ema(c, 20), ema(c, 50)
    sma200 = sma(c, 200) if len(c) >= 200 else None
    levels = swing_levels(h, l, c)
    pattern = candle_pattern(bars)

    last = float(c.iloc[-1])
    hi20 = float(h.tail(20).max())
    lo20 = float(l.tail(20).min())
    vol_ratio = float(v.iloc[-1] / max(v.tail(20).mean(), 1e-9))
    vwap_last = None
    if intraday_bars:
        vw = vwap(intraday_bars)
        if len(vw) and not np.isnan(vw.iloc[-1]):
            vwap_last = float(vw.iloc[-1])

    def f(x):
        if x is None:
            return None
        v_ = float(x)
        return None if np.isnan(v_) else round(v_, 4)

    return {
        "timeframe": timeframe,
        "data_points": int(len(bars)),
        "last_ts": str(df["ts"].iloc[-1]),
        "close": round(last, 2),
        "open": round(float(df["o"].iloc[-1]), 2),
        "high": round(float(h.iloc[-1]), 2),
        "low": round(float(l.iloc[-1]), 2),
        "volume": float(v.iloc[-1]),
        "rsi14": f(rsi14.iloc[-1]),
        "macd": {"macd": f(mac["macd"].iloc[-1]), "signal": f(mac["signal"].iloc[-1]),
                 "hist": f(mac["hist"].iloc[-1]),
                 "hist_prev": f(mac["hist"].iloc[-2])},
        "ema20": f(ema20.iloc[-1]), "ema50": f(ema50.iloc[-1]),
        "sma200": f(sma200.iloc[-1]) if sma200 is not None else None,
        "trend_ema": "UP" if ema20.iloc[-1] > ema50.iloc[-1] else "DOWN",
        "adx14": f(adx_["adx"].iloc[-1]),
        "plus_di": f(adx_["plus_di"].iloc[-1]),
        "minus_di": f(adx_["minus_di"].iloc[-1]),
        "atr14": f(atr14.iloc[-1]),
        "atr_pct": f(atr14.iloc[-1] / last * 100.0),
        "bb": {"upper": f(bb["upper"].iloc[-1]), "mid": f(bb["mid"].iloc[-1]),
               "lower": f(bb["lower"].iloc[-1]), "pctb": f(bb["pctb"].iloc[-1]),
               "width_pct": f(bb["width_pct"].iloc[-1])},
        "supertrend": {"direction": int(st["direction"].iloc[-1]), "level": f(st["level"].iloc[-1])},
        "vwap": round(vwap_last, 2) if vwap_last else None,
        "swing_levels": levels,
        "pattern": pattern,
        "ret_5d": f(c.pct_change(5).iloc[-1] * 100.0),
        "ret_20d": f(c.pct_change(20).iloc[-1] * 100.0),
        "ret_60d": f(c.pct_change(60).iloc[-1] * 100.0) if len(c) >= 61 else None,
        "vol_ratio_20": round(vol_ratio, 2),
        "dist_hi20_pct": f((hi20 - last) / last * 100.0),
        "dist_lo20_pct": f((last - lo20) / last * 100.0),
    }


def multi_timeframe_confluence(snapshots: dict[str, dict]) -> dict:
    """Feature-4 lite: aggregate trend alignment across timeframe snapshots.

    snapshots: {"1d": {...}, "1w": {...}} each with trend_ema / supertrend.
    Returns alignment score (-100..100) and conflicts list. Never a buy/sell
    signal by itself — an input to the committee.
    """
    score = 0.0
    used = 0.0
    conflicts: list[str] = []
    prev_dir = None
    for tf in ["1w", "1d", "1h", "15m"]:
        s = snapshots.get(tf)
        if not s:
            continue
        d = 1 if s.get("trend_ema") == "UP" else -1
        st_d = (s.get("supertrend") or {}).get("direction", 0)
        weight = {"1w": 3, "1d": 2, "1h": 1, "15m": 1}[tf]
        score += d * weight + (st_d * weight) / 2.0
        used += weight
        if prev_dir is not None and d != prev_dir:
            conflicts.append(f"{tf}: trend diverges from higher timeframe")
        prev_dir = d
    alignment = int(score / max(used, 1) * 100) if used else 0
    return {"alignment_score": alignment, "conflicts": conflicts,
            "timeframes_used": [k for k in ["1w", "1d", "1h", "15m"] if k in snapshots],
            "note": "Agreement across timeframes does NOT imply profitability; conflicting signals reduce setup quality."}
