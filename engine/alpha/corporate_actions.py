"""Deterministic corporate-action adjustment for daily OHLCV bars.

Alpha OS stores raw bars with source labels. This module builds an adjusted
view for research so that splits, bonus issues and cash dividends do not show
up as artificial price gaps in returns, indicators or backtests.

Rules:
- Pure function: input bars are never mutated.
- No look-ahead: an action only affects bars strictly BEFORE its ex-date.
- Unknown/invalid action records raise ValueError (never silently ignored).
- Every applied action is recorded in the returned provenance report.
"""
from __future__ import annotations

import hashlib
import json
from datetime import date, datetime
from typing import Any, Iterable, List, Dict


def _as_date(value: Any) -> date:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return datetime.utcfromtimestamp(float(value) / (1000.0 if value > 1e11 else 1.0)).date()
    s = str(value or "").strip()
    if not s:
        raise ValueError("ex_date is required")
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).date()
    except ValueError as exc:
        raise ValueError(f"invalid ex_date: {value!r}") from exc


def _as_date_any(value: Any) -> date:
    if isinstance(value, str) and "T" in value:
        return _as_date(value)
    return _as_date(value)


def _parse_ratio(value: Any) -> float:
    """Parse split/bonus ratio as new shares per old share (or 'a:b')."""
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        ratio = float(value)
    elif isinstance(value, str):
        s = value.strip().lower().replace(" ", "")
        if ":" in s:
            old, new = s.split(":", 1)
            old_f, new_f = float(old), float(new)
            if old_f <= 0 or new_f <= 0:
                raise ValueError(f"invalid ratio {value!r}")
            ratio = new_f / old_f
        else:
            ratio = float(s)
    else:
        raise ValueError(f"invalid ratio {value!r}")
    if ratio <= 0 or ratio != ratio or ratio in (float("inf"), float("-inf")):
        raise ValueError(f"ratio must be finite and > 0, got {value!r}")
    return ratio


def _parse_bonus_multiplier(value: Any) -> float:
    """Bonus 'a:b' means a bonus shares for every b held -> total multiplier (a+b)/b."""
    if isinstance(value, str) and ":" in value:
        s = value.strip().lower().replace(" ", "")
        old, new = s.split(":", 1)
        old_f, new_f = float(old), float(new)
        if old_f <= 0 or new_f <= 0:
            raise ValueError(f"invalid bonus ratio {value!r}")
        mult = (new_f + old_f) / old_f
    else:
        mult = _parse_ratio(value)
    if mult <= 0 or mult != mult or mult in (float("inf"), float("-inf")):
        raise ValueError(f"bonus multiplier must be finite and > 0, got {value!r}")
    return mult


