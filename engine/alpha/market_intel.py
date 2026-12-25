"""Unified Market Intelligence engine (Module D).

Deterministic aggregation over the local labeled bar data:
  - index overview (close, change, returns, trend, data timestamp)
  - market breadth (reuses alpha.breadth.compute_breadth)
  - new highs / new lows (prior-window comparison, no look-ahead)
  - volume participation (last volume vs prior-20d average)
  - sector aggregation, relative strength and rotation ranking
  - market regime with confidence, methodology, timestamp and a descriptive
    historical validation (reuses alpha.regime.classify)
  - institutional activity block (honest UNAVAILABLE — no free compliant feed)
  - deterministic markdown reports for the AI office

No fabricated values: any section without enough data returns available=False
with the reason. Output carries a data label in every payload.
"""
from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any

import pandas as pd

from . import EngineError
from . import indicators as ind
from . import regime as regime_mod
from .breadth import compute_breadth

DATA_LABEL = "DERIVED_FROM_LOCAL_BARS"
REPORT_KINDS = (
    "PRE_MARKET", "INTRADAY", "POST_MARKET", "WEEKLY_REVIEW",
    "SECTOR_ROTATION", "FNO_POSITIONING",
)


def _to_df(bars: list[dict] | None) -> pd.DataFrame | None:
    if not bars or len(bars) < 2:
        return None
    try:
        df = pd.DataFrame(bars).sort_values("ts").reset_index(drop=True)
        for col in ("o", "h", "l", "c", "v"):
            if col not in df.columns:
                return None
        for col in ("o", "h", "l", "c", "v"):
            df[col] = pd.to_numeric(df[col], errors="coerce")
        if df[["o", "h", "l", "c", "v"]].tail(2).isna().any().any():
            return None
        return df
    except Exception:
        return None


def _ret_pct(c: pd.Series, n: int) -> float | None:
    if len(c) <= n:
        return None
    prev = float(c.iloc[-1 - n])
    if prev == 0:
        return None
    return round((float(c.iloc[-1]) / prev - 1.0) * 100.0, 2)


def _index_snapshot(symbol: str, df: pd.DataFrame) -> dict:
    c = df["c"]
    last, prev = float(c.iloc[-1]), float(c.iloc[-2])
    e20, e50 = ind.ema(c, 20), ind.ema(c, 50)
    if e20.iloc[-1] > e50.iloc[-1] and last > e20.iloc[-1]:
        trend = "UP"
    elif e20.iloc[-1] < e50.iloc[-1] and last < e20.iloc[-1]:
        trend = "DOWN"
    else:
        trend = "SIDEWAYS"
    return {
        "symbol": symbol,
        "close": round(last, 2),
        "change_pct": round((last / prev - 1.0) * 100.0, 2) if prev else None,
        "ret_5d_pct": _ret_pct(c, 5),
        "ret_20d_pct": _ret_pct(c, 20),
        "ret_60d_pct": _ret_pct(c, 60),
        "trend": trend,
        "ema20": round(float(e20.iloc[-1]), 2),
        "ema50": round(float(e50.iloc[-1]), 2),
        "last_ts": str(df["ts"].iloc[-1]),
        "data_points": int(len(df)),
    }


def _high_low_stats(dfs: dict[str, pd.DataFrame]) -> dict:
    nh = nl = nh20 = nl20 = counted = 0
    skipped: list[dict] = []
    for sym, df in dfs.items():
        if df is None or len(df) < 30:
            skipped.append({"symbol": sym, "reason": "insufficient_bars"})
            continue
        counted += 1
        win = min(len(df), 253)
        if win >= 30:
            prior_hi = float(df["h"].iloc[-win:-1].max())
            prior_lo = float(df["l"].iloc[-win:-1].min())
            if float(df["h"].iloc[-1]) >= prior_hi:
                nh += 1
            if float(df["l"].iloc[-1]) <= prior_lo:
                nl += 1
        prior_hi20 = float(df["h"].iloc[-21:-1].max())
        prior_lo20 = float(df["l"].iloc[-21:-1].min())
        if float(df["h"].iloc[-1]) >= prior_hi20:
            nh20 += 1
        if float(df["l"].iloc[-1]) <= prior_lo20:
            nl20 += 1
    if counted == 0:
        return {"available": False, "reason": "no symbol had enough history", "skipped": skipped[:50]}
    return {
        "available": True,
        "symbols_counted": counted,
        "new_highs_52w": nh, "new_lows_52w": nl,
        "new_highs_20d": nh20, "new_lows_20d": nl20,
        "method": "today's high/low compared with the prior 252-bar (52w) / 20-bar extreme; current bar excluded from the reference window",
        "skipped": skipped[:50],
    }


