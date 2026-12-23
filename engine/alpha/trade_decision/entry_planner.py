"""Entry planner — converts a setup candidate into a complete entry plan or a
first-class NO_TRADE with explicit structured reasons.

Outputs (per master prompt §3): instrument, strategy, direction, entry zone,
preferred entry, trigger, confirmations, invalidations, max entry deviation,
planned order type, expected holding period, regime compatibility, confidence
and supporting evidence.
"""
from __future__ import annotations

from alpha import EngineError
from alpha.trade_decision.stop_loss_engine import compute_initial_stop
from alpha.trade_decision.target_engine import compute_targets

# Expected holding periods by entry method (bars of the analysis timeframe).
HOLDING_PERIODS = {
    "BREAKOUT": "5-15 bars", "BREAKOUT_RETEST": "5-15 bars", "PULLBACK": "5-20 bars",
    "SR_REJECTION": "3-10 bars", "TREND_CONTINUATION": "10-30 bars",
    "MEAN_REVERSION": "3-10 bars", "VWAP_RECLAIM": "1-5 bars (intraday)",
    "VWAP_REJECTION": "1-5 bars (intraday)", "MOMENTUM_CONTINUATION": "3-10 bars",
    "RANGE_TRADING": "3-10 bars", "VOLATILITY_EXPANSION": "2-8 bars",
}


def _no_trade(reason: str, detail: str, extra: dict | None = None) -> dict:
    return {"verdict": "NO_TRADE", "reason_code": reason, "reason": detail,
            "evidence": extra or {}}


