"""Intraday multi-timeframe research (Alpha 3.0 §11).

Resamples base intraday bars (typically 5m) into 15m/30m/60m, computes an
indicator snapshot per timeframe, runs multi-timeframe confirmation and the
initial research scoring model (liquidity 20 / trend 20 / volume 15 /
technical 15 / market 10 / quant 10 / risk 10 = 100).

Honesty rules:
- 1m/3m cannot be derived from 5m bars: they are reported as UNAVAILABLE with
  the reason — never fabricated.
- A score is a RESEARCH RANKING, not a probability of profit.
- Every timeframe result carries its bar count and timestamp.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from . import EngineError, indicators  # same class object as alpha.EngineError


TIMEFRAMES = ["1m", "3m", "5m", "15m", "30m", "60m"]
_MINUTES = {"1m": 1, "3m": 3, "5m": 5, "15m": 15, "30m": 30, "60m": 60}


def _to_df(bars: list[dict]) -> pd.DataFrame:
    df = pd.DataFrame(bars)
    if df.empty:
        return df
    df["ts"] = pd.to_datetime(df["ts"])
    df = df.sort_values("ts").set_index("ts")
    return df


def resample(bars: list[dict], minutes: int) -> list[dict]:
    """Aggregate base bars into `minutes` buckets (ohlc v)."""
    if not bars or minutes <= 1:
        return []
    df = _to_df(bars)
    if df.empty:
        return []
    agg = df.resample(f"{minutes}min", label="left", closed="left").agg(
        {"o": "first", "h": "max", "l": "min", "c": "last", "v": "sum"}
    ).dropna(subset=["c"])
    out = []
    for ts, row in agg.iterrows():
        out.append({
            "ts": ts.isoformat(),
            "o": float(row["o"]), "h": float(row["h"]),
            "l": float(row["l"]), "c": float(row["c"]),
            "v": float(row["v"]),
        })
    return out


def timeframe_views(base_bars: list[dict], base_minutes: int = 5) -> dict:
    """Per-timeframe snapshot dictionary with honest availability notes."""
    views: dict[str, dict] = {}
    for tf in TIMEFRAMES:
        mins = _MINUTES[tf]
        if mins < base_minutes:
            views[tf] = {
                "available": False,
                "reason": f"cannot derive {tf} from {base_minutes}m stored bars — needs a finer data source",
                "bars": 0,
            }
            continue
        bars = list(base_bars) if mins == base_minutes else resample(base_bars, mins)
        if len(bars) < 60:
            views[tf] = {
                "available": False,
                "reason": f"only {len(bars)} {tf} bars (need >= 60 for a snapshot)",
                "bars": len(bars),
            }
            continue
        snap = indicators.compute_snapshot(bars, tf)
        views[tf] = {"available": True, "bars": len(bars), "snapshot": snap}
    return views


def research_score(views: dict, index_trend: str | None = None,
                   budget: dict | None = None) -> dict:
    """Initial research scoring model (weights per the spec). Deterministic,
    evidence-backed; every component reports its own inputs."""
    comps: dict[str, dict] = {}

    tf5 = views.get("5m") or views.get("15m") or {}
    snap = tf5.get("snapshot") if tf5.get("available") else None
    tf15 = views.get("15m", {})
    snap15 = tf15.get("snapshot") if tf15.get("available") else None

    # ── liquidity (0..20): volume presence + turnover proxy ──
    if snap:
        vr = max(0.0, min(3.0, snap.get("vol_ratio_20") or 1.0))
        comps["liquidity"] = {"score": round(6 + min(14, vr * 7), 1), "inputs": {"vol_ratio_20": snap.get("vol_ratio_20")}}
    else:
        comps["liquidity"] = {"score": 0, "inputs": {"note": "no 5m/15m snapshot"}}

    # ── trend and momentum (0..20): EMA alignment + ADX across 15m/5m ──
    if snap and snap15:
        up15 = snap15.get("trend_ema") == "UP"
        up5 = snap.get("trend_ema") == "UP"
        adx = max(0.0, min(50.0, snap.get("adx14") or 0))
        align = 12 if up15 == up5 else 4
        comps["trend_momentum"] = {"score": round(align + (adx / 50) * 8, 1), "inputs": {"trend_15m": snap15.get("trend_ema"), "trend_5m": snap.get("trend_ema"), "adx14": snap.get("adx14")}}
    elif snap:
        adx = max(0.0, min(50.0, snap.get("adx14") or 0))
        comps["trend_momentum"] = {"score": round(4 + (adx / 50) * 8, 1), "inputs": {"adx14": snap.get("adx14"), "note": "single timeframe only"}}
    else:
        comps["trend_momentum"] = {"score": 0, "inputs": {}}

    # ── volume (0..15) ──
    if snap:
        vr = max(0.0, min(4.0, snap.get("vol_ratio_20") or 0))
        comps["volume"] = {"score": round(min(15, vr * 4.5), 1), "inputs": {"vol_ratio_20": snap.get("vol_ratio_20")}}

    # ── technical setup (0..15): RSI zone + supertrend direction + BB pos ──
    if snap:
        s = 0
        rsi = snap.get("rsi14") or 50
        if 45 <= rsi <= 65:
            s += 5  # orderly trend zone
        st_dir = snap.get("supertrend", {}).get("direction")
        if st_dir == 1:
            s += 5
        pctb = snap.get("bb", {}).get("pctb")
        if pctb is not None and 0.3 <= pctb <= 0.9:
            s += 5
        comps["technical_setup"] = {"score": s, "inputs": {"rsi14": rsi, "supertrend_dir": st_dir, "bb_pctb": pctb}}

    # ── market and sector conditions (0..10): index trend + 15m agreement ──
    if index_trend:
        agree = (snap15 or snap or {}).get("trend_ema") == ("UP" if index_trend in ("UP", "BULLISH") else "DOWN")
        comps["market_conditions"] = {"score": 6 if agree else 2, "inputs": {"index_trend": index_trend, "aligns": agree}}
    else:
        comps["market_conditions"] = {"score": 0, "inputs": {"note": "index trend unavailable"}}

    # ── quantitative validation (0..10): return consistency z-test ──
    if snap:
        r5, r20 = snap.get("ret_5d"), snap.get("ret_20d")
        if r5 is not None and r20 is not None:
            consistent = (r5 > 0) == (r20 > 0)
            comps["quantitative"] = {"score": 6 if consistent else 2, "inputs": {"ret_5d": r5, "ret_20d": r20, "direction_consistent": consistent}}

    # ── risk feasibility (0..10): ATR% vs budget stop room ──
    if snap:
        atr_pct = snap.get("atr_pct") or 0
        stop_room_pct = 3.0
        if budget and budget.get("max_risk_per_position") and budget.get("daily_deployable"):
            # affordable stop distance given the per-position risk cap
            stop_room_pct = min(6.0, max(0.5, (budget["max_risk_per_position"] / budget["daily_deployable"]) * 100))
        feasible = atr_pct <= stop_room_pct
        comps["risk_feasibility"] = {"score": 7 if feasible else 2, "inputs": {"atr_pct": atr_pct, "stop_room_pct": round(stop_room_pct, 2), "feasible": feasible}}

    for k, w in [("liquidity", 20), ("trend_momentum", 20), ("volume", 15), ("technical_setup", 15), ("market_conditions", 10), ("quantitative", 10), ("risk_feasibility", 10)]:
        if k not in comps:
            comps[k] = {"score": 0, "inputs": {"note": "insufficient data — scored 0, never guessed"}}

    total = round(sum(c["score"] for c in comps.values()), 1)
    return {
        "components": comps,
        "total": min(100.0, total),
        "weights": {"liquidity": 20, "trend_momentum": 20, "volume": 15, "technical_setup": 15, "market_conditions": 10, "quantitative": 10, "risk_feasibility": 10},
        "note": "A score is a research ranking, not a probability of profit. Calibrate confidence against out-of-sample results.",
    }


def suite(base_bars: list[dict], base_minutes: int = 5,
          index_trend: str | None = None, budget: dict | None = None) -> dict:
    """Full intraday research suite for one instrument."""
    if not base_bars or len(base_bars) < 60:
        raise EngineError("INSUFFICIENT_DATA", f"need >= 60 base bars, got {len(base_bars or [])}")
    views = timeframe_views(base_bars, base_minutes)
    usable = {tf: v for tf, v in views.items() if v.get("available") and "snapshot" in v}
    confluence = indicators.multi_timeframe_confluence(
        {tf: v["snapshot"] for tf, v in usable.items()}) if usable else {"aligned": None, "note": "no usable timeframes"}
    return {
        "timeframes": views,
        "confluence": confluence,
        "score": research_score(views, index_trend, budget),
        "confirmation_rule": "15m for structure, 5m for setup, 1m/3m only for detail — never independent proof. Shorter timeframes do not imply higher accuracy.",
    }
