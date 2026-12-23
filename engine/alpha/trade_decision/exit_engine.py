"""Exit engine — evaluates ALL exit signals for an open position and returns
the binding decision. Mandatory risk exits (STOP_LOSS, RISK_LIMIT_BREACH,
DATA_OR_EXECUTION_INTEGRITY_FAILURE, END_OF_SESSION, EXPIRY_RISK, TIME_STOP)
are flagged overridable=False: an AI agent (or any LLM output) can never
suppress them. The deterministic risk service remains the final authority.
"""
from __future__ import annotations

import math

from alpha import EngineError
from alpha.trade_decision.target_engine import MANDATORY_EXITS

SIGNAL_CATALOG = [
    {"code": "STOP_LOSS", "mandatory": True},
    {"code": "TARGET_REACHED", "mandatory": False},
    {"code": "TREND_REVERSAL", "mandatory": False},
    {"code": "REGIME_DETERIORATION", "mandatory": False},
    {"code": "THESIS_INVALIDATED", "mandatory": False},
    {"code": "TIME_STOP", "mandatory": True},
    {"code": "MAX_HOLDING_PERIOD", "mandatory": False},
    {"code": "UNEXPECTED_VOLATILITY", "mandatory": False},
    {"code": "LIQUIDITY_DETERIORATION", "mandatory": False},
    {"code": "RISK_LIMIT_BREACH", "mandatory": True},
    {"code": "END_OF_SESSION", "mandatory": True},
    {"code": "EXPIRY_RISK", "mandatory": True},
    {"code": "DATA_OR_EXECUTION_INTEGRITY_FAILURE", "mandatory": True},
]


def _finite(v) -> bool:
    return v is not None and isinstance(v, (int, float)) and math.isfinite(float(v))


