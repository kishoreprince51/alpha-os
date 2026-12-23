"""Indicator catalog: metadata, original/adapted source refs and a compute callable.

Every indicator record keeps provenance and is validated independently of any
strategy. Built-ins are native implementations; imported indicators can be
registered with their source URL/license after the license gate passes.
"""
from __future__ import annotations

import math
from typing import Any, Callable

import numpy as np
import pandas as pd

CATEGORY = ("TREND", "MOMENTUM", "VOLATILITY", "VOLUME", "STRUCTURE", "OTHER")


def _ema(s: pd.Series, n: int) -> pd.Series:
    return s.ewm(span=n, adjust=False).mean()


def sma(df: pd.DataFrame, p: dict) -> pd.Series:
    n = int(p.get("window", 20))
    return df["c"].rolling(n).mean()


def ema(df: pd.DataFrame, p: dict) -> pd.Series:
    n = int(p.get("window", 20))
    return _ema(df["c"].astype(float), n)


def rsi(df: pd.DataFrame, p: dict) -> pd.Series:
    n = int(p.get("window", 14))
    d = df["c"].astype(float).diff()
    gain = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    loss = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    rs = gain / loss.replace(0, np.nan)
    out = 100 - 100 / (1 + rs)
    # RSI conventions: no losses with gains => 100; perfectly flat => 50 (neutral)
    out = out.where(~((loss == 0) & (gain > 0)), 100.0)
    out = out.where(~((loss == 0) & (gain == 0)), 50.0)
    return out


def atr(df: pd.DataFrame, p: dict) -> pd.Series:
    n = int(p.get("window", 14))
    h, l, c = df["h"].astype(float), df["l"].astype(float), df["c"].astype(float)
    prev = c.shift(1)
    tr = pd.concat([h - l, (h - prev).abs(), (l - prev).abs()], axis=1).max(axis=1)
    return tr.ewm(alpha=1 / n, adjust=False).mean()


def bbands(df: pd.DataFrame, p: dict) -> pd.DataFrame:
    n = int(p.get("window", 20))
    k = float(p.get("k", 2.0))
    c = df["c"].astype(float)
    mid = c.rolling(n).mean()
    sd = c.rolling(n).std()
    return pd.DataFrame({"upper": mid + k * sd, "mid": mid, "lower": mid - k * sd}, index=df.index)


def macd(df: pd.DataFrame, p: dict) -> pd.DataFrame:
    c = df["c"].astype(float)
    fast, slow, sig = int(p.get("fast", 12)), int(p.get("slow", 26)), int(p.get("signal", 9))
    line = _ema(c, fast) - _ema(c, slow)
    signal = _ema(line, sig)
    return pd.DataFrame({"macd": line, "signal": signal, "hist": line - signal}, index=df.index)


def stochastic(df: pd.DataFrame, p: dict) -> pd.DataFrame:
    k, d = int(p.get("k", 14)), int(p.get("d", 3))
    h, l, c = df["h"].astype(float), df["l"].astype(float), df["c"].astype(float)
    low, high = l.rolling(k).min(), h.rolling(k).max()
    kk = (c - low) / (high - low).replace(0, np.nan) * 100
    return pd.DataFrame({"k": kk, "d": kk.rolling(d).mean()}, index=df.index)


def obv(df: pd.DataFrame, p: dict) -> pd.Series:
    c, v = df["c"].astype(float), df["v"].astype(float)
    return (np.sign(c.diff()).fillna(0) * v).cumsum()


_BUILTINS: dict[str, dict[str, Any]] = {
    "SMA": dict(name="Simple Moving Average", category="TREND", params={"window": 20}, outputs=["value"],
                warmup=20, compute=sma, description="Trailing simple mean of close."),
    "EMA": dict(name="Exponential Moving Average", category="TREND", params={"window": 20}, outputs=["value"],
                warmup=20, compute=ema, description="Trailing exponential mean of close."),
    "RSI": dict(name="Relative Strength Index", category="MOMENTUM", params={"window": 14}, outputs=["value"],
                warmup=14, compute=rsi, description="Wilder-style RSI, bounded 0..100."),
    "ATR": dict(name="Average True Range", category="VOLATILITY", params={"window": 14}, outputs=["value"],
                warmup=14, compute=atr, description="Wilder-style true range average."),
    "BBANDS": dict(name="Bollinger Bands", category="VOLATILITY", params={"window": 20, "k": 2.0},
                   outputs=["upper", "mid", "lower"], warmup=20, compute=bbands,
                   description="Mean ± k standard deviations."),
    "MACD": dict(name="MACD", category="MOMENTUM", params={"fast": 12, "slow": 26, "signal": 9},
                 outputs=["macd", "signal", "hist"], warmup=26, compute=macd, description="EMA difference and signal line."),
    "STOCH": dict(name="Stochastic Oscillator", category="MOMENTUM", params={"k": 14, "d": 3},
                  outputs=["k", "d"], warmup=14, compute=stochastic, description="Stochastic %K and %D."),
    "OBV": dict(name="On-Balance Volume", category="VOLUME", params={}, outputs=["value"],
                warmup=1, compute=obv, description="Cumulative signed volume."),
}


def _spec(indicator_id: str, meta: dict) -> dict:
    return {
        "indicator_id": indicator_id,
        "name": meta["name"],
        "source": meta.get("source", "native"),
        "license": meta.get("license", "MIT"),
        "category": meta["category"],
        "description": meta.get("description", ""),
        "params": dict(meta.get("params", {})),
        "outputs": list(meta.get("outputs", ["value"])),
        "warmup": int(meta.get("warmup", 0)),
        "timeframes": list(meta.get("timeframes", ["1m", "5m", "15m", "1h", "1d"])),
        "dependencies": list(meta.get("dependencies", [])),
        "validation_status": "NOT_VALIDATED",
        "compute": meta["compute"],
    }


class IndicatorCatalog:
    def __init__(self):
        self._by_id: dict[str, dict] = {}
        for iid, meta in _BUILTINS.items():
            self.register(iid, meta)

    def register(self, indicator_id: str, meta: dict) -> dict:
        if "compute" not in meta:
            raise ValueError("indicator requires a compute callable")
        if meta.get("category") not in CATEGORY:
            raise ValueError(f"unknown category {meta.get('category')}")
        spec = _spec(indicator_id, meta)
        self._by_id[indicator_id] = spec
        return spec

    def get(self, indicator_id: str) -> dict:
        if indicator_id not in self._by_id:
            raise KeyError(indicator_id)
        return self._by_id[indicator_id]

    def all(self) -> list[dict]:
        return list(self._by_id.values())

    def set_validation(self, indicator_id: str, status: str) -> None:
        self._by_id[indicator_id]["validation_status"] = status


def build_catalog() -> IndicatorCatalog:
    return IndicatorCatalog()
