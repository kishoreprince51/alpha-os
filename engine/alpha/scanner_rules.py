"""Advanced rule-based market scanner (Module A).

Deterministic evaluation of nested AND/OR scanner conditions over OHLCV bars.
Reuses the existing indicator implementations (alpha.indicators) and the
transparent composite ranking (alpha.scanner) — no second indicator library and
no second scoring model.

Ruleset grammar (JSON):
  group      := {"logic": "AND"|"OR", "conditions": [node, ...]}
  node       := group | condition
  condition  := {"type": "INDICATOR", "indicator": "...", "params": {...},
                 "operator": ">"|">="|"<"|"<="|"=="|"!="|"CROSS_ABOVE"|"CROSS_BELOW",
                 "value": number}
             |  {"type": "INDICATOR", ..., "operator": ..., "valueIndicator": {indicator, params}}
             |  {"type": "PRICE", "field": "close", "operator": ..., "value": number}
             |  {"type": "VOLUME", "lookback": 20, "operator": ..., "value": number}
             |  {"type": "RELATIVE_STRENGTH", "lookback": 20, "operator": ..., "value": number}
             |  {"type": "TIMEFRAME", "timeframe": "1w", "condition": condition|group}

Every evaluation reads only information available at the last closed bar.
CROSS_* compares the last two values of the series (no future data).
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from . import EngineError
from . import indicators as ind
from .scanner import DEFAULT_WEIGHTS, score_symbol

MAX_DEPTH = 5
MAX_CONDITIONS = 60
OPERATORS = {">", ">=", "<", "<=", "==", "!=", "CROSS_ABOVE", "CROSS_BELOW"}
TIMEFRAMES = {"1d", "1w", "1M"}


def _df(bars: list[dict], min_bars: int = 2) -> pd.DataFrame:
    if not bars or len(bars) < min_bars:
        raise EngineError("INSUFFICIENT_DATA", f"need >= {min_bars} bars, got {len(bars or [])}")
    df = pd.DataFrame(bars).sort_values("ts").reset_index(drop=True)
    for col in ("o", "h", "l", "c", "v"):
        if col not in df.columns:
            raise EngineError("BAD_INPUT", f"bar missing required column {col!r}")
        df[col] = pd.to_numeric(df[col], errors="coerce")
    if df[["o", "h", "l", "c", "v"]].tail(min_bars).isna().any().any():
        raise EngineError("BAD_INPUT", "bars contain non-numeric OHLCV values")
    return df


def _resample(df: pd.DataFrame, timeframe: str) -> pd.DataFrame | None:
    """Resample daily bars to weekly/monthly. Returns None when not derivable."""
    tf = (timeframe or "1d").strip()
    if tf == "1d":
        return df
    if tf not in TIMEFRAMES:
        return None
    try:
        raw_ts = df["ts"]
        if pd.api.types.is_numeric_dtype(raw_ts):
            dt = pd.to_datetime(raw_ts, unit="ms", utc=True, errors="coerce")
        else:
            dt = pd.to_datetime(raw_ts, utc=True, errors="coerce")
            if dt.isna().any():
                dt = pd.to_datetime(raw_ts, errors="coerce")
        if dt.isna().any():
            return None
        if getattr(dt.dt, "tz", None) is not None:
            dt = dt.dt.tz_localize(None)
        period = "W-SUN" if tf == "1w" else "M"
        key = dt.dt.to_period(period).astype(str)
        work = df.copy()
        work["_key"] = key.values
        work["_order"] = dt.values
        agg = work.groupby("_key", sort=True).agg(
            ts=("_order", "last"), o=("o", "first"), h=("h", "max"),
            l=("l", "min"), c=("c", "last"), v=("v", "sum"),
        ).reset_index(drop=True)
        if len(agg) < 2:
            return None
        agg["ts"] = pd.to_datetime(agg["ts"]).dt.strftime("%Y-%m-%d")
        return agg
    except Exception:
        return None


def _series(df: pd.DataFrame, indicator: str, params: dict | None = None) -> pd.Series:
    """Return a pandas Series for a named indicator (last value = current bar)."""
    name = str(indicator or "").upper()
    p = params or {}
    c, h, l, v = df["c"], df["h"], df["l"], df["v"]
    if name in ("CLOSE", "PRICE"):
        return c
    if name == "OPEN":
        return df["o"]
    if name == "HIGH":
        return h
    if name == "LOW":
        return l
    if name == "SMA":
        return ind.sma(c, int(p.get("period", 20)))
    if name == "EMA":
        return ind.ema(c, int(p.get("period", 20)))
    if name == "RSI":
        return ind.rsi(c, int(p.get("period", 14)))
    if name == "MACD":
        mac = ind.macd(c, int(p.get("fast", 12)), int(p.get("slow", 26)), int(p.get("signal", 9)))
        field = str(p.get("field", "macd")).lower()
        if field not in mac:
            raise EngineError("BAD_RULESET", f"MACD field must be macd|signal|hist, got {field!r}")
        return mac[field]
    if name == "ATR":
        return ind.atr(h, l, c, int(p.get("period", 14)))
    if name == "ADX":
        return ind.adx(h, l, c, int(p.get("period", 14)))["adx"]
    if name == "BB":
        bb = ind.bollinger(c, int(p.get("period", 20)), float(p.get("std", 2.0)))
        field = str(p.get("field", "pctb")).lower()
        if field not in bb:
            raise EngineError("BAD_RULESET", f"BB field must be mid|upper|lower|pctb|width_pct, got {field!r}")
        return bb[field]
    if name == "SUPERTREND":
        st = ind.supertrend(h, l, c, int(p.get("period", 10)), float(p.get("mult", 3.0)))
        field = str(p.get("field", "direction")).lower()
        return st["direction"] if field == "direction" else st["level"]
    if name == "VOLUME_RATIO":
        n = int(p.get("period", p.get("lookback", 20)))
        avg = v.shift(1).rolling(n).mean().replace(0.0, np.nan)
        return v / avg
    if name == "VOLATILITY_PCT":
        n = int(p.get("period", 14))
        return ind.atr(h, l, c, n) / c.replace(0.0, np.nan) * 100.0
    if name in ("RETURN_PCT", "PRICE_CHANGE_PCT"):
        n = int(p.get("period", p.get("lookback", 20)))
        return c.pct_change(n) * 100.0
    if name == "HIGHEST":
        n = int(p.get("period", 20))
        return h.shift(1).rolling(n).max()
    if name == "LOWEST":
        n = int(p.get("period", 20))
        return l.shift(1).rolling(n).min()
    if name == "DIST_HIGH_PCT":
        n = int(p.get("period", 20))
        hi = h.shift(1).rolling(n).max().replace(0.0, np.nan)
        return (c - hi) / hi * 100.0
    if name == "DIST_LOW_PCT":
        n = int(p.get("period", 20))
        lo = l.shift(1).rolling(n).min().replace(0.0, np.nan)
        return (c - lo) / lo * 100.0
    raise EngineError("BAD_RULESET", f"unsupported indicator {indicator!r}")


def _last(series: pd.Series) -> float | None:
    try:
        v = float(series.iloc[-1])
        return v if math.isfinite(v) else None
    except Exception:
        return None


def _prev(series: pd.Series) -> float | None:
    try:
        if len(series) < 2:
            return None
        v = float(series.iloc[-2])
        return v if math.isfinite(v) else None
    except Exception:
        return None


def _compare(left_cur: float | None, left_prev: float | None,
             operator: str, right_cur: float | None, right_prev: float | None) -> bool:
    if left_cur is None or right_cur is None:
        return False
    if operator == ">":
        return left_cur > right_cur
    if operator == ">=":
        return left_cur >= right_cur
    if operator == "<":
        return left_cur < right_cur
    if operator == "<=":
        return left_cur <= right_cur
    if operator == "==":
        return abs(left_cur - right_cur) < 1e-9
    if operator == "!=":
        return abs(left_cur - right_cur) >= 1e-9
    if operator in ("CROSS_ABOVE", "CROSS_BELOW"):
        if left_prev is None:
            return False
        if operator == "CROSS_ABOVE":
            if right_prev is not None:
                return left_prev <= right_prev and left_cur > right_cur
            return left_prev <= right_cur and left_cur > right_cur
        if right_prev is not None:
            return left_prev >= right_prev and left_cur < right_cur
        return left_prev >= right_cur and left_cur < right_cur
    raise EngineError("BAD_RULESET", f"unsupported operator {operator!r}")


def _count_conditions(node: Any) -> int:
    if not isinstance(node, dict):
        return 0
    if "conditions" in node:
        return sum(_count_conditions(c) for c in (node.get("conditions") or []))
    return 1


def _right_series(cond: dict, df: pd.DataFrame) -> pd.Series | None:
    if cond.get("valueIndicator"):
        vi = cond["valueIndicator"]
        return _series(df, vi.get("indicator"), vi.get("params") or {})
    return None


def _eval_condition(df: pd.DataFrame, index_df: pd.DataFrame | None, node: dict, depth: int) -> dict:
    if depth > MAX_DEPTH:
        raise EngineError("BAD_RULESET", f"ruleset nesting exceeds {MAX_DEPTH} levels")
    if not isinstance(node, dict):
        raise EngineError("BAD_RULESET", "condition must be an object")

    # ── group: nested AND/OR ────────────────────────────────────────────────
    if "conditions" in node:
        logic = str(node.get("logic", "AND")).upper()
        if logic not in ("AND", "OR"):
            raise EngineError("BAD_RULESET", f"group logic must be AND|OR, got {logic!r}")
        children = node.get("conditions") or []
        if not children:
            raise EngineError("BAD_RULESET", "group has no conditions")
        results = [_eval_condition(df, index_df, c, depth + 1) for c in children]
        passed = all(r["passed"] for r in results) if logic == "AND" else any(r["passed"] for r in results)
        return {
            "kind": "GROUP", "logic": logic, "passed": passed,
            "children": results,
            "label": f"({(' ' + logic + ' ').join(r['label'] for r in results)})",
        }

    ctype = str(node.get("type", "")).upper()

    # ── multi-timeframe wrapper ─────────────────────────────────────────────
    if ctype == "TIMEFRAME":
        tf = str(node.get("timeframe", "1w"))
        if tf not in TIMEFRAMES:
            raise EngineError("BAD_RULESET", f"timeframe must be one of {sorted(TIMEFRAMES)}, got {tf!r}")
        inner = node.get("condition")
        if not isinstance(inner, dict):
            raise EngineError("BAD_RULESET", "TIMEFRAME condition requires a nested 'condition'")
        rdf = _resample(df, tf) if tf != "1d" else df
        ridx = _resample(index_df, tf) if (index_df is not None and tf != "1d") else index_df
        if rdf is None:
            return {"kind": "TIMEFRAME", "timeframe": tf, "passed": False,
                    "label": f"{tf}: indicator", "actual": None, "threshold": None,
                    "operator": str(inner.get("operator", "")).upper(),
                    "detail": "TIMEFRAME_UNAVAILABLE (insufficient history to derive higher timeframe)"}
        sub = _eval_condition(rdf, ridx, inner, depth + 1)
        sub = dict(sub)
        sub["timeframe"] = tf
        sub["label"] = f"{tf}: {sub.get('label', inner.get('type', 'condition'))}"
        return sub

    op = str(node.get("operator", "")).upper()
    if op not in OPERATORS:
        raise EngineError("BAD_RULESET", f"unsupported operator {node.get('operator')!r}")

    # ── resolve left/right series ───────────────────────────────────────────
    if ctype == "PRICE":
        field = str(node.get("field", "close")).lower()
        if field not in ("open", "high", "low", "close"):
            raise EngineError("BAD_RULESET", f"PRICE field must be open|high|low|close, got {field!r}")
        left = df[{"open": "o", "high": "h", "low": "l", "close": "c"}[field]]
        label = f"price.{field}"
    elif ctype == "VOLUME":
        lookback = int(node.get("lookback", node.get("params", {}).get("lookback", 20)))
        left = _series(df, "VOLUME_RATIO", {"lookback": lookback})
        label = f"vol_ratio({lookback})"
    elif ctype == "RELATIVE_STRENGTH":
        if index_df is None or len(index_df) < 2 or len(index_df) < len(df):
            # index shorter than the symbol history is fine as long as both windows exist
            pass
        lookback = int(node.get("lookback", 20))
        if index_df is None or len(index_df) <= lookback or len(df) <= lookback:
            return {"kind": "RELATIVE_STRENGTH", "passed": False, "label": f"RS({lookback}d)",
                    "actual": None, "threshold": node.get("value"), "operator": op,
                    "detail": "INDEX_OR_HISTORY_INSUFFICIENT"}
        sym_ret = (float(df["c"].iloc[-1]) / float(df["c"].iloc[-1 - lookback]) - 1.0) * 100.0
        idx_ret = (float(index_df["c"].iloc[-1]) / float(index_df["c"].iloc[-1 - lookback]) - 1.0) * 100.0
        left = pd.Series([sym_ret - idx_ret])
        label = f"RS({lookback}d) vs index"
    elif ctype in ("INDICATOR", "PRICE_CHANGE_PCT", ""):
        if ctype == "PRICE_CHANGE_PCT":
            lookback = int(node.get("lookback", node.get("params", {}).get("period", 20)))
            left = _series(df, "RETURN_PCT", {"period": lookback})
            label = f"price_change_pct({lookback})"
        else:
            indicator = node.get("indicator")
            if not indicator:
                raise EngineError("BAD_RULESET", "INDICATOR condition requires 'indicator'")
            params = node.get("params") or {}
            left = _series(df, indicator, params)
            label = f"{str(indicator).upper()}({params})"
    else:
        raise EngineError("BAD_RULESET", f"unsupported condition type {node.get('type')!r}")

    # ── resolve right side ──────────────────────────────────────────────────
    right_series = _right_series(node, df)
    if right_series is not None:
        right_cur, right_prev = _last(right_series), _prev(right_series)
        threshold = right_cur
    else:
        raw_val = node.get("value")
        try:
            threshold = float(raw_val)
        except (TypeError, ValueError):
            raise EngineError("BAD_RULESET", f"condition {label} requires a numeric 'value'")
        if not math.isfinite(threshold):
            raise EngineError("BAD_RULESET", f"condition {label} has a non-finite value")
        right_cur = right_prev = threshold

    left_cur, left_prev = _last(left), _prev(left)
    if left_cur is None:
        return {"kind": ctype or "INDICATOR", "indicator": label, "operator": op,
                "passed": False, "actual": None, "threshold": round(threshold, 4),
                "label": f"{label} {op} {round(threshold, 4)}",
                "detail": "INDICATOR_UNAVAILABLE (insufficient history)"}

    passed = _compare(left_cur, left_prev, op, right_cur, right_prev)
    return {
        "kind": ctype or "INDICATOR", "indicator": label, "operator": op,
        "passed": bool(passed), "actual": round(left_cur, 4),
        "threshold": round(threshold, 4),
        "label": f"{label} {op} {round(threshold, 4)}",
        "evidence": f"actual={round(left_cur, 4)} {op} {round(threshold, 4)}",
    }


def _flatten_evidence(node_result: dict) -> list[dict]:
    """Flatten nested condition results into an evidence list for the UI."""
    if node_result.get("kind") == "GROUP":
        out = []
        for child in node_result.get("children") or []:
            out.extend(_flatten_evidence(child))
        return out
    row = {
        "label": node_result.get("label"),
        "passed": node_result.get("passed"),
        "actual": node_result.get("actual"),
        "operator": node_result.get("operator"),
        "threshold": node_result.get("threshold"),
        "detail": node_result.get("detail"),
    }
    if node_result.get("timeframe"):
        row["timeframe"] = node_result["timeframe"]
    return [row]


def validate_ruleset(ruleset: Any) -> dict:
    if not isinstance(ruleset, dict):
        raise EngineError("BAD_RULESET", "ruleset must be an object")
    if not ruleset.get("conditions"):
        raise EngineError("BAD_RULESET", "ruleset requires a non-empty 'conditions' array")
    logic = str(ruleset.get("logic", "AND")).upper()
    if logic not in ("AND", "OR"):
        raise EngineError("BAD_RULESET", f"root logic must be AND|OR, got {logic!r}")
    n = _count_conditions(ruleset)
    if n == 0:
        raise EngineError("BAD_RULESET", "ruleset contains no evaluable conditions")
    if n > MAX_CONDITIONS:
        raise EngineError("BAD_RULESET", f"ruleset has {n} conditions; limit is {MAX_CONDITIONS}")
    return {"logic": logic, "condition_count": n}


def evaluate_symbol(bars: list[dict], index_bars: list[dict] | None, ruleset: dict,
                    min_bars: int = 2) -> dict:
    """Evaluate the ruleset for one symbol. Returns {passed, evidence, conditions_evaluated}."""
    df = _df(bars, min_bars=min_bars)
    index_df = None
    if index_bars:
        try:
            index_df = _df(index_bars, min_bars=2)
        except EngineError:
            index_df = None
    result = _eval_condition(df, index_df, ruleset, 0)
    return {
        "passed": bool(result["passed"]),
        "label": result.get("label"),
        "evidence": _flatten_evidence(result),
        "conditions_evaluated": _count_conditions(ruleset),
    }


def run_rules(universe: list[dict], index_bars: list[dict] | None, ruleset: dict,
              params: dict | None = None) -> dict:
    """Run a ruleset across a universe and rank matched symbols transparently.

    universe: [{symbol, bars, sector?, exchange?, source?}] oldest→newest.
    Matched symbols receive the existing composite score (alpha.scanner). The
    composite is a research-attention rank, never a probability of profit.
    """
    params = params or {}
    meta = validate_ruleset(ruleset)
    min_bars = int(params.get("min_bars", 70))
    top_n = max(1, min(int(params.get("top_n", 50)), 500))
    matches, skipped = [], []
    evaluated = 0

    for item in universe or []:
        symbol = str(item.get("symbol") or "UNKNOWN")
        try:
            ev = evaluate_symbol(item.get("bars") or [], index_bars, ruleset, min_bars=min_bars)
        except EngineError as e:
            skipped.append({"symbol": symbol, "reason": e.code, "detail": e.detail})
            continue
        if not ev["passed"]:
            continue
        evaluated += 1
        try:
            scored = score_symbol(symbol, item.get("bars") or [], index_bars or [], params)
        except EngineError as e:
            skipped.append({"symbol": symbol, "reason": e.code, "detail": e.detail})
            continue
        bars = item.get("bars") or []
        sources = sorted({str(b.get("source")) for b in bars if b.get("source")})
        matches.append({
            "symbol": symbol,
            "sector": item.get("sector"),
            "exchange": item.get("exchange"),
            "close": scored["close"],
            "composite": scored["composite"],
            "components": scored["components"],
            "flags": scored["flags"],
            "metrics": scored["metrics"],
            "evidence": ev["evidence"],
            "conditions_evaluated": ev["conditions_evaluated"],
            "last_ts": scored["last_ts"],
            "data_points": scored["data_points"],
            "data_source": "+".join(sources) if sources else "UNKNOWN",
        })

    matches.sort(key=lambda x: x["composite"], reverse=True)
    return {
        "results": matches[:top_n],
        "matched_count": len(matches),
        "evaluated_count": evaluated,
        "skipped": skipped[:50],
        "weights": {**DEFAULT_WEIGHTS, **(params.get("weights") or {})},
        "ruleset": {"logic": meta["logic"], "conditions": ruleset.get("conditions"),
                    "condition_count": meta["condition_count"]},
        "note": ("Rule matches are condition evidence at the last closed bar. The composite "
                 "score ranks research attention; it is NOT a probability of profit or a trade signal."),
    }


# Built-in reusable scanner templates (exposed to the UI builder).
PRESETS: dict[str, dict] = {
    "MOMENTUM_BREAKOUT": {
        "name": "Momentum breakout",
        "description": "Close above the prior 20-day high with above-average volume and RSI in a strong zone.",
        "ruleset": {"logic": "AND", "conditions": [
            {"type": "INDICATOR", "indicator": "DIST_HIGH_PCT", "params": {"period": 20}, "operator": ">=", "value": 0},
            {"type": "VOLUME", "lookback": 20, "operator": ">", "value": 1.3},
            {"type": "INDICATOR", "indicator": "RSI", "params": {"period": 14}, "operator": ">", "value": 55},
        ]},
    },
    "OVERSOLD_REVERSAL": {
        "name": "Oversold reversal",
        "description": "RSI below 35 while price holds above the long-term 200-day average.",
        "ruleset": {"logic": "AND", "conditions": [
            {"type": "INDICATOR", "indicator": "RSI", "params": {"period": 14}, "operator": "<", "value": 35},
            {"type": "INDICATOR", "indicator": "CLOSE", "operator": ">", "valueIndicator": {"indicator": "SMA", "params": {"period": 200}}},
        ]},
    },
    "VOLUME_ABOVE_50DMA": {
        "name": "Volume spike above 50 DMA",
        "description": "Volume at least 1.5x the 20-day average and close above the 50-day EMA.",
        "ruleset": {"logic": "AND", "conditions": [
            {"type": "VOLUME", "lookback": 20, "operator": ">", "value": 1.5},
            {"type": "INDICATOR", "indicator": "CLOSE", "operator": ">", "valueIndicator": {"indicator": "EMA", "params": {"period": 50}}},
        ]},
    },
    "RS_LEADERS": {
        "name": "Relative strength leaders",
        "description": "20-day return above 5% and outperforming the index over the same window.",
        "ruleset": {"logic": "AND", "conditions": [
            {"type": "INDICATOR", "indicator": "RETURN_PCT", "params": {"period": 20}, "operator": ">", "value": 5},
            {"type": "RELATIVE_STRENGTH", "lookback": 20, "operator": ">", "value": 0},
        ]},
    },
}