def evaluate_exit(position: dict, market: dict, plan: dict,
                  risk_state: dict | None = None, actor: str = "SYSTEM") -> dict:
    """position: {side LONG|SHORT, qty, entry, current_stop, bars_held, targets_hit?}
    market:  {last_price, regime?, atr_pct?, liquidity_ok?, data_integrity_ok?,
              session_state?, expiry_bars_away?, thesis_valid?}
    plan:    {targets [{no, price}], time_stop_bars?, max_holding_bars?,
              volatility_floor_pct?}
    risk_state: {kill_switch?, daily_loss_breached?, risk_limit_breach?} — from
              the deterministic risk service (never from an AI agent).
    Returns {exit: CODE|None, mandatory, overridable, qty, evidence[], signals[]}
    """
    pos = position or {}
    mkt = market or {}
    plan = plan or {}
    rs = risk_state or {}
    side = (pos.get("side") or "").upper()
    if side not in ("LONG", "SHORT"):
        raise EngineError("BAD_INPUT", "position.side must be LONG|SHORT")
    long = side == "LONG"
    qty = int(pos.get("qty") or 0)
    if qty <= 0:
        raise EngineError("BAD_INPUT", "qty must be positive")
    entry = pos.get("entry")
    stop = pos.get("current_stop") or pos.get("stop")
    if not (_finite(entry) and float(entry) > 0):
        raise EngineError("BAD_INPUT", "position.entry required")
    entry = float(entry)
    signals: list[dict] = []

    def sig(code: str, fired: bool, detail: str, evidence: dict | None = None) -> None:
        meta = next(s for s in SIGNAL_CATALOG if s["code"] == code)
        signals.append({"code": code, "fired": bool(fired), "detail": detail,
                        "mandatory": meta["mandatory"],
                        "overridable": not meta["mandatory"], "evidence": evidence or {}})

    last = mkt.get("last_price")
    if not (_finite(last) and float(last) > 0):
        sig("DATA_OR_EXECUTION_INTEGRITY_FAILURE", True,
            "no valid labeled last price — data integrity failure (fail-closed)")
    else:
        last = float(last)
        # 1. stop loss (the mandatory protective exit)
        if _finite(stop) and float(stop) > 0:
            hit = (last <= float(stop)) if long else (last >= float(stop))
            sig("STOP_LOSS", hit,
                f"last {last} vs stop {float(stop)} ({'LONG stop below' if long else 'SHORT stop above'})",
                {"stop": float(stop), "last": last})
        # 2. targets (advisory here — trade manager books partials; full exit at T3/remainder)
        for t in plan.get("targets") or []:
            tp = float(t.get("price") or 0)
            if tp <= 0:
                continue
            reached = (last >= tp) if long else (last <= tp)
            sig("TARGET_REACHED", reached, f"T{t.get('no')} at {tp} ({'reached' if reached else 'pending'})",
                {"target": tp, "last": last})
        # 3. regime / thesis / volatility / liquidity
        regime = (mkt.get("regime") or "").upper()
        sig("REGIME_DETERIORATION", regime in ("CRISIS", "HIGH_VOLATILITY") and plan.get("regime_sensitive", True),
            f"regime={regime or 'UNKNOWN'}", {"regime": regime})
        if mkt.get("thesis_valid") is False:
            sig("THESIS_INVALIDATED", True, "trade thesis invalidated (caller-supplied evidence)")
        vol_floor = plan.get("volatility_floor_pct")
        atr_pct = mkt.get("atr_pct")
        if vol_floor and _finite(atr_pct) and float(atr_pct) > float(vol_floor):
            sig("UNEXPECTED_VOLATILITY", True,
                f"ATR% {atr_pct} above floor {vol_floor}", {"atr_pct": atr_pct, "floor": vol_floor})
        if mkt.get("liquidity_ok") is False:
            sig("LIQUIDITY_DETERIORATION", True, "liquidity checks failed for this instrument")
        # 4. time
        held = int(pos.get("bars_held") or 0)
        if plan.get("time_stop_bars") and held >= int(plan["time_stop_bars"]):
            pnl_pct = ((last - entry) / entry if long else (entry - last) / entry) * 100
            sig("TIME_STOP", pnl_pct < 0, f"{held} bars held, position {'losing' if pnl_pct < 0 else 'profitable'}",
                {"bars_held": held, "pnl_pct": round(pnl_pct, 2)})
        if plan.get("max_holding_bars") and held >= int(plan["max_holding_bars"]):
            sig("MAX_HOLDING_PERIOD", True, f"{held} bars ≥ max {plan['max_holding_bars']}")
        # 5. session / expiry
        sess = (mkt.get("session_state") or "").upper()
        sig("END_OF_SESSION", sess in ("PRE_CLOSE", "CLOSING"), f"session_state={sess or 'UNKNOWN'}")
        if mkt.get("expiry_bars_away") is not None:
            away = int(mkt["expiry_bars_away"])
            sig("EXPIRY_RISK", away <= plan.get("expiry_guard_bars", 1),
                f"expiry {away} bars away (guard {plan.get('expiry_guard_bars', 1)})")
    # 6. deterministic risk-service states (never AI-supplied)
    if rs.get("kill_switch"):
        sig("RISK_LIMIT_BREACH", True, "kill switch engaged — all positions must flatten")
    if rs.get("daily_loss_breached"):
        sig("RISK_LIMIT_BREACH", True, "daily loss limit breached")
    if rs.get("risk_limit_breach"):
        sig("RISK_LIMIT_BREACH", True, str(rs.get("risk_limit_detail") or "portfolio risk limit breached"))
    if mkt.get("data_integrity_ok") is False:
        sig("DATA_OR_EXECUTION_INTEGRITY_FAILURE", True, "data integrity flag from the data department")

    fired = [s for s in signals if s["fired"]]
    mandatory = [s for s in fired if s["mandatory"]]
    # priority: mandatory first (order of catalog), else first advisory
    chosen = mandatory[0] if mandatory else (fired[0] if fired else None)
    return {
        "exit": chosen["code"] if chosen else None,
        "mandatory": bool(chosen and chosen["mandatory"]),
        "overridable": bool(chosen and not chosen["mandatory"]),
        "qty": qty if chosen else 0,
        "signals": signals,
        "fired_signals": [s["code"] for s in fired],
        "rule": ("an AI agent may NOT override a mandatory exit; advisory exits require policy authorization"
                 if chosen else "no exit signal fired — position stays managed by the trade manager"),
        "actor": actor,
    }


def is_mandatory(code: str) -> bool:
    return code in MANDATORY_EXITS
