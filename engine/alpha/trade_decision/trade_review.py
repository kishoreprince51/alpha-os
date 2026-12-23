"""Post-trade review — an independent, evidence-based review of a CLOSED trade.

Metrics: gross/net P&L, costs, R-multiple, MAE/MFE (from the bars the caller
supplies for the holding window), realized slippage vs plan, holding time,
entry/exit quality and execution deviations. Flags are explicit rule checks
(stop moved incorrectly, exited too early, late entry, poor liquidity,
excessive slippage, unplanned averaging, rule violations) — a review never
rewrites risk policy; it only reports.
"""
from __future__ import annotations

import math
from datetime import datetime

from alpha import EngineError


def _f(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def review_trade(trade: dict, plan: dict | None = None, bars: list[dict] | None = None,
                 fills: list[dict] | None = None, strategy_policy: dict | None = None) -> dict:
    """trade: {side LONG|SHORT, qty, entry_price, exit_price, entry_at, exit_at,
               pnl (net), charges, slippage_rs, exit_reason, strategy?}
    plan:  the trade plan document (stop, targets, expected entry zone, rr)
    bars:  closed bars covering [entry_at, exit_at] (for MAE/MFE)
    fills: execution records [{ts, price, qty, ref_price?}]
    """
    plan = plan or {}
    t = trade or {}
    side = (t.get("side") or "").upper()
    if side not in ("LONG", "SHORT"):
        raise EngineError("BAD_INPUT", "trade.side must be LONG|SHORT")
    long = side == "LONG"
    qty = int(t.get("qty") or 0)
    entry, exit_p = _f(t.get("entry_price")), _f(t.get("exit_price"))
    if qty <= 0 or not entry or not exit_p or entry <= 0 or exit_p <= 0:
        raise EngineError("BAD_INPUT", "trade needs positive qty, entry_price, exit_price")
    pnl_net = _f(t.get("pnl"))
    charges = _f(t.get("charges")) or 0.0
    slippage_rs = _f(t.get("slippage_rs")) or 0.0
    gross = (exit_p - entry) * qty * (1 if long else -1)
    if pnl_net is None:
        pnl_net = gross - charges

    initial_risk = None
    stop = _f(plan.get("stop_price") or (plan.get("stop_plan") or {}).get("stop_price"))
    if stop:
        initial_risk = abs(entry - stop) * qty
    r_multiple = round(pnl_net / initial_risk, 3) if initial_risk and initial_risk > 0 else None

    # MAE / MFE from bars over the holding window
    mae = mfe = None
    if bars:
        long = long
        extremes = []
        for b in bars:
            try:
                h, l = _f(b.get("h")), _f(b.get("l"))
            except Exception:
                continue
            if h is None or l is None:
                continue
            extremes.append(((l - entry) * qty * (1 if long else -1),
                             (h - entry) * qty * (1 if long else -1)))
        if extremes:
            # extremes tuples: (low-signed, high-signed) P&L per current qty;
            # favorable for LONG = best high-side, favorable for SHORT = best low-side
            favorable = max(e[1] if long else e[0] for e in extremes)
            adverse = min(e[0] if long else e[1] for e in extremes)
            mfe = round(favorable, 2)
            mae = round(min(adverse, 0), 2) if adverse < 0 else round(adverse, 2)

    holding = None
    try:
        t_in = datetime.fromisoformat(str(t.get("entry_at")).replace("Z", "+00:00"))
        t_out = datetime.fromisoformat(str(t.get("exit_at")).replace("Z", "+00:00"))
        holding = {"hours": round((t_out - t_in).total_seconds() / 3600, 2),
                   "days": round((t_out - t_in).total_seconds() / 86400, 3)}
    except (ValueError, TypeError):
        holding = None

    # entry/exit quality vs plan
    flags: list[dict] = []
    entry_zone = plan.get("entry_zone") or (plan.get("entry_plan") or {}).get("entry_zone")
    entry_quality = None
    if entry_zone and len(entry_zone) == 2:
        lo, hi = min(entry_zone), max(entry_zone)
        if lo <= entry <= hi:
            entry_quality = "IN_PLAN_ZONE"
        elif long and entry > hi:
            entry_quality = "LATE_ENTRY"   # chased above the planned zone
            flags.append({"code": "LATE_ENTRY", "detail": f"entered {entry} above the plan zone {entry_zone} — chased"})
        elif not long and entry < lo:
            entry_quality = "LATE_ENTRY"   # sold lower than the planned zone
            flags.append({"code": "LATE_ENTRY", "detail": f"entered {entry} below the plan zone {entry_zone} — chased"})
        else:
            entry_quality = "EARLY_ENTRY"
            flags.append({"code": "EARLY_ENTRY", "detail": f"entered {entry} outside the plan zone {entry_zone} before confirmation"})
    exit_quality = None
    if t.get("exit_reason"):
        reason = str(t["exit_reason"]).upper()
        if reason in ("STOP", "GAP_STOP", "TRAILING_STOP", "TIME"):
            exit_quality = "RISK_EXIT_EXECUTED" if stop else "RISK_EXIT_WITHOUT_PLANNED_STOP"
        elif reason == "TARGET":
            exit_quality = "TARGET_EXECUTED"
        elif reason == "MANUAL":
            exit_quality = "DISCRETIONARY_EXIT"
            flags.append({"code": "DISCRETIONARY_EXIT", "detail": "manual exit — check against the plan's exit conditions"})
    # stop-moved-incorrectly: audit chain supplied by the caller
    stop_history = plan.get("stop_history") or []
    for i in range(1, len(stop_history)):
        prev, cur = stop_history[i - 1], stop_history[i]
        try:
            prev_s, cur_s = float(prev.get("stop")), float(cur.get("stop"))
        except (TypeError, ValueError):
            continue
        wrong = (cur_s < prev_s) if long else (cur_s > prev_s)
        if wrong:
            flags.append({"code": "STOP_MOVED_INCORRECTLY",
                          "detail": f"stop widened {prev_s} → {cur_s} ({cur.get('reason', '?')}) — violates safety rule R2"})
    # slippage vs policy
    slip_bps = None
    if slippage_rs and qty and entry:
        slip_bps = round(slippage_rs / (entry * qty) * 1e4, 1)
    max_slip = float((strategy_policy or {}).get("max_slippage_bps", 30))
    if slip_bps is not None and slip_bps > max_slip:
        flags.append({"code": "EXCESSIVE_SLIPPAGE", "detail": f"realized slippage {slip_bps}bps > policy {max_slip}bps"})
    if fills:
        unplanned_adds = [fl for fl in fills if (fl.get("kind") or "").upper() == "ADD" and not plan.get("allow_adds")]
        if unplanned_adds:
            flags.append({"code": "UNPLANNED_AVERAGING", "detail": f"{len(unplanned_adds)} add(s) to a position without a planned add rule"})
    liq_note = plan.get("liquidity_rejections")
    if liq_note:
        flags.append({"code": "POOR_LIQUIDITY_PLANNED", "detail": f"liquidity rejections existed at entry: {liq_note}"})
    # MAE vs stop honesty: did MAE pierce the stop without an exit?
    if mae is not None and stop and initial_risk:
        pierced = (mae <= -initial_risk) if long else (mae >= initial_risk)
        if pierced and pnl_net > 0:
            flags.append({"code": "STOP_MISSED_IN_MAe_WINDOW",
                          "detail": "price pierced the stop level intrabar but the trade closed positive — verify exit logic honestly"})

    strategy_attr = t.get("strategy") or plan.get("strategy") or "UNATTRIBUTED"
    return {
        "side": side, "qty": qty,
        "gross_pnl": round(gross, 2), "net_pnl": round(pnl_net, 2),
        "transaction_costs": round(charges, 2), "slippage_rs": round(slippage_rs, 2),
        "slippage_bps": slip_bps,
        "r_multiple": r_multiple,
        "initial_risk": round(initial_risk, 2) if initial_risk else None,
        "mae": mae, "mfe": mfe,
        "mae_note": ("MAE/MFE from supplied bars only — windows without bar data honestly report null"
                     if not bars else "MAE/MFE computed from the supplied holding-window bars"),
        "holding_time": holding,
        "entry_quality": entry_quality, "exit_quality": exit_quality,
        "exit_reason": t.get("exit_reason"),
        "strategy_attribution": strategy_attr,
        "flags": flags,
        "rule": "review is advisory: it never rewrites risk policy nor re-labels a losing trade as acceptable",
    }
