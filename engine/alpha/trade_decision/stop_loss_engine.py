"""Advanced stop-loss engine — 11 initial methods, management transitions and
hard safety rules.

SAFETY RULES (enforced in code, not by convention):
  R1  geometry: LONG requires stop < entry; SHORT requires stop > entry.
  R2  a stop may never be widened (moved away from price to delay a loss):
      LONG new_stop <= current_stop (higher = tighter), SHORT new_stop >= current.
  R3  tick-size compliance: stops land on valid ticks.
  R4  gaps: an exit through a gapped stop fills at the worst honest price —
      the engine never pretends a stop executed at its level after a gap.
  R5  stale prices (ref_price_age_minutes > max) refuse stop RECALCULATIONS
      and widening attempts — a manual TIGHTEN to an explicit price de-risks
      without needing a live quote, so callers may exempt it (geometry, R2
      and R6 still apply to every change).
  R6  stop modifications beyond risk authorization are refused (max_loss cap).
  R7  every change returns the ORIGINAL stop + the new stop + reason + actor —
      the caller persists the full audit chain (never mutated in place).
  R8  every stop change validates direction and prior state consistency.
"""
from __future__ import annotations

import math

from alpha import EngineError

STOP_METHODS = ["FIXED_PCT", "FIXED_PRICE", "ATR", "SWING", "SR", "STRUCTURE",
                "CHANDELIER", "VOL_ADJUSTED", "TRAILING", "TIME", "DISASTER"]


def _round_tick(price: float, tick: float) -> float:
    if tick and tick > 0:
        return round(round(price / tick) * tick, 10)
    return round(price, 2)


def _finite(*vals: float) -> bool:
    return all(v is not None and math.isfinite(v) and v > 0 for v in vals)