def plan_entry(candidate: dict, context: dict, regime: dict, params: dict | None = None,
               tick_size: float = 0.05, strategy: str = "", bars: list[dict] | None = None) -> dict:
    """Plan the entry for one candidate setup (or return NO_TRADE).

    params (all optional, strategy-configurable, never universal constants):
      max_entry_deviation_pct, breakout_buffer_pct, pullback_zone_pct,
      min_confidence, require_volume_confirmation
    """
    p = params or {}
    regime = regime or {}  # tolerate an absent regime assessment (unit-level use)
    last = context.get("last_close")
    if not last or last <= 0:
        raise EngineError("BAD_INPUT", "context.last_close missing")
    method = candidate.get("method")
    if not method:
        return _no_trade("NO_VALID_SETUP", "no candidate setup supplied")
    # regime compatibility gate
    if regime.get("blocked_methods") and method in regime["blocked_methods"]:
        return _no_trade("REGIME_INCOMPATIBLE",
                         f"{method} is excluded in regime {regime.get('regime_state')}",
                         {"regime": regime.get("regime_state"), "hard_blocked": regime["blocked_methods"]})
    min_conf = float(p.get("min_confidence", 0.45))
    if candidate.get("score", 0) < min_conf:
        return _no_trade("SETUP_INVALID",
                         f"setup score {candidate.get('score')} below policy minimum {min_conf}")

    direction = candidate["direction"]
    side = "BUY" if direction == "LONG" else "SELL"
    struct = context.get("structure") or {}
    vol = context.get("volatility") or {}
    atr = vol.get("atr14")
    if not atr or atr <= 0:
        return _no_trade("STOP_NOT_CALCULABLE",
                         "ATR unavailable/invalid — no honest stop can be computed",
                         {"atr14": atr})
    max_dev = float(p.get("max_entry_deviation_pct", 0.6))
    zone: list[float]
    trigger: str
    preferred: float
    confirm: list[str] = list(candidate.get("requirements") or [])
    invalidate: list[str] = []
    order_type = "LIMIT"

    if method == "BREAKOUT":
        hi = (context.get("direction") or {}).get("hi20")
        if not hi:
            return _no_trade("NO_VALID_SETUP", "breakout needs hi20 reference")
        buf = float(p.get("breakout_buffer_pct", 0.15))
        preferred = round(hi * (1 + buf / 100), 2)
        zone = [round(hi * (1 + buf / 200), 2), round(hi * (1 + buf * 1.5 / 100), 2)]
        trigger = f"close above {hi} ({hi}-level breakout) then hold above {zone[0]}"
        invalidate = ["close back below breakout level", "volume expansion fails"]
        order_type = "STOP" if preferred > last else "LIMIT"
    elif method in ("PULLBACK", "MEAN_REVERSION", "SR_REJECTION", "RANGE_TRADING"):
        ref = struct.get("support") if direction == "LONG" else struct.get("resistance")
        if not ref:
            return _no_trade("NO_VALID_SETUP", f"{method} needs a structural reference level")
        zpct = float(p.get("pullback_zone_pct", 1.0))
        if direction == "LONG":
            zone = [round(ref, 2), round(ref * (1 + zpct / 100), 2)]
            trigger = f"rejection/hold evidence at {ref} (support) — bullish confirmation bar"
            invalidate = ["daily close below support", "support level breaks with volume"]
            preferred = round(min(zone[1], last), 2)
        else:
            zone = [round(ref * (1 - zpct / 100), 2), round(ref, 2)]
            trigger = f"rejection/hold evidence at {ref} (resistance) — bearish confirmation bar"
            invalidate = ["daily close above resistance", "resistance breaks with volume"]
            preferred = round(max(zone[0], last), 2)
    elif method in ("TREND_CONTINUATION", "MOMENTUM_CONTINUATION"):
        band = atr * float(p.get("continuation_atr_back", 1.0))
        if direction == "LONG":
            preferred = round(max(last - band, last * 0.98), 2)
            zone = [preferred, last]
            trigger = "pullback within trend holds and momentum resumes (higher low forms)"
            invalidate = ["trend structure flips (LH/LL)", "momentum stalls below 20-EMA"]
        else:
            preferred = round(min(last + band, last * 1.02), 2)
            zone = [last, preferred]
            trigger = "pullback within downtrend stalls and lower low forms"
            invalidate = ["trend structure flips (HH/HL)", "momentum resumes above 20-EMA"]
        order_type = "LIMIT"
    elif method in ("VWAP_RECLAIM", "VWAP_REJECTION"):
        vwap = struct.get("vwap")
        if not vwap:
            return _no_trade("NO_VALID_SETUP", "VWAP method requires session VWAP (intraday bars)")
        preferred = round(vwap, 2)
        zone = [round(vwap * 0.999, 2), round(vwap * 1.001, 2)]
        trigger = ("VWAP reclaimed and holds above" if direction == "LONG"
                   else "VWAP rejected and price holds below")
        invalidate = ["price collapses back through VWAP on volume", "session regime flips"]
    elif method == "VOLATILITY_EXPANSION":
        hi = (context.get("direction") or {}).get("hi20")
        lo = (context.get("direction") or {}).get("lo20")
        edge = hi if direction == "LONG" else lo
        if not edge:
            return _no_trade("NO_VALID_SETUP", "volatility expansion needs a range edge reference")
        preferred = round(edge, 2)
        zone = [round(edge * (0.999 if direction == "LONG" else 0.997), 2),
                round(edge * (1.003 if direction == "LONG" else 1.001), 2)]
        trigger = f"range edge {'break above ' + str(hi) if direction == 'LONG' else 'break below ' + str(lo)} with ATR expansion"
        invalidate = ["expansion reverses immediately (failed break)", "news-driven gap without follow-through"]
        order_type = "STOP"
    else:
        return _no_trade("NO_VALID_SETUP", f"unknown entry method {method}")

    # entry zone sanity: LONG zone below preferred entry ceiling; SHORT above
    if direction == "LONG" and zone[1] < zone[0]:
        zone = [zone[1], zone[0]]

    # Stop method selection: the caller's explicit stop_method always wins;
    # otherwise structure-anchored setups stop at the level that INVALIDATES
    # them (SR), trend entries use the swing extreme, breakout/volatility use
    # ATR. If the primary method cannot produce a geometrically valid stop
    # (e.g. the swing extreme sits inside the entry zone), the engine falls
    # back to the ATR stop and, failing that, refuses honestly — it never
    # fabricates a stop and never ships a plan with wrong-side geometry.
    default_method = {
        "BREAKOUT": "ATR", "VOLATILITY_EXPANSION": "ATR",
        "PULLBACK": "SR", "SR_REJECTION": "SR", "MEAN_REVERSION": "SR",
        "RANGE_TRADING": "SR",
        "TREND_CONTINUATION": "SWING", "MOMENTUM_CONTINUATION": "SWING",
        "VWAP_RECLAIM": "ATR", "VWAP_REJECTION": "ATR",
    }.get(method, "ATR")
    chain = [str(p.get("stop_method") or default_method), "ATR"]
    stop: dict | None = None
    stop_attempts: list[dict] = []
    for attempt_method in chain:
        res_stop = compute_initial_stop(
            attempt_method, side, preferred,
            {"atr": atr, "atr_mult": p.get("stop_atr_mult", 2.0),
             "stop_pct": p.get("stop_pct", 2.0),
             "swing_lookback": p.get("swing_lookback", 10),
             "tick_size": tick_size},
            context, bars)
        stop_attempts.append({"method": attempt_method, "status": res_stop.get("status"),
                              "reason": res_stop.get("reason") or res_stop.get("detail")})
        if res_stop.get("status") == "OK":
            stop = res_stop
            break
    if stop is None:
        return _no_trade("STOP_NOT_CALCULABLE",
                         "no stop method in the policy chain produced a valid stop "
                         f"(attempts: {stop_attempts})", {"stop_attempts": stop_attempts})
    if len(stop_attempts) > 1:
        stop["fallback_from"] = stop_attempts[0]["method"]

    targets = compute_targets(side, preferred, stop["stop_price"], p, context)
    if targets.get("status") != "OK":
        return _no_trade("RR_UNACCEPTABLE", targets.get("reason", "target engine refused"))

    rr = targets.get("reward_risk_ratio")
    min_rr = float(p.get("min_risk_reward", 1.2))
    if rr is None or rr < min_rr:
        return _no_trade("RR_UNACCEPTABLE",
                         f"reward/risk {rr} below strategy policy minimum {min_rr}",
                         {"rr": rr, "policy_min": min_rr})

    plan = {
        "verdict": "TRADE_AUTHORIZED_PENDING_VALIDATION",
        "instrument": p.get("symbol", ""),
        "strategy": strategy or method,
        "method": method,
        "direction": direction,
        "side": side,
        "entry_zone": zone,
        "preferred_entry": preferred,
        "entry_trigger": trigger,
        "confirmation_conditions": confirm,
        "invalidation_conditions": invalidate,
        "max_entry_deviation_pct": max_dev,
        "planned_order_type": order_type,
        "expected_holding_period": HOLDING_PERIODS.get(method, "strategy-defined"),
        "regime_compatible": method in (regime.get("favored_methods") or [method]),
        "setup_confidence": candidate.get("score"),
        "evidence": candidate.get("evidence") or [],
        "stop_plan": stop,
        "target_plan": targets,
        "notes": ["final authorization still requires sizing, liquidity, portfolio exposure, "
                  "checklist and the deterministic risk gate (risk.evaluate)"],
    }
    return plan