def _volume_stats(dfs: dict[str, pd.DataFrame]) -> dict:
    ratios: list[float] = []
    above = 0
    for df in dfs.values():
        if df is None or len(df) < 21:
            continue
        avg = float(df["v"].iloc[-21:-1].mean())
        if avg <= 0:
            continue
        ratio = float(df["v"].iloc[-1]) / avg
        ratios.append(ratio)
        if ratio > 1.0:
            above += 1
    if not ratios:
        return {"available": False, "reason": "no symbol had enough volume history"}
    return {
        "available": True,
        "symbols_counted": len(ratios),
        "avg_volume_ratio": round(sum(ratios) / len(ratios), 2),
        "pct_symbols_above_avg_volume": round(above / len(ratios) * 100.0, 1),
        "method": "last volume divided by the prior 20-bar average volume",
    }


def _sector_stats(dfs: dict[str, pd.DataFrame], sectors: dict[str, str] | None,
                  index_ret_pct: float | None, lookback: int) -> dict:
    groups: dict[str, dict] = {}
    for sym, df in dfs.items():
        if df is None or len(df) <= lookback:
            continue
        sector = str((sectors or {}).get(sym) or "UNCLASSIFIED")
        r = (float(df["c"].iloc[-1]) / float(df["c"].iloc[-1 - lookback]) - 1.0) * 100.0
        g = groups.setdefault(sector, {"symbols": 0, "returns": [], "advancers": 0, "above_sma20": 0})
        g["symbols"] += 1
        g["returns"].append(r)
        if r > 0:
            g["advancers"] += 1
        if len(df) >= 20 and float(df["c"].iloc[-1]) > float(df["c"].tail(20).mean()):
            g["above_sma20"] += 1
    rows = []
    for sector, g in groups.items():
        avg = sum(g["returns"]) / len(g["returns"])
        rows.append({
            "sector": sector,
            "symbols": g["symbols"],
            "avg_return_pct": round(avg, 2),
            "advance_ratio": round(g["advancers"] / g["symbols"], 2),
            "pct_above_sma20": round(g["above_sma20"] / g["symbols"] * 100.0, 1),
            "relative_strength_vs_index_pct": (
                round(avg - index_ret_pct, 2) if index_ret_pct is not None else None),
        })
    rows.sort(key=lambda x: x["avg_return_pct"], reverse=True)
    for i, row in enumerate(rows):
        row["rank"] = i + 1
    if not rows:
        return {"available": False, "reason": "no symbol had enough history for sector aggregation"}
    return {
        "available": True,
        "lookback": lookback,
        "sectors": rows,
        "rotation": {
            "leaders": [r["sector"] for r in rows[:3]],
            "laggards": [r["sector"] for r in rows[-3:]],
            "note": "Sector rotation ranks trailing-return strength; it is descriptive, not a forecast.",
        },
        "note": "Sector classification comes from the local instrument master; returns are price-only.",
    }


def _regime_history_validation(index_df: pd.DataFrame, vix_df: pd.DataFrame | None,
                               step: int = 20, horizon: int = 5) -> dict:
    """Descriptive validation: classify past points with the same rule and
    measure the subsequent 5-bar index return. In-sample and non-predictive."""
    bars = index_df.to_dict("records")
    vix_bars = vix_df.to_dict("records") if vix_df is not None else None
    agg: dict[str, list[float]] = {}
    points = 0
    for i in range(220, len(bars) - horizon, max(1, step)):
        try:
            vix_slice = [v for v in vix_bars if str(v["ts"]) <= str(bars[i - 1]["ts"])] if vix_bars else None
            if vix_slice is not None and len(vix_slice) < 60:
                vix_slice = None
            r = regime_mod.classify(bars[:i], vix_slice)
        except Exception:
            continue
        fwd = (float(bars[i - 1 + horizon]["c"]) / float(bars[i - 1]["c"]) - 1.0) * 100.0
        agg.setdefault(r["regime"], []).append(fwd)
        points += 1
    by_regime = {}
    for reg, rets in agg.items():
        if not rets:
            continue
        by_regime[reg] = {
            "samples": len(rets),
            "mean_forward_5d_return_pct": round(sum(rets) / len(rets), 2),
            "positive_pct": round(sum(1 for x in rets if x > 0) / len(rets) * 100.0, 1),
        }
    return {
        "available": points > 0,
        "points": points,
        "horizon_bars": horizon,
        "step_bars": step,
        "by_regime": by_regime,
        "note": ("In-sample descriptive check on the same index history using the same "
                 "classification rule. It is NOT a forecast and may overfit the sample."),
    }


