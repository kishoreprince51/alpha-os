"""Trade manager — the ongoing management step for an OPEN position.

Consumes the current position state + latest market data and returns ONE
deterministic action (or NONE) with full evidence:
  - break-even arming
  - trailing advances (delegates the math to orders.compute_trailing_stop —
    single source of truth for trail mechanics)
  - profit-protection locks
  - partial bookings against the T1/T2/T3 ladder
  - time-stop / max-holding enforcement

HARD RULES: never widens a stop; never re-arms break-even backward; partial
bookings only reduce; every action carries old/new + reason for the timeline.
"""
from __future__ import annotations

import math

from alpha import orders as orders_mod
from alpha import EngineError

ACTIONS = ["NONE", "ARM_BREAK_EVEN", "TRAIL_STOP", "PROFIT_PROTECT", "BOOK_PARTIAL",
           "EXIT_FULL", "EXIT_TIME_STOP", "EXIT_MAX_HOLD", "EXIT_REGIME"]


def _finite(v) -> bool:
    return v is not None and isinstance(v, (int, float)) and math.isfinite(float(v))


def next_management_action(position: dict, market: dict, plan: dict,
                           config: dict | None = None, actor: str = "SYSTEM") -> dict:
    """position: {side LONG|SHORT, qty, entry, current_stop, initial_stop,
                  be_armed, highest, lowest, opened_ts, bars_held, realized_pnl,
                  targets_hit: [bool,bool,bool]}
    market:  {last_price, bars (closed, oldest→newest), atr?, regime?, thesis_valid?}
    plan:    {stop_management (from stop_management_plan), targets [T1..T3],
              partial_plan? [{no, qty}], time_stop_bars?, max_holding_bars?}
    """
    pos = position or {}
    mkt = market or {}
    cfg = config or {}
    side = (pos.get("side") or "").upper()
    if side not in ("LONG", "SHORT"):
        raise EngineError("BAD_INPUT", f"position.side must be LONG|SHORT, got {side!r}")
    long = side == "LONG"
    entry = pos.get("entry")
    qty = int(pos.get("qty") or 0)
    if not (_finite(entry) and float(entry) > 0) or qty <= 0:
        raise EngineError("BAD_INPUT", "position needs positive entry and qty")
    entry = float(entry)
    current_stop = pos.get("current_stop")
    initial_stop = pos.get("initial_stop") or current_stop
    if not (_finite(current_stop) and float(current_stop) > 0):
        raise EngineError("BAD_INPUT", "position.current_stop required — open risk must always have a stop")
    current_stop = float(current_stop)
    last = mkt.get("last_price")
    if not (_finite(last) and float(last) > 0):
        return {"action": "NONE", "changed": False,
                "detail": "no valid labeled last price — nothing evaluated (stale data never drives actions)"}
    last = float(last)
    bars = mkt.get("bars") or []
    progress = (last - entry) / entry if long else (entry - last) / entry

    def guard(new_stop: float) -> dict | None:
        """Safety wrapper: refuse any change that widens the stop."""
        ok = (new_stop >= current_stop) if long else (new_stop <= current_stop)
        if not ok:
            return {"action": "NONE", "changed": False, "code": "STOP_WIDENING_REFUSED",
                    "detail": f"proposed {new_stop} would widen the {side} stop from {current_stop}"}
        if not _finite(new_stop) or new_stop <= 0:
            return {"action": "NONE", "changed": False, "code": "INVALID_STOP"}
        return None

    # 1. profit targets: book partials ladder (highest unreached first)
    targets = plan.get("targets") or []
    hit = list(pos.get("targets_hit") or [False] * len(targets))
    for i, t in enumerate(targets):
        tp = float(t.get("price") or 0)
        if tp > 0 and not hit[i]:
            reached = (last >= tp) if long else (last <= tp)
            if reached:
                plan_partials = plan.get("partial_plan") or []
                book_qty = None
                for pp in plan_partials:
                    if pp.get("no") == t.get("no"):
                        book_qty = min(int(pp.get("qty") or 0), qty)
                        break
                if book_qty is None:
                    book_qty = max(1, qty // 2) if qty > 1 else qty
                act = {"action": "BOOK_PARTIAL", "changed": True, "target_no": t.get("no", i + 1),
                       "qty": book_qty, "at_price": tp, "remaining_qty": qty - book_qty,
                       "reason": f"T{t.get('no', i + 1)} reached at {tp} ({abs(progress) * 100:.2f}% move)",
                       "actor": actor,
                       "timeline": {"event": "PARTIAL_EXIT", "old": None, "new": {"booked": book_qty, "price": tp},
                                    "reason": f"TARGET_{t.get('no', i + 1)}"}}
                # remaining position is managed by trailing after the booking
                return act

    # 2. break-even arming
    be = (plan.get("stop_management") or {}).get("break_even") or {}
    be_trigger = float(be.get("trigger_move_pct", 1.0)) / 100.0
    if not pos.get("be_armed", False) and progress >= be_trigger:
        blocked = guard(float(entry))
        if blocked:
            return blocked
        return {"action": "ARM_BREAK_EVEN", "changed": True, "new_stop": round(entry, 2),
                "old_stop": round(current_stop, 2), "reason": f"break-even armed at {progress * 100:.2f}% progress",
                "actor": actor,
                "timeline": {"event": "STOP_UPDATE", "old": current_stop, "new": entry,
                             "reason": "BREAK_EVEN_ARMED"}}

    # 3. profit-protection lock (once past the R trigger, lock the lock_r stop)
    pp = (plan.get("stop_management") or {}).get("profit_protection") or {}
    risk = abs(entry - (initial_stop or current_stop))
    if risk > 0 and progress * entry >= pp.get("trigger_r", 1.0) * risk:
        lock_price = entry + risk * float(pp.get("lock_r", 0.5)) if long else entry - risk * float(pp.get("lock_r", 0.5))
        better = (lock_price > current_stop) if long else (lock_price < current_stop)
        if better:
            blocked = guard(lock_price)
            if blocked:
                return blocked
            return {"action": "PROFIT_PROTECT", "changed": True, "new_stop": round(lock_price, 2),
                    "old_stop": round(current_stop, 2),
                    "reason": f"profit protection: {pp.get('lock_r', 0.5)}R locked after {progress * entry / risk:.2f}R",
                    "actor": actor,
                    "timeline": {"event": "STOP_UPDATE", "old": current_stop, "new": round(lock_price, 2),
                                 "reason": "PROFIT_PROTECT"}}

    # 4. trailing advance (closed bars only — delegates to orders.compute_trailing_stop)
    trail_cfg = plan.get("trailing") or (plan.get("stop_management") or {}).get("atr_trailing")
    if trail_cfg and bars:
        kind = (trail_cfg.get("kind") or "ATR").upper()
        upd = orders_mod.compute_trailing_stop(
            {"kind": kind, "value": trail_cfg.get("value") or trail_cfg.get("mult"), "side": side},
            {"entry": entry, "current_stop": current_stop,
             "highest_since_entry": pos.get("highest") or entry,
             "lowest_since_entry": pos.get("lowest") or entry,
             "be_armed": pos.get("be_armed", False)},
            bars)
        if upd.get("moved"):
            blocked = guard(float(upd["new_stop"]))
            if blocked:
                return blocked
            return {"action": "TRAIL_STOP", "changed": True, "new_stop": upd["new_stop"],
                    "old_stop": round(current_stop, 2), "rule": upd.get("rule"),
                    "reason": upd.get("detail"), "actor": actor,
                    "timeline": {"event": "TRAILING", "old": current_stop, "new": upd["new_stop"],
                                 "reason": f"TRAIL_{upd.get('rule')}"}}

    # 5. time stop / max holding period
    bars_held = int(pos.get("bars_held") or 0)
    time_stop = plan.get("time_stop_bars") or (plan.get("stop_management") or {}).get("time_stop_bars")
    if time_stop and bars_held >= int(time_stop) and progress < 0:
        return {"action": "EXIT_TIME_STOP", "changed": True, "exit_qty": qty,
                "reason": f"time stop: {bars_held} bars held without profit (mandatory)",
                "mandatory": True, "actor": actor,
                "timeline": {"event": "FINAL_EXIT", "old": None, "new": "TIME_STOP", "reason": "TIME_STOP"}}
    max_hold = plan.get("max_holding_bars")
    if max_hold and bars_held >= int(max_hold):
        return {"action": "EXIT_MAX_HOLD", "changed": True, "exit_qty": qty,
                "reason": f"max holding period {max_hold} bars reached",
                "mandatory": True, "actor": actor,
                "timeline": {"event": "FINAL_EXIT", "old": None, "new": "MAX_HOLD", "reason": "MAX_HOLDING_PERIOD"}}

    # 6. regime deterioration / thesis invalidation → advisory exit (risk service still owns final say)
    if mkt.get("thesis_valid") is False:
        return {"action": "EXIT_FULL", "changed": True, "exit_qty": qty,
                "reason": "original trade thesis invalidated by market evidence",
                "overridable": False, "actor": actor,
                "timeline": {"event": "FINAL_EXIT", "old": None, "new": "THESIS_INVALIDATED",
                             "reason": "THESIS_INVALIDATED"}}
    if (mkt.get("regime") or "").upper() in ("CRISIS",):
        return {"action": "EXIT_REGIME", "changed": True, "exit_qty": qty,
                "reason": "market regime deteriorated to CRISIS — risk service decides final exit",
                "overridable": False, "actor": actor,
                "timeline": {"event": "FINAL_EXIT", "old": None, "new": "REGIME_DETERIORATION",
                             "reason": "REGIME_DETERIORATION"}}

    return {"action": "NONE", "changed": False,
            "detail": f"position within plan (progress {progress * 100:.2f}%, stop {current_stop})"}