def compute_initial_stop(method: str, side: str, entry: float, params: dict,
                         context: dict | None = None, bars: list[dict] | None = None) -> dict:
    """Compute the initial stop for `side` at `entry` using `method`.

    params: {stop_pct, stop_price, atr, atr_mult, swing_lookback, structure_level,
             chandelier_mult, vol_mult, disaster_pct, tick_size}
    context: market context (uses support/resistance + ATR when available).
    """
    side = (side or "").upper()
    if side not in ("BUY", "SELL"):
        raise EngineError("BAD_INPUT", f"side must be BUY|SELL, got {side!r}")
    entry = float(entry)
    if not _finite(entry):
        raise EngineError("NUMERIC_INVALID", f"entry not finite/positive: {entry}")
    method = (method or "ATR").upper()
    p = params or {}
    tick = float(p.get("tick_size") or 0)
    long = side == "BUY"
    ctx = context or {}
    atr = p.get("atr") or ((ctx.get("volatility") or {}).get("atr14"))
    reason_detail = ""

    def dist_ok(stop: float) -> bool:
        if long and stop >= entry:
            return False
        if not long and stop <= entry:
            return False
        return _finite(stop)

    def finish(raw: float, label: str) -> dict:
        stop = _round_tick(raw, tick)
        if not dist_ok(stop):
            return {"status": "FAIL", "reason": "GEOMETRY_VIOLATION",
                    "detail": f"{label} produced stop {stop} on the wrong side of entry {entry} ({side})"}
        risk_per_unit = abs(entry - stop)
        return {"status": "OK", "method": method, "side": side, "entry": round(entry, 2),
                "stop_price": stop, "risk_per_unit": round(risk_per_unit, 4),
                "risk_pct_of_entry": round(risk_per_unit / entry * 100, 3),
                "label": label, "original_stop": stop}

    if method == "FIXED_PCT":
        pct = float(p.get("stop_pct", 2.0))
        if pct <= 0 or pct > 20:
            raise EngineError("BAD_INPUT", f"stop_pct out of sane range: {pct}")
        raw = entry * (1 - pct / 100) if long else entry * (1 + pct / 100)
        return finish(raw, f"{pct}% fixed stop")

    if method == "FIXED_PRICE":
        raw = p.get("stop_price")
        if not _finite(float(raw or 0)):
            raise EngineError("BAD_INPUT", "FIXED_PRICE needs params.stop_price")
        return finish(float(raw), "fixed price stop")

    if method == "ATR":
        if not _finite(float(atr or 0)):
            return {"status": "FAIL", "reason": "STOP_NOT_CALCULABLE", "detail": "ATR missing/invalid"}
        mult = float(p.get("atr_mult", 2.0))
        if mult <= 0 or mult > 10:
            raise EngineError("BAD_INPUT", f"atr_mult out of sane range: {mult}")
        raw = entry - mult * float(atr) if long else entry + mult * float(atr)
        return finish(raw, f"{mult}x ATR({round(float(atr), 2)}) stop")

    if method == "SWING":
        if not bars:
            return {"status": "FAIL", "reason": "STOP_NOT_CALCULABLE", "detail": "SWING stop needs bars"}
        lookback = int(p.get("swing_lookback", 10))
        window = bars[-lookback:]
        lows = [float(b["l"]) for b in window if b.get("l") is not None]
        highs = [float(b["h"]) for b in window if b.get("h") is not None]
        if not lows or not highs:
            return {"status": "FAIL", "reason": "STOP_NOT_CALCULABLE", "detail": "swing window has no valid OHLC"}
        raw = min(lows) if long else max(highs)
        # a swing stop must not sit on the wrong side; if structure is already
        # past the entry the method reports failure honestly (no fabrication)
        return finish(raw, f"swing {'low' if long else 'high'} of last {lookback} bars")

    if method in ("SR", "STRUCTURE"):
        struct = ctx.get("structure") or {}
        level = p.get("structure_level") or (struct.get("support") if long else struct.get("resistance"))
        if not _finite(float(level or 0)):
            return {"status": "FAIL", "reason": "STOP_NOT_CALCULABLE",
                    "detail": "no structural level available (context + params exhausted)"}
        raw = float(level) * (0.999 if long else 1.001)  # 0.1% cushion through the level
        return finish(raw, f"{method} stop beyond {'support' if long else 'resistance'} {round(float(level), 2)}")

    if method == "CHANDELIER":
        if not bars:
            return {"status": "FAIL", "reason": "STOP_NOT_CALCULABLE", "detail": "CHANDELIER needs bars"}
        if not _finite(float(atr or 0)):
            return {"status": "FAIL", "reason": "STOP_NOT_CALCULABLE", "detail": "ATR missing"}
        n = int(p.get("chandelier_lookback", 22))
        window = bars[-n:]
        highest = max(float(b["h"]) for b in window)
        lowest = min(float(b["l"]) for b in window)
        mult = float(p.get("chandelier_mult", 3.0))
        raw = highest - mult * float(atr) if long else lowest + mult * float(atr)
        return finish(raw, f"chandelier {mult}x ATR from {n}-bar extreme")

    if method == "VOL_ADJUSTED":
        hv = (ctx.get("volatility") or {}).get("hv20_annualized_pct")
        if not _finite(float(hv or 0)):
            return {"status": "FAIL", "reason": "STOP_NOT_CALCULABLE", "detail": "realized volatility unavailable"}
        daily_sigma = float(hv) / 100 / math.sqrt(252)
        mult = float(p.get("vol_mult", 1.5))
        raw = entry * (1 - mult * daily_sigma) if long else entry * (1 + mult * daily_sigma)
        return finish(raw, f"{mult}x daily sigma from hv20 {float(hv):.1f}%")

    if method == "TRAILING":
        # initial trailing stop starts as an ATR stop; later moves are managed
        return compute_initial_stop("ATR", side, entry, {**p, "atr_mult": p.get("trailing_atr_mult", p.get("atr_mult", 2.0))},
                                    context, bars) | {"method": "TRAILING"}

    if method == "TIME":
        # time stop: exit-by deadline handled by the exit engine; price stop = ATR
        return compute_initial_stop("ATR", side, entry, {**p, "atr_mult": p.get("atr_mult", 2.0)},
                                    context, bars) | {"method": "TIME", "time_stop_bars": int(p.get("time_stop_bars", 5))}

    if method == "DISASTER":
        pct = float(p.get("disaster_pct", 6.0))
        raw = entry * (1 - pct / 100) if long else entry * (1 + pct / 100)
        out = finish(raw, f"disaster stop {pct}% (last-resort capital protection)")
        if out["status"] == "OK":
            out["always_active"] = True
            out["note"] = "disaster stop is mandatory and never removed while the position is open"
        return out

    raise EngineError("BAD_INPUT", f"unknown stop method {method!r} — supported: {STOP_METHODS}")


def validate_stop(side: str, entry: float, stop: float, tick_size: float = 0.0,
                  ref_price_age_minutes: float | None = None,
                  max_ref_age_minutes: float = 15.0) -> dict:
    """R1/R3/R5 validation for ANY stop (initial or modified)."""
    side = (side or "").upper()
    entry, stop = float(entry), float(stop)
    if not _finite(entry, stop):
        return {"ok": False, "code": "NUMERIC_INVALID", "detail": "entry/stop not finite positive"}
    long = side in ("BUY", "LONG")
    if long and not stop < entry:
        return {"ok": False, "code": "GEOMETRY_VIOLATION",
                "detail": f"LONG requires stop < entry (stop {stop} vs entry {entry})"}
    if not long and not stop > entry:
        return {"ok": False, "code": "GEOMETRY_VIOLATION",
                "detail": f"SHORT requires stop > entry (stop {stop} vs entry {entry})"}
    if tick_size and tick_size > 0:
        ratio = round(stop / tick_size)
        if abs(stop - ratio * tick_size) > 1e-9:
            return {"ok": False, "code": "TICK_SIZE_VIOLATION",
                    "detail": f"stop {stop} not a multiple of tick {tick_size}"}
    if ref_price_age_minutes is not None and float(ref_price_age_minutes) > max_ref_age_minutes:
        return {"ok": False, "code": "STALE_PRICE",
                "detail": f"reference price {float(ref_price_age_minutes):.0f}min old > policy {max_ref_age_minutes}min — stop recalcs frozen"}
    return {"ok": True, "code": "STOP_VALID", "stop": stop, "risk_per_unit": round(abs(entry - stop), 4)}


