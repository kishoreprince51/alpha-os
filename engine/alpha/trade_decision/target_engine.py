"""Take-profit / exit-target engine — T1/T2/T3 ladders, partial booking plan
and the exit-signal catalogue.

Targets are computed from entry/stop geometry, ATR and structure. Every target
is validated against position direction (mirror of the stop engine rules):
  LONG:  entry < T1 <= T2 <= T3   (all above entry)
  SHORT: entry > T1 >= T2 >= T3   (all below entry)
"""
from __future__ import annotations

import math

from alpha import EngineError

EXIT_SIGNALS = [
    "STOP_LOSS", "TARGET_REACHED", "TREND_REVERSAL", "REGIME_DETERIORATION",
    "THESIS_INVALIDATED", "TIME_STOP", "MAX_HOLDING_PERIOD", "UNEXPECTED_VOLATILITY",
    "LIQUIDITY_DETERIORATION", "RISK_LIMIT_BREACH", "END_OF_SESSION",
    "EXPIRY_RISK", "DATA_OR_EXECUTION_INTEGRITY_FAILURE",
]
# exits an AI agent may never override (deterministic risk authority)
MANDATORY_EXITS = {
    "STOP_LOSS", "RISK_LIMIT_BREACH", "DATA_OR_EXECUTION_INTEGRITY_FAILURE",
    "END_OF_SESSION", "EXPIRY_RISK", "TIME_STOP",
}


def _round_tick(price: float, tick: float) -> float:
    if tick and tick > 0:
        return round(round(price / tick) * tick, 10)
    return round(price, 2)