def _regime_block(index_symbol: str, index_df: pd.DataFrame, vix_df: pd.DataFrame | None) -> dict:
    if index_df is None or len(index_df) < 210:
        return {"available": False, "reason": f"need >=210 index bars, got {len(index_df) if index_df is not None else 0}"}
    vix_bars = vix_df.to_dict("records") if vix_df is not None else None
    r = regime_mod.classify(index_df.to_dict("records"), vix_bars)
    # Deterministic heuristic confidence (documented, not a probability).
    try:
        c = index_df["c"]
        e50 = float(ind.ema(c, 50).iloc[-1])
        e200 = float(ind.ema(c, 200).iloc[-1])
        last = float(c.iloc[-1])
        gap_pct = abs(e50 - e200) / e200 * 100.0 if e200 else 0.0
        trend_clear = bool(r.get("trend_up") or r.get("trend_down"))
        confidence = 45.0 + min(gap_pct * 3.0, 30.0) + (10.0 if trend_clear else 0.0)
        if r.get("vol_state") in ("HIGH", "EXTREME"):
            confidence += 5.0
        if r.get("vix") is None:
            confidence -= 10.0
        confidence = max(25.0, min(95.0, confidence))
    except Exception:
        confidence = 50.0
        gap_pct = None
    validation = _regime_history_validation(index_df, vix_df)
    return {
        **r,
        "available": True,
        "symbol": index_symbol,
        "confidence": round(confidence, 1),
        "confidence_basis": ("heuristic from EMA50/EMA200 separation, trend clarity and volatility state — "
                             "not a probability of future returns"),
        "ema_separation_pct": round(gap_pct, 2) if gap_pct is not None else None,
        "methodology": {
            "inputs": ["NIFTY index EMA50/EMA200/price", "60-day and 5-day return", "India VIX level and percentile"],
            "rules": ["VIX > 25 -> CRISIS", "VIX > 18 -> HIGH_VOLATILITY",
                      "EMA50 > EMA200 and price > EMA50 and 60d return > 5% -> BULL_TRENDING",
                      "EMA50 < EMA200 and price < EMA50 and 60d return < -5% -> BEAR_TRENDING",
                      "VIX < 11 -> LOW_VOLATILITY_CRUSH", "otherwise SIDEWAYS"],
            "model": "transparent rule-based classifier (no black-box ML)",
        },
        "as_of": str(index_df["ts"].iloc[-1]),
        "computed_at": datetime.now(timezone.utc).isoformat(),
        "historical_validation": validation,
    }


def build_intelligence(indices: dict[str, list[dict]], universe: dict[str, list[dict]], *,
                       sectors: dict[str, str] | None = None,
                       vix_bars: list[dict] | None = None,
                       lookback: int = 20,
                       generated_at: str | None = None) -> dict:
    """Build the unified market-intelligence payload from labeled bars."""
    indices = indices or {}
    universe = universe or {}
    index_dfs = {sym: _to_df(bars) for sym, bars in indices.items()}
    index_dfs = {sym: df for sym, df in index_dfs.items() if df is not None}
    uni_dfs = {sym: _to_df(bars) for sym, bars in universe.items()}
    uni_dfs = {sym: df for sym, df in uni_dfs.items() if df is not None}
    vix_df = _to_df(vix_bars)

    index_overview = sorted(
        (_index_snapshot(sym, df) for sym, df in index_dfs.items()),
        key=lambda x: x["symbol"],
    )

    # primary index: prefer NIFTY50, else the first index available
    primary_sym = next((s for s in ("NIFTY50", "NIFTY", "BANKNIFTY") if s in index_dfs),
                       next(iter(index_dfs), None))
    primary_df = index_dfs.get(primary_sym) if primary_sym else None
    primary_ret = None
    if primary_df is not None:
        primary_ret = _ret_pct(primary_df["c"], lookback)

    breadth = compute_breadth(universe, lookback=lookback)
    highs_lows = _high_low_stats(uni_dfs)
    volume = _volume_stats(uni_dfs)
    sector_stats = _sector_stats(uni_dfs, sectors, primary_ret, lookback)
    regime_block = (_regime_block(primary_sym, primary_df, vix_df)
                    if primary_df is not None else {"available": False, "reason": "no index history supplied"})

    # data freshness: newest bar timestamp across supplied histories
    stamps = []
    for df in list(index_dfs.values()) + list(uni_dfs.values()):
        try:
            stamps.append(str(df["ts"].iloc[-1]))
        except Exception:
            pass
    fresh_until = max(stamps) if stamps else None

    return {
        "label": DATA_LABEL,
        "generated_at": generated_at or datetime.now(timezone.utc).isoformat(),
        "lookback": lookback,
        "data_freshness": {
            "latest_bar_ts": fresh_until,
            "index_symbols": len(index_dfs),
            "universe_symbols": len(uni_dfs),
            "universe_symbols_skipped": max(0, len(universe) - len(uni_dfs)),
            "source": "local PriceBar store (labeled MOCK / TEJHQ)",
        },
        "indices": {"available": bool(index_overview), "rows": index_overview},
        "primary_index": primary_sym,
        "breadth": breadth,
        "highs_lows": highs_lows,
        "volume_participation": volume,
        "sectors": sector_stats,
        "regime": regime_block,
        "institutional_activity": {
            "available": False,
            "reason": ("No free, legally accessible exchange-published FII/DII or derivatives "
                       "positioning feed is configured. Values are not fabricated or estimated."),
            "source": "NONE",
        },
        "limitations": [
            "All values are derived only from the supplied local bars; missing inputs are reported, not filled.",
            "Breadth and sector stats cover the local instrument universe, not every listed company.",
            "Regime labels describe past structure and do not predict future returns.",
            "FII/DII institutional activity is unavailable without a compliant data source.",
        ],
    }


