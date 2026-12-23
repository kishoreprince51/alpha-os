"""Market breadth indicators computed from real per-symbol OHLCV histories.

Pure deterministic calculations; no synthetic values. Symbols with missing or
insufficient data are reported explicitly rather than padded.
"""
from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Sequence


def _closes(bars: Sequence[Dict[str, Any]]) -> List[float]:
    out: List[float] = []
    for b in bars or []:
        c = b.get("c", b.get("close"))
        if isinstance(c, (int, float)) and not isinstance(c, bool) and math.isfinite(float(c)):
            out.append(float(c))
    return out


def _sma_last(closes: Sequence[float], period: int) -> Optional[float]:
    if period <= 0 or len(closes) < period:
        return None
    window = closes[-period:]
    return sum(window) / period


def _return_pct(closes: Sequence[float], lookback: int) -> Optional[float]:
    if lookback <= 0 or len(closes) <= lookback:
        return None
    prev = closes[-1 - lookback]
    if prev == 0:
        return None
    return (closes[-1] - prev) / prev * 100.0


def compute_breadth(
    symbol_bars: Dict[str, List[Dict[str, Any]]],
    *,
    lookback: int = 20,
    sma_short: int = 20,
    sma_long: int = 50,
    min_bars: int = 2,
) -> Dict[str, Any]:
    """Compute market breadth indicators from a symbol -> bars mapping.

    Returns availability, advancers/decliners/unchanged, advance-decline ratio,
    percent advancing, percent above short/long SMA, average return, and the
    list of symbols skipped for insufficient data. Empty input returns an
    explicit available=False result (never fabricated breadth).
    """
    if not isinstance(symbol_bars, dict) or not symbol_bars:
        return {
            "available": False,
            "reason": "no symbol histories supplied",
            "symbols_total": 0, "symbols_counted": 0, "skipped": [],
        }

    counted = 0
    adv = dec = unch = 0
    above_short = below_short = 0
    above_long = below_long = 0
    long_available = 0
    returns: List[float] = []
    skipped: List[Dict[str, str]] = []

    for symbol, bars in symbol_bars.items():
        closes = _closes(bars or [])
        if len(closes) < max(min_bars, 2):
            skipped.append({"symbol": str(symbol), "reason": "insufficient_bars"})
            continue
        r = _return_pct(closes, lookback)
        if r is None:
            skipped.append({"symbol": str(symbol), "reason": "insufficient_lookback_history"})
            continue
        counted += 1
        returns.append(r)
        if r > 0:
            adv += 1
        elif r < 0:
            dec += 1
        else:
            unch += 1

        s_short = _sma_last(closes, sma_short)
        if s_short is not None:
            if closes[-1] > s_short:
                above_short += 1
            else:
                below_short += 1
        s_long = _sma_last(closes, sma_long)
        if s_long is not None:
            long_available += 1
            if closes[-1] > s_long:
                above_long += 1
            else:
                below_long += 1

    if counted == 0:
        return {
            "available": False,
            "reason": "no symbol had enough history for breadth",
            "symbols_total": len(symbol_bars), "symbols_counted": 0, "skipped": skipped,
        }

    short_total = above_short + below_short
    long_total = above_long + below_long
    return {
        "available": True,
        "lookback": lookback,
        "symbols_total": len(symbol_bars),
        "symbols_counted": counted,
        "advancers": adv,
        "decliners": dec,
        "unchanged": unch,
        "advance_decline_ratio": round(adv / dec, 4) if dec else None,
        "breadth_pct_positive": round(adv / counted * 100.0, 2),
        "avg_return_pct": round(sum(returns) / len(returns), 4),
        "sma_short_period": sma_short,
        "sma_long_period": sma_long,
        "pct_above_sma_short": round(above_short / short_total * 100.0, 2) if short_total else None,
        "pct_above_sma_long": round(above_long / long_total * 100.0, 2) if long_total else None,
        "sma_short_symbols": short_total,
        "sma_long_symbols": long_total,
        "skipped": skipped,
        "note": "computed only from supplied histories; skipped symbols are listed, not filled",
    }


def advance_decline_line(breadth_series: Sequence[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Cumulative advance-decline line from a chronological breadth series.

    Each item must contain either (date/ts, advancers, decliners) or a nested
    ``breadth`` object. Items marked unavailable are skipped, not treated as 0.
    """
    out: List[Dict[str, Any]] = []
    cum = 0
    for item in breadth_series or []:
        if not isinstance(item, dict):
            continue
        src = item.get("breadth") if isinstance(item.get("breadth"), dict) else item
        if not src.get("available", True):
            continue
        adv, dec = src.get("advancers"), src.get("decliners")
        if not isinstance(adv, (int, float)) or not isinstance(dec, (int, float)):
            continue
        cum += int(adv) - int(dec)
        out.append({
            "ts": item.get("ts") or item.get("date"),
            "net_advances": int(adv) - int(dec),
            "ad_line": cum,
        })
    return out