def compute_targets(side: str, entry: float, stop: float, params: dict | None = None,
                    context: dict | None = None) -> dict:
    """Build a T1/T2/T3 ladder. params (strategy-configurable):
      target_method: RR | ATR | SR | FIXED_PCT   (default RR ladder)
      t1_r, t2_r, t3_r                (RR multiples of the stop distance)
      target_atr_mult, fixed_target_pct
    """
    side = (side or "").upper()
    if side not in ("BUY", "SELL"):
        raise EngineError("BAD_INPUT", "side must be BUY|SELL")
    entry, stop = float(entry), float(stop)
    if not (math.isfinite(entry) and entry > 0 and math.isfinite(stop) and stop > 0):
        raise EngineError("NUMERIC_INVALID", "entry/stop must be finite positive")
    long = side == "BUY"
    if long and not stop < entry:
        return {"status": "FAIL", "reason": "GEOMETRY_VIOLATION",
                "detail": f"LONG targets require stop < entry (got stop {stop} >= entry {entry})"}
    if not long and not stop > entry:
        return {"status": "FAIL", "reason": "GEOMETRY_VIOLATION",
                "detail": f"SHORT targets require stop > entry (got stop {stop} <= entry {entry})"}
    p = params or {}
    tick = float(p.get("tick_size") or 0)
    risk = abs(entry - stop)
    if risk <= 0:
        return {"status": "FAIL", "reason": "GEOMETRY_VIOLATION", "detail": "zero stop distance"}
    method = (p.get("target_method") or "RR").upper()
    ctx = context or {}

    def mk(price: float, r: float | None) -> dict:
        return {"price": _round_tick(price, tick), "r_multiple": round(abs(price - entry) / risk, 3) if r is None else round(r, 3)}

    if method == "RR":
        t1r, t2r, t3r = float(p.get("t1_r", 1.5)), float(p.get("t2_r", 2.5)), float(p.get("t3_r", 3.5))
        if not (0 < t1r <= t2r <= t3r):
            return {"status": "FAIL", "reason": "BAD_TARGET_LADDER",
                    "detail": f"T1<=T2<=T3 required in R multiples: {t1r},{t2r},{t3r}"}
        sign = 1 if long else -1
        targets = [mk(entry + sign * risk * t1r, t1r), mk(entry + sign * risk * t2r, t2r), mk(entry + sign * risk * t3r, t3r)]
    elif method == "ATR":
        atr = p.get("atr") or ((ctx.get("volatility") or {}).get("atr14"))
        if not atr or not math.isfinite(float(atr)) or float(atr) <= 0:
            return {"status": "FAIL", "reason": "TARGET_NOT_CALCULABLE", "detail": "ATR missing for ATR targets"}
        mults = [float(p.get("target_atr_mult", 2.0)), float(p.get("target_atr_mult_2", 3.0)), float(p.get("target_atr_mult_3", 4.5))]
        sign = 1 if long else -1
        targets = [mk(entry + sign * float(atr) * m, None) for m in mults]
    elif method == "SR":
        struct = ctx.get("structure") or {}
        levels = []
        if long:
            levels = [l["price"] for l in struct.get("levels", []) if l.get("kind") == "RESISTANCE" and l["price"] > entry]
        else:
            levels = [l["price"] for l in struct.get("levels", []) if l.get("kind") == "SUPPORT" and l["price"] < entry]
        if not levels:
            return {"status": "FAIL", "reason": "TARGET_NOT_CALCULABLE",
                    "detail": "no structural target beyond entry in context"}
        levels = sorted(levels) if long else sorted(levels, reverse=True)
        sign = 1 if long else -1
        targets = []
        for lv in levels[:3]:
            targets.append(mk(float(lv), None))
        # ensure strictly ordered ladder
        for i in range(1, len(targets)):
            if (targets[i]["price"] - targets[i - 1]["price"]) * sign <= 0:
                return {"status": "FAIL", "reason": "BAD_TARGET_LADDER", "detail": "structural levels not monotonic"}
    elif method == "FIXED_PCT":
        pct = float(p.get("fixed_target_pct", 4.0))
        if pct <= 0:
            return {"status": "FAIL", "reason": "BAD_TARGET_LADDER", "detail": "fixed_target_pct must be positive"}
        sign = 1 if long else -1
        targets = [mk(entry * (1 + sign * pct / 100), None),
                   mk(entry * (1 + sign * pct / 100 * 2), None),
                   mk(entry * (1 + sign * pct / 100 * 3), None)]
    else:
        raise EngineError("BAD_INPUT", f"unknown target method {method}")

    # direction validation (never emit a target on the wrong side)
    for i, t in enumerate(targets):
        if long and not t["price"] > entry:
            return {"status": "FAIL", "reason": "GEOMETRY_VIOLATION",
                    "detail": f"T{i + 1} {t['price']} not above entry {entry} for LONG"}
        if not long and not t["price"] < entry:
            return {"status": "FAIL", "reason": "GEOMETRY_VIOLATION",
                    "detail": f"T{i + 1} {t['price']} not below entry {entry} for SHORT"}
    # monotonic ladder
    sign = 1 if long else -1
    for i in range(1, len(targets)):
        if (targets[i]["price"] - targets[i - 1]["price"]) * sign <= 0:
            return {"status": "FAIL", "reason": "BAD_TARGET_LADDER",
                    "detail": f"T{i} and T{i + 1} not ordered in the position's favour"}

    reward1 = abs(targets[0]["price"] - entry)
    return {"status": "OK", "method": method, "side": side, "entry": round(entry, 2),
            "stop": round(stop, 2), "risk_per_unit": round(risk, 4),
            "targets": [{"no": i + 1, **t} for i, t in enumerate(targets)],
            "reward_risk_ratio": round(reward1 / risk, 3),
            "note": "targets validated against position direction and ladder ordering"}


def plan_partials(qty: int, params: dict | None = None) -> dict:
    """Partial booking plan across T1/T2/T3 with the remainder trailed.
    Percentages are policy (default 50/30/20). Lot-rounded, total never exceeds qty."""
    p = params or {}
    qty = int(qty)
    if qty <= 0:
        raise EngineError("BAD_INPUT", "qty must be positive")
    pcts = p.get("partial_plan") or [50, 30, 20]
    if len(pcts) != 3 or sum(pcts) != 100:
        return {"status": "FAIL", "reason": "BAD_PARTIAL_PLAN",
                "detail": f"partial_plan must be 3 percentages summing to 100, got {pcts}"}
    lot = int(p.get("lot_size") or 1)
    plan, assigned = [], 0
    for i, pctv in enumerate(pcts):
        take = max(lot, int(qty * pctv / 100 // lot) * lot) if lot > 1 else max(1, int(qty * pctv / 100))
        take = min(take, qty - assigned)
        assigned += take
        plan.append({"no": i + 1, "qty_pct": pctv, "qty": take})
    if assigned < qty and plan:
        plan[-1]["qty"] += qty - assigned
        assigned = qty
    return {"status": "OK", "qty_total": qty, "partials": plan,
            "remainder": {"no": "FINAL", "qty": plan[-1]["qty"] if plan else qty,
                          "management": "trailing stop after T3 (or T1/T2 if ladder truncated)"},
            "note": "final remainder managed by the trailing engine; never averaged down"}