def _fmt_pct(v: Any) -> str:
    if v is None:
        return "n/a"
    try:
        return f"{float(v):+.2f}%"
    except (TypeError, ValueError):
        return str(v)


def generate_report(kind: str, intel: dict, fno: dict | None = None,
                    generated_at: str | None = None) -> dict:
    """Deterministic markdown market report from an intelligence payload."""
    kind = str(kind or "").upper()
    if kind not in REPORT_KINDS:
        raise EngineError("BAD_INPUT", f"unknown report kind {kind!r}; available: {list(REPORT_KINDS)}")
    if not isinstance(intel, dict) or not intel:
        raise EngineError("BAD_INPUT", "intel payload required")
    now = generated_at or intel.get("generated_at") or datetime.now(timezone.utc).isoformat()
    titles = {
        "PRE_MARKET": "Pre-market briefing",
        "INTRADAY": "Intraday intelligence report",
        "POST_MARKET": "Post-market report",
        "WEEKLY_REVIEW": "Weekly market review",
        "SECTOR_ROTATION": "Sector rotation report",
        "FNO_POSITIONING": "F&O positioning report",
    }
    lines: list[str] = [f"# {titles[kind]}", "", f"_Generated (UTC): {now}_", ""]
    lines.append(f"**Data label:** {intel.get('label', DATA_LABEL)} — derived from local bars; not live market data.")
    lines.append("")

    # Indices
    idx = (intel.get("indices") or {}).get("rows") or []
    if idx:
        lines.append("## Index overview")
        lines.append("| Index | Close | Change | 5d | 20d | 60d | Trend | Bar ts |")
        lines.append("|---|---:|---:|---:|---:|---:|---|---|")
        for r in idx:
            lines.append(
                f"| {r.get('symbol')} | {r.get('close')} | {_fmt_pct(r.get('change_pct'))} | "
                f"{_fmt_pct(r.get('ret_5d_pct'))} | {_fmt_pct(r.get('ret_20d_pct'))} | "
                f"{_fmt_pct(r.get('ret_60d_pct'))} | {r.get('trend')} | {r.get('last_ts')} |")
        lines.append("")

    # Regime
    reg = intel.get("regime") or {}
    if reg.get("available"):
        lines.append("## Market regime")
        lines.append(f"- Regime: **{str(reg.get('regime', '')).replace('_', ' ')}** "
                     f"(volatility state: {reg.get('vol_state')}, confidence: {reg.get('confidence')})")
        lines.append(f"- Index close {reg.get('index_close')}, 60d return {_fmt_pct(reg.get('ret_60d_pct'))}, "
                     f"India VIX {reg.get('vix') if reg.get('vix') is not None else 'n/a'}")
        for reason in reg.get("reasons") or []:
            lines.append(f"- {reason}")
        val = reg.get("historical_validation") or {}
        if val.get("available"):
            lines.append(f"- Descriptive 5-bar forward check ({val.get('points')} past points):")
            for name, stats in (val.get("by_regime") or {}).items():
                lines.append(f"  - {str(name).replace('_', ' ')}: n={stats.get('samples')}, "
                             f"mean {_fmt_pct(stats.get('mean_forward_5d_return_pct'))}, "
                             f"positive {stats.get('positive_pct')}%")
        lines.append("")

    # Breadth
    br = intel.get("breadth") or {}
    if br.get("available"):
        lines.append("## Market breadth")
        lines.append(f"- Advancers {br.get('advancers')} / Decliners {br.get('decliners')} / "
                     f"Unchanged {br.get('unchanged')} across {br.get('symbols_counted')} symbols "
                     f"(\u20b9{br.get('lookback')}d lookback)")
        lines.append(f"- Advance/decline ratio: {br.get('advance_decline_ratio')} · "
                     f"breadth positive: {br.get('breadth_pct_positive')}% · "
                     f"above 20-SMA: {br.get('pct_above_sma_short')}%")
        hl = intel.get("highs_lows") or {}
        if hl.get("available"):
            lines.append(f"- New 52w highs/lows: {hl.get('new_highs_52w')}/{hl.get('new_lows_52w')} · "
                         f"20d highs/lows: {hl.get('new_highs_20d')}/{hl.get('new_lows_20d')}")
        vol = intel.get("volume_participation") or {}
        if vol.get("available"):
            lines.append(f"- Volume: average ratio {vol.get('avg_volume_ratio')}x; "
                         f"{vol.get('pct_symbols_above_avg_volume')}% of symbols above average")
        lines.append("")

    # Sectors
    sec = intel.get("sectors") or {}
    if sec.get("available"):
        lines.append("## Sector rotation")
        lines.append("| Rank | Sector | Avg return | RS vs index | Advance ratio | Above 20-SMA | Symbols |")
        lines.append("|---:|---|---:|---:|---:|---:|---:|")
        for r in sec.get("sectors") or []:
            lines.append(
                f"| {r.get('rank')} | {r.get('sector')} | {_fmt_pct(r.get('avg_return_pct'))} | "
                f"{_fmt_pct(r.get('relative_strength_vs_index_pct'))} | {r.get('advance_ratio')} | "
                f"{r.get('pct_above_sma20')}% | {r.get('symbols')} |")
        rot = sec.get("rotation") or {}
        if rot:
            lines.append("")
            lines.append(f"- Leaders: {', '.join(rot.get('leaders') or []) or 'n/a'} · "
                         f"Laggards: {', '.join(rot.get('laggards') or []) or 'n/a'}")
        lines.append("")

    # F&O positioning
    if kind == "FNO_POSITIONING":
        lines.append("## F&O positioning")
        if fno:
            m = fno.get("metrics") or {}
            lines.append(f"- Underlying: {fno.get('symbol')} (spot {fno.get('spot')}), source label: {fno.get('label', 'SIMULATED')}")
            lines.append(f"- PCR {m.get('pcr')} · max call OI strike {m.get('max_call_oi_strike')} · "
                         f"max put OI strike {m.get('max_put_oi_strike')} · ATM IV {m.get('atm_iv')}")
            mp = fno.get("maxPain") or {}
            if mp.get("max_pain_strike") is not None:
                lines.append(f"- Max-pain estimate (from OI): {mp.get('max_pain_strike')}")
            ob = (fno.get("oiBuildup") or {}).get("summary") or {}
            if ob:
                lines.append(f"- OI buildup summary: {ob}")
            lines.append("- Note: option-chain figures are DERIVED / SIMULATED research data, not exchange-published live values.")
        else:
            lines.append("- No option-chain data supplied. Section left empty rather than fabricated.")
        lines.append("")

    inst = intel.get("institutional_activity") or {}
    lines.append("## Institutional activity")
    if inst.get("available"):
        lines.append("- See source data.")
    else:
        lines.append(f"- UNAVAILABLE: {inst.get('reason', 'no compliant source configured')}")
    lines.append("")

    lim = intel.get("limitations") or []
    if lim:
        lines.append("## Limitations")
        for item in lim:
            lines.append(f"- {item}")
        lines.append("")
    lines.append("_Research only — not investment advice. Deterministic report generated from stored data._")

    return {
        "kind": kind,
        "title": titles[kind],
        "body": "\n".join(lines),
        "generated_at": now,
        "data_label": intel.get("label", DATA_LABEL),
        "sections_present": [k for k in ("indices", "breadth", "sectors", "regime") if intel.get(k)],
        "limitations": lim,
    }