def validate_actions(actions: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Validate and normalise corporate action records, sorted by ex-date."""
    out: List[Dict[str, Any]] = []
    for i, raw in enumerate(actions or []):
        if not isinstance(raw, dict):
            raise ValueError(f"action[{i}] must be an object")
        ex_date = _as_date(_as_date_any(raw.get("ex_date")))
        kind = str(raw.get("type") or "").strip().upper()
        if kind in ("SPLIT", "BONUS"):
            ratio = _parse_bonus_multiplier(raw.get("ratio")) if kind == "BONUS" else _parse_ratio(raw.get("ratio"))
            out.append({
                "type": kind, "ex_date": ex_date.isoformat(), "ratio": ratio,
                "price_divisor": ratio, "volume_multiplier": ratio,
            })
        elif kind in ("CASH_DIVIDEND", "DIVIDEND"):
            amount = raw.get("amount")
            if not isinstance(amount, (int, float)) or isinstance(amount, bool) or amount < 0:
                raise ValueError(f"action[{i}] dividend amount must be a number >= 0")
            out.append({
                "type": "CASH_DIVIDEND", "ex_date": ex_date.isoformat(),
                "amount": float(amount), "price_divisor": None, "volume_multiplier": 1.0,
            })
        else:
            raise ValueError(f"action[{i}] unsupported type {kind!r}; allowed: SPLIT, BONUS, CASH_DIVIDEND")
    out.sort(key=lambda a: a["ex_date"])
    return out


def adjust_ohlcv_for_actions(
    bars: Iterable[Dict[str, Any]],
    actions: Iterable[Dict[str, Any]],
) -> Dict[str, Any]:
    """Return corporate-action-adjusted OHLCV bars plus a provenance report.

    Bars may use keys o/h/l/c/v or open/high/low/close/volume. Only bars with
    a valid timestamp can be adjusted; all bars must be in chronological order
    because the factor is applied cumulatively from the latest action backwards.
    """
    clean_actions = validate_actions(actions)
    rows = []
    for i, b in enumerate(bars or []):
        if not isinstance(b, dict):
            raise ValueError(f"bar[{i}] must be an object")
        ts = b.get("ts")
        if ts is None:
            raise ValueError(f"bar[{i}] is missing ts")
        try:
            d = _as_date(ts)
        except ValueError as exc:
            raise ValueError(f"bar[{i}] has invalid ts: {ts!r}") from exc
        rows.append((d, i, dict(b)))
    rows.sort(key=lambda r: r[0])

    # Pre-compute a factor timeline: actions with ex_date > bar_date apply.
    # For dividends, the factor uses the prior close before the ex-date.
    applied: List[Dict[str, Any]] = []
    result: List[Dict[str, Any]] = []

    # Resolve dividend divisors using the last close strictly before ex-date.
    resolved: List[Dict[str, Any]] = []
    for a in clean_actions:
        rec = dict(a)
        if rec["type"] == "CASH_DIVIDEND":
            ex_d = date.fromisoformat(rec["ex_date"])
            prior = [r for r in rows if r[0] < ex_d]
            if not prior:
                raise ValueError(f"cannot adjust dividend on {rec['ex_date']}: no prior bar")
            prior_close = float(prior[-1][2].get("c", prior[-1][2].get("close", 0.0)))
            if prior_close <= 0:
                raise ValueError(f"cannot adjust dividend on {rec['ex_date']}: prior close must be > 0")
            if rec["amount"] >= prior_close:
                raise ValueError(f"dividend amount {rec['amount']} >= prior close {prior_close}")
            rec["price_divisor"] = (prior_close - rec["amount"]) / prior_close
            rec["prior_close"] = prior_close
            rec["price_multiplier"] = rec["price_divisor"]
        else:
            rec["price_multiplier"] = rec["price_divisor"]
        rec["price_divisor"] = rec["price_divisor"]  # price is multiplied by divisor factor
        resolved.append(rec)

    for d, idx, bar in rows:
        price_factor = 1.0
        volume_factor = 1.0
        for a in resolved:
            ex_d = date.fromisoformat(a["ex_date"])
            if d < ex_d:
                if a["type"] == "CASH_DIVIDEND":
                    price_factor *= a["price_multiplier"]
                else:
                    # split/bonus: price divides by ratio, volume multiplies
                    price_factor /= a["price_divisor"]
                    volume_factor *= a["volume_multiplier"]
        out = dict(bar)
        o = bar.get("o", bar.get("open"))
        h = bar.get("h", bar.get("high"))
        l = bar.get("l", bar.get("low"))
        c = bar.get("c", bar.get("close"))
        v = bar.get("v", bar.get("volume"))
        if price_factor != 1.0 or volume_factor != 1.0:
            for src, dst in (("o", "open"), ("h", "high"), ("l", "low"), ("c", "close")):
                val = bar.get(src, bar.get(dst))
                if val is not None:
                    key = src if src in bar else dst
                    out[key] = round(float(val) * price_factor, 6)
            vkey = "v" if "v" in bar else "volume"
            if v is not None:
                out[vkey] = round(float(v) * volume_factor, 6)
        result.append((d, out))
    result.sort(key=lambda r: r[0])
    adjusted_bars = [b for _, b in result]

    for a in resolved:
        applied.append(a)
    payload = {"actions": clean_actions, "bars": len(adjusted_bars)}
    version = hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()[:16]
    return {
        "bars": adjusted_bars,
        "applied_actions": applied,
        "adjustment_version": version,
        "bars_count": len(adjusted_bars),
        "note": "adjusted view for research; raw bars remain the source of truth",
    }