def evaluate_stop_change(side: str, entry: float, current_stop: float, proposed_stop: float,
                         reason: str, actor: str = "USER", tick_size: float = 0.0,
                         max_loss_per_unit: float | None = None,
                         ref_price_age_minutes: float | None = None,
                         initial_stop: float | None = None) -> dict:
    """Arbitrate a stop modification. NEVER widens (R2), validates geometry/tick
    (R1/R3), refuses stale-price recalc (R5) and risk-authorization breach (R6).

    LONG: proposed must be >= current (tighter or equal). SHORT: <= current.
    Returns {allowed, original_stop, new_stop, ...} with explicit refusal codes.
    """
    current_stop, proposed_stop = float(current_stop), float(proposed_stop)
    long = side in ("BUY", "LONG")
    check = validate_stop(side, entry, proposed_stop, tick_size, ref_price_age_minutes)
    if not check["ok"]:
        return {"allowed": False, "original_stop": current_stop, "new_stop": current_stop,
                "code": check["code"], "detail": check["detail"], "actor": actor, "reason": reason}
    widened = (proposed_stop < current_stop) if long else (proposed_stop > current_stop)
    if widened:
        return {"allowed": False, "original_stop": current_stop, "new_stop": current_stop,
                "code": "STOP_WIDENING_REFUSED",
                "detail": (f"{'LONG' if long else 'SHORT'} stop may only move toward the price: "
                           f"proposed {proposed_stop} vs current {current_stop} widens risk. "
                           "A losing trade never earns a wider stop (safety rule R2)."),
                "actor": actor, "reason": reason}
    if max_loss_per_unit is not None:
        new_risk = abs(entry - proposed_stop)
        if new_risk > float(max_loss_per_unit) + 1e-9:
            return {"allowed": False, "original_stop": current_stop, "new_stop": current_stop,
                    "code": "RISK_AUTHORIZATION_EXCEEDED",
                    "detail": f"proposed stop risks ₹{new_risk:.2f}/unit > authorized ₹{float(max_loss_per_unit):.2f}/unit",
                    "actor": actor, "reason": reason}
    if initial_stop is not None:
        # stop must never be worse than the INITIAL authorization
        init = float(initial_stop)
        worse_than_initial = (proposed_stop < init) if long else (proposed_stop > init)
        if worse_than_initial:
            return {"allowed": False, "original_stop": current_stop, "new_stop": current_stop,
                    "code": "RISK_AUTHORIZATION_EXCEEDED",
                    "detail": "proposed stop is worse than the initial authorized stop",
                    "actor": actor, "reason": reason}
    return {"allowed": True, "original_stop": round(current_stop, 2),
            "new_stop": round(proposed_stop, 2), "code": "STOP_UPDATED",
            "risk_per_unit": round(abs(entry - proposed_stop), 4),
            "actor": actor, "reason": reason,
            "audit_required": True,
            "note": "persist original_stop → new_stop → reason → actor → ts in the trade timeline"}


def stop_management_plan(side: str, entry: float, initial_stop: float, atr: float | None,
                         policy: dict | None = None) -> dict:
    """Break-even / profit-protection ladder (initial management policy).
    All thresholds are configurable policy, never universal constants."""
    pol = policy or {}
    long = side in ("BUY", "LONG")
    be_trigger_pct = float(pol.get("break_even_trigger_pct", 1.0))
    pp_trigger_r = float(pol.get("profit_protection_trigger_r", 1.0))
    pp_lock_r = float(pol.get("profit_protection_lock_r", 0.5))
    risk = abs(entry - initial_stop)
    be_price = entry
    pp_price = entry + risk * pp_lock_r if long else entry - risk * pp_lock_r
    return {
        "side": "LONG" if long else "SHORT",
        "initial_stop": round(initial_stop, 2),
        "break_even": {"trigger_move_pct": be_trigger_pct,
                       "note": f"arm break-even after price moves {be_trigger_pct}% in favour"},
        "profit_protection": {"trigger_r": pp_trigger_r, "lock_r": pp_lock_r,
                              "planned_stop": round(pp_price, 2),
                              "note": f"lock {pp_lock_r}R once {pp_trigger_r}R reached"},
        "atr_trailing": {"mult": float(pol.get("trailing_atr_mult", 2.0)),
                         "atr": atr, "active_after": "break-even armed"},
        "rules": ["stop never widens", "BE armed only in profit", "trail advances only on closed bars"],
    }
