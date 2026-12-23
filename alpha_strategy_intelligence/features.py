"""Point-in-time research feature store.

All features are computed from bars up to and including index i. Nothing uses
future bars. Optional options/fundamental features are attached only when the
caller supplies a point-in-time dictionary; no value is ever forward-filled
from a later publication.
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

TECHNICAL_FEATURES = (
    "ret_1", "ret_5", "volatility_20",
    "sma_ratio_20", "ema_ratio_50",
    "rsi_14", "macd_hist", "adx_14", "atr_pct",
    "bb_width_20", "bb_position_20", "stoch_k_14", "stoch_d_3",
    "vwap_distance_pct", "obv_slope_10", "momentum_10", "roc_10",
    "volume_ratio_20", "volume_change", "gap_prev",
)

OPTIONS_FEATURES = ("iv", "iv_rank", "delta", "gamma", "theta", "vega",
                    "oi", "oi_change", "pcr", "iv_skew", "term_slope", "expiry_days")

FUNDAMENTAL_FEATURES = ("revenue_growth", "earnings_growth", "roe",
                        "debt_to_equity", "valuation_pe", "profitability",
                        "sector_relative_valuation")

MARKET_FEATURES = ("market_breadth", "sector_strength", "index_relative_return",
                   "liquidity_adv", "spread_bps")


def _rsi(close: pd.Series, n: int = 14) -> pd.Series:
    delta = close.diff()
    gain = delta.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    loss = (-delta.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    rs = gain / loss.replace(0, np.nan)
    return 100 - (100 / (1 + rs))


def _atr(high, low, close, n: int = 14) -> pd.Series:
    prev = close.shift(1)
    tr = pd.concat([high - low, (high - prev).abs(), (low - prev).abs()], axis=1).max(axis=1)
    return tr.ewm(alpha=1 / n, adjust=False).mean()


def _adx(high, low, close, n: int = 14) -> pd.Series:
    up = high.diff()
    down = -low.diff()
    plus_dm = np.where((up > down) & (up > 0), up, 0.0)
    minus_dm = np.where((down > up) & (down > 0), down, 0.0)
    atr = _atr(high, low, close, n)
    plus_di = 100 * pd.Series(plus_dm, index=close.index).ewm(alpha=1 / n, adjust=False).mean() / atr.replace(0, np.nan)
    minus_di = 100 * pd.Series(minus_dm, index=close.index).ewm(alpha=1 / n, adjust=False).mean() / atr.replace(0, np.nan)
    dx = (plus_di - minus_di).abs() / (plus_di + minus_di).replace(0, np.nan) * 100
    return dx.ewm(alpha=1 / n, adjust=False).mean()


def _ema(s: pd.Series, n: int) -> pd.Series:
    return s.ewm(span=n, adjust=False).mean()


def build_technical_features(bars: list[dict]) -> pd.DataFrame:
    """Return a DataFrame indexed by bar ts. Rows with insufficient history
    contain NaN (never back-filled)."""
    df = pd.DataFrame(bars)
    for col in ("ts", "o", "h", "l", "c", "v"):
        if col not in df.columns:
            if col == "ts":
                raise ValueError("bars require 'ts'")
            df[col] = np.nan
    df = df.sort_values("ts").reset_index(drop=True)
    c, h, l, v = df["c"].astype(float), df["h"].astype(float), df["l"].astype(float), df["v"].astype(float)

    out = pd.DataFrame({"ts": df["ts"]})
    out["ret_1"] = c.pct_change(1)
    out["ret_5"] = c.pct_change(5)
    out["volatility_20"] = c.pct_change().rolling(20).std() * math.sqrt(252)
    out["sma_ratio_20"] = c / c.rolling(20).mean() - 1
    out["ema_ratio_50"] = c / _ema(c, 50) - 1
    out["rsi_14"] = _rsi(c, 14)
    macd = _ema(c, 12) - _ema(c, 26)
    out["macd_hist"] = macd - _ema(macd, 9)
    out["adx_14"] = _adx(h, l, c, 14)
    atr = _atr(h, l, c, 14)
    out["atr_pct"] = atr / c
    ma20 = c.rolling(20).mean()
    sd20 = c.rolling(20).std()
    out["bb_width_20"] = (2 * sd20) / ma20
    out["bb_position_20"] = (c - (ma20 - 2 * sd20)) / ((4 * sd20).replace(0, np.nan))
    low14 = l.rolling(14).min()
    high14 = h.rolling(14).max()
    stoch_k = (c - low14) / (high14 - low14).replace(0, np.nan) * 100
    out["stoch_k_14"] = stoch_k
    out["stoch_d_3"] = stoch_k.rolling(3).mean()
    tp = (h + l + c) / 3
    out["vwap_distance_pct"] = c / tp.rolling(14).mean() - 1
    obv = (np.sign(c.diff()).fillna(0) * v).cumsum()
    out["obv_slope_10"] = obv.diff(10) / v.rolling(10).mean().replace(0, np.nan)
    out["momentum_10"] = c / c.shift(10) - 1
    out["roc_10"] = c.pct_change(10)
    out["volume_ratio_20"] = v / v.rolling(20).mean().replace(0, np.nan)
    out["volume_change"] = v.pct_change()
    out["gap_prev"] = df["o"].astype(float) / c.shift(1) - 1
    return out


def attach_context_features(df: pd.DataFrame, context: list[dict] | None) -> pd.DataFrame:
    """Attach optional point-in-time options/fundamental/market features.

    `context[i]` must already be point-in-time (known at ts[i]); missing keys
    become NaN. Never forward-fill across timestamps.
    """
    out = df.copy()
    for name in OPTIONS_FEATURES + FUNDAMENTAL_FEATURES + MARKET_FEATURES:
        out[name] = np.nan
    if not context:
        return out
    if len(context) != len(out):
        raise ValueError("context must align 1:1 with bars")
    for i, row in enumerate(context):
        if not isinstance(row, dict):
            continue
        for name in OPTIONS_FEATURES + FUNDAMENTAL_FEATURES + MARKET_FEATURES:
            val = row.get(name)
            if val is not None:
                try:
                    out.at[i, name] = float(val)
                except (TypeError, ValueError):
                    pass
    return out


def feature_names(present_only: bool = False, df: pd.DataFrame | None = None) -> list[str]:
    names = list(TECHNICAL_FEATURES + OPTIONS_FEATURES + FUNDAMENTAL_FEATURES + MARKET_FEATURES)
    if present_only and df is not None:
        return [n for n in names if n in df.columns and df[n].notna().any()]
    return names


def dataset_from_bars(bars: list[dict], context: list[dict] | None = None) -> dict:
    """Build a point-in-time feature dataset from OHLCV bars."""
    df = build_technical_features(bars)
    df = attach_context_features(df, context)
    # Drop rows that have no usable technical history (warm-up), never fill.
    ready = df.dropna(subset=["ret_1", "rsi_14", "atr_pct"]).reset_index(drop=True)
    return {
        "rows": len(ready),
        "feature_names": feature_names(present_only=True, df=ready),
        "data": ready,
        "lookahead_guard": "rolling/trailing only; context must be point-in-time",
    }
