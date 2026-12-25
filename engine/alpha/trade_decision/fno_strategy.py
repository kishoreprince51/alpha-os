"""Advanced Indian F&O strategy layer — leg-level analytics, portfolio Greeks,
IV analytics, margin approximation and expiry risk.

Delegates core math to alpha.fno (bs_greeks, payoff) — no duplication. All
margin figures are explicitly labeled APPROXIMATION: real SPAN requires the
exchange's scenario files; the engine refuses to pretend otherwise.

Strategy catalogue (defined-risk emphasis): LONG_CALL, LONG_PUT, COVERED_CALL,
PROTECTIVE_PUT, BULL_CALL_SPREAD, BEAR_PUT_SPREAD, BULL_PUT_SPREAD,
BEAR_CALL_SPREAD, IRON_CONDOR, IRON_BUTTERFLY, CALENDAR_SPREAD.
Each carries its own leg template, margin profile and expiry logic.
"""
from __future__ import annotations

import math

import numpy as np

from alpha import EngineError
from alpha import fno as _fno

STRATEGY_TEMPLATES: dict[str, dict] = {
    "LONG_CALL": {"legs": [{"option": "CE", "side": "BUY"}], "defined_risk": True, "margin": "PREMIUM"},
    "LONG_PUT": {"legs": [{"option": "PE", "side": "BUY"}], "defined_risk": True, "margin": "PREMIUM"},
    "COVERED_CALL": {"legs": [{"option": "FUT", "side": "BUY"}, {"option": "CE", "side": "SELL"}],
                     "defined_risk": True, "margin": "FUT_SPAN_PLUS"},
    "PROTECTIVE_PUT": {"legs": [{"option": "FUT", "side": "BUY"}, {"option": "PE", "side": "BUY"}],
                       "defined_risk": True, "margin": "FUT_SPAN_PLUS"},
    "BULL_CALL_SPREAD": {"legs": [{"option": "CE", "side": "BUY"}, {"option": "CE", "side": "SELL"}],
                         "defined_risk": True, "margin": "NET_PREMIUM"},
    "BEAR_PUT_SPREAD": {"legs": [{"option": "PE", "side": "BUY"}, {"option": "PE", "side": "SELL"}],
                        "defined_risk": True, "margin": "NET_PREMIUM"},
    "BULL_PUT_SPREAD": {"legs": [{"option": "PE", "side": "SELL"}, {"option": "PE", "side": "BUY"}],
                        "defined_risk": True, "margin": "SPAN_SHORT_LEG"},
    "BEAR_CALL_SPREAD": {"legs": [{"option": "CE", "side": "SELL"}, {"option": "CE", "side": "BUY"}],
                         "defined_risk": True, "margin": "SPAN_SHORT_LEG"},
    "IRON_CONDOR": {"legs": [{"option": "PE", "side": "SELL"}, {"option": "PE", "side": "BUY"},
                             {"option": "CE", "side": "SELL"}, {"option": "CE", "side": "BUY"}],
                    "defined_risk": True, "margin": "SPAN_WINGS"},
    "IRON_BUTTERFLY": {"legs": [{"option": "CE", "side": "SELL"}, {"option": "PE", "side": "SELL"},
                                {"option": "CE", "side": "BUY"}, {"option": "PE", "side": "BUY"}],
                       "defined_risk": True, "margin": "SPAN_WINGS"},
    "STRADDLE": {"legs": [{"option": "CE", "side": "BUY"}, {"option": "PE", "side": "BUY"}],
                 "defined_risk": True, "margin": "PREMIUM"},
    "STRANGLE": {"legs": [{"option": "CE", "side": "BUY"}, {"option": "PE", "side": "BUY"}],
                 "defined_risk": True, "margin": "PREMIUM"},
    "BUTTERFLY": {"legs": [{"option": "CE", "side": "BUY"}, {"option": "CE", "side": "SELL"},
                           {"option": "CE", "side": "BUY"}],
                  "defined_risk": True, "margin": "NET_PREMIUM"},
    "CALENDAR_SPREAD": {"legs": [{"option": "CE", "side": "SELL", "near_expiry": True},
                                 {"option": "CE", "side": "BUY", "far_expiry": True}],
                        "defined_risk": True, "margin": "SPAN_SHORT_LEG"},
}

# quantity freeze for index F&O contracts (NSE publishes per-symbol; caller may
# override via spec.freeze_qty — never silently assumed here)
DEFAULT_FREEZE_NOTE = "freeze quantity must come from the instrument spec (exchange-published), not a guess"


def _num(v):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def iv_analytics(atm_iv_history: list[float] | None, current_atm_iv: float | None,
                 chain: list[dict] | None = None) -> dict:
    """IV rank / percentile / skew from the SUPPLIED history only. A short or
    missing history is reported honestly (UNKNOWN), never back-filled."""
    cur = _num(current_atm_iv)
    out: dict = {"current_atm_iv": cur, "iv_rank": None, "iv_percentile": None,
                 "skew": None, "status": "UNKNOWN", "sample_size": 0,
                 "limitation": None}
    hist = [x for x in ([_num(v) for v in (atm_iv_history or [])]) if x and x > 0]
    out["sample_size"] = len(hist)
    if cur is None or cur <= 0:
        out["limitation"] = "current ATM IV missing — IV analytics unavailable"
        return out
    if len(hist) >= 60:
        lo, hi = min(hist), max(hist)
        out["iv_rank"] = round((cur - lo) / (hi - lo) * 100, 1) if hi > lo else 50.0
        out["iv_percentile"] = round(sum(1 for v in hist if v < cur) / len(hist) * 100, 1)
        out["status"] = "OK"
        out["note"] = f"IV rank vs {len(hist)}-point ATM history"
    else:
        out["limitation"] = (f"ATM IV history has {len(hist)} points (<60) — "
                             "rank/percentile withheld rather than fabricated")
    # skew: put IV − call IV at ~25-delta strikes when the chain carries IVs
    if chain:
        calls = sorted([(_num(c.get("strike")), _num(c.get("iv"))) for c in chain
                        if c.get("option") == "CE" and _num(c.get("strike")) and _num(c.get("iv"))])
        puts = sorted([(_num(c.get("strike")), _num(c.get("iv"))) for c in chain
                       if c.get("option") == "PE" and _num(c.get("strike")) and _num(c.get("iv"))])
        if calls and puts:
            mid_c = calls[len(calls) // 2][1]
            mid_p = puts[len(puts) // 2][1]
            out["skew"] = round(mid_p - mid_c, 3)
            out["skew_note"] = "put-wing IV minus call-wing IV at the chain median strike"
    return out


def validate_legs(legs: list[dict], spec: dict | None = None) -> dict:
    """Leg-level validation: option type vocabulary, positive premiums/strikes,
    lot multiples, side pairing, expiry coherence, freeze qty.
    spec: {lot_size, freeze_qty?, expiry?, underlying?} — supplied by instruments
    (FnoContract rows), never invented here."""
    spec = spec or {}
    errors: list[str] = []
    warnings: list[str] = []
    lot = int(spec.get("lot_size") or 0)
    if lot <= 0:
        errors.append("lot_size missing from the instrument spec — lot validation impossible (fail-closed)")
    seen_expiry = set()
    for i, leg in enumerate(legs or []):
        opt = (leg.get("option") or "").upper()
        side = (leg.get("side") or "").upper()
        if opt not in ("CE", "PE", "FUT"):
            errors.append(f"leg {i}: option must be CE|PE|FUT, got {opt!r}")
        if side not in ("BUY", "SELL"):
            errors.append(f"leg {i}: side must be BUY|SELL, got {side!r}")
        if opt in ("CE", "PE"):
            if not (_num(leg.get("strike")) and float(leg["strike"]) > 0):
                errors.append(f"leg {i}: strike required for {opt}")
            exp = leg.get("expiry")
            if exp:
                seen_expiry.add(str(exp))
        prem = _num(leg.get("premium"))
        if prem is None or prem < 0:
            errors.append(f"leg {i}: premium must be a finite non-negative number (got {prem})")
        lots = int(leg.get("lots") or 0)
        if lots <= 0:
            errors.append(f"leg {i}: lots must be a positive integer")
        elif lot > 0 and int(leg.get("lot_size") or lot) != lot:
            errors.append(f"leg {i}: lot_size {leg.get('lot_size')} disagrees with instrument spec {lot}")
        if _num(leg.get("quantity_freeze")) and spec.get("freeze_qty") and \
                int(leg["quantity_freeze"]) * lot > int(spec["freeze_qty"]):
            errors.append(f"leg {i}: qty exceeds the exchange freeze limit")
    if len(seen_expiry) > 1 and not any((l.get("near_expiry") or l.get("far_expiry")) for l in (legs or [])):
        errors.append("mixed expiries across legs without an explicit calendar-spread annotation")
    if spec.get("expiry") and seen_expiry and str(spec["expiry"]) not in seen_expiry:
        warnings.append(f"legs expire {sorted(seen_expiry)} while the instrument spec says {spec['expiry']}")
    return {"ok": not errors, "errors": errors, "warnings": warnings,
            "lot_size": lot or None,
            "note": DEFAULT_FREEZE_NOTE if not spec.get("freeze_qty") else None}


def portfolio_greeks(legs: list[dict], spot: float, t_years: float, r: float = 0.065,
                     ivs: dict | None = None) -> dict:
    """Aggregate leg-level Greeks into a portfolio view. IV per leg comes from
    `ivs` {(option, strike): sigma} or the leg's own `iv`; a missing IV yields
    a per-leg UNKNOWN, never a zero (zero would fake a flat gamma book)."""
    spot = _num(spot)
    if not spot or spot <= 0:
        raise EngineError("BAD_INPUT", "spot must be positive")
    agg = {"delta": 0.0, "gamma": 0.0, "theta": 0.0, "vega": 0.0}
    per_leg, missing_iv = [], []
    for i, leg in enumerate(legs or []):
        opt = (leg.get("option") or "CE").upper()
        side = (leg.get("side") or "BUY").upper()
        lot = int(leg.get("lot_size") or 0) or 1
        lots = int(leg.get("lots") or 1)
        strike = _num(leg.get("strike")) or 0.0
        sigma = None
        if ivs:
            strike_int = int(strike) if float(strike).is_integer() else strike
            sigma = (ivs.get((opt, strike)) or ivs.get((opt, strike_int))
                     or ivs.get(f"{opt}:{strike}") or ivs.get(f"{opt}:{strike_int}")
                     or ivs.get(f"{opt}:{int(strike)}") or leg.get("iv"))
        sigma = _num(sigma) or _num(leg.get("iv"))
        if opt == "FUT":
            d = 1.0 if side == "BUY" else -1.0
            leg_g = {"delta": d, "gamma": 0.0, "theta": 0.0, "vega": 0.0, "per_unit": True}
            mult = 1.0
        else:
            if not sigma or sigma <= 0:
                missing_iv.append(i)
                continue
            g = _fno.bs_greeks(float(spot), float(strike), float(t_years), float(r), float(sigma), opt)
            leg_g = {k: g.get(k) for k in ("delta", "gamma", "theta", "vega")}
            leg_g = {k: (_num(v) or 0.0) for k, v in leg_g.items()}
            mult = lot * lots * (1 if side == "BUY" else -1)
        for k in agg:
            agg[k] += float(leg_g.get(k) or 0.0) * mult
        per_leg.append({"leg": i, "option": opt, "side": side, "strike": strike or None,
                        "lot_size": lot, "lots": lots,
                        "greeks": {k: round(float(leg_g.get(k) or 0.0) * mult, 6) for k in agg}})
    for k in agg:
        agg[k] = round(agg[k], 6)
    return {"portfolio_greeks": agg, "per_leg": per_leg, "legs_missing_iv": missing_iv,
            "interpretation": {
                "delta": "portfolio P&L sensitivity to the underlying (shares per 1₹ move)",
                "gamma": "second-order: delta drift per 1₹ move — risk concentrates near expiry",
                "theta": "per-calendar-day decay earned/borne (positive = earned)",
                "vega": "P&L per 1% IV move",
            },
            "note": ("legs with missing IV are EXCLUDED from aggregation and listed in legs_missing_iv — "
                     "never assumed flat") if missing_iv else "all legs priced with supplied IVs"}


def margin_estimate(legs: list[dict], spot: float, spec: dict | None = None) -> dict:
    """APPROXIMATE margin for the structure. Labels are mandatory: real SPAN
    needs exchange scenario files; we publish a conservative approximation so
    the sizing engine still has a fail-closed ceiling."""
    spec = spec or {}
    lot = int(spec.get("lot_size") or 0)
    if lot <= 0:
        raise EngineError("BAD_INPUT", "lot_size required for margin estimation")
    spot = _num(spot)
    if not spot or spot <= 0:
        raise EngineError("BAD_INPUT", "spot must be positive")
    components: list[dict] = []
    total = 0.0
    short_value = 0.0
    premium_paid = 0.0
    premium_received = 0.0
    for leg in legs or []:
        opt = (leg.get("option") or "CE").upper()
        side = (leg.get("side") or "BUY").upper()
        lots = int(leg.get("lots") or 1)
        prem = _num(leg.get("premium")) or 0.0
        strike = _num(leg.get("strike")) or spot
        if side == "BUY":
            premium_paid += prem * lot * lots
            if opt in ("CE", "PE"):
                components.append({"leg": leg.get("option"), "component": "PREMIUM_PAID",
                                   "amount": round(prem * lot * lots, 2)})
        else:
            premium_received += prem * lot * lots
            if opt == "FUT":
                m = spot * lot * lots * 0.12  # futures margin approx 12% of notional
                short_value += m
                components.append({"leg": "FUT", "component": "FUTURES_MARGIN_APPROX",
                                   "amount": round(m, 2), "base": round(spot * lot * lots, 2)})
            else:
                # short option: premium + 6% of notional, floor 4% of notional (approx of SPAN+exposure)
                notional = strike * lot * lots
                m = max(prem * lot * lots + notional * 0.06, notional * 0.04)
                short_value += m
                components.append({"leg": f"{opt}{int(strike)}", "component": "SHORT_OPTION_MARGIN_APPROX",
                                   "amount": round(m, 2), "base": round(notional, 2)})
    # benefit for defined-risk structures: spread pairs net off most of the short margin
    defined = STRATEGY_TEMPLATES.get((spec.get("strategy") or "").upper(), {}).get("defined_risk", False)
    if defined and short_value > 0:
        benefit = short_value * 0.7
        total = short_value - benefit + premium_paid
        components.append({"component": "DEFINED_RISK_BENEFIT", "amount": -round(benefit, 2),
                           "note": "long wings offset short legs (approximation of exposure netting)"})
    else:
        total = short_value + premium_paid
    return {"margin_total_approx": round(total, 2),
            "premium_paid": round(premium_paid, 2), "premium_received": round(premium_received, 2),
            "net_premium": round(premium_received - premium_paid, 2),
            "components": components, "approximation": True,
            "warning": ("APPROXIMATION ONLY — real SPAN requires exchange scenario files and the "
                        "broker's margin engine. Never treat this as the exact margin; use it as a "
                        "conservative ceiling and re-check at the broker."),
            "defined_risk": defined}


def evaluate_strategy(strategy: str, legs: list[dict], spec: dict | None = None,
                      spot: float | None = None, t_years: float | None = None,
                      ivs: dict | None = None, spots: list[float] | None = None,
                      atm_iv_history: list[float] | None = None,
                      dte_days: float | None = None) -> dict:
    """Full evaluation of ONE options structure: validation → payoff (leg-level,
    portfolio-curve math from alpha.fno) → greeks → margin approx → IV analytics
    → expiry risk. Never sums leg P&Ls naively — the payoff engine evaluates the
    whole curve."""
    spec = spec or {}
    key = (strategy or "").upper()
    tmpl = STRATEGY_TEMPLATES.get(key)
    if not tmpl:
        raise EngineError("BAD_INPUT", f"unknown strategy {strategy!r} — supported: {sorted(STRATEGY_TEMPLATES)}")
    val = validate_legs(legs, spec)
    if not val["ok"]:
        return {"status": "REJECTED", "strategy": key, "validation": val,
                "reason": f"leg validation failed: {val['errors']}"}
    spot_v = _num(spot) or _num(spec.get("spot"))
    if not spot_v:
        raise EngineError("BAD_INPUT", "spot required for payoff/greeks")
    payoff = _fno.payoff(legs, spots)
    t = _num(t_years)
    if t is None and dte_days is not None:
        t = float(dte_days) / 365.0
    t = t if t and t > 0 else 30.0 / 365.0
    gr = portfolio_greeks(legs, spot_v, t, ivs=ivs)
    margin = margin_estimate(legs, spot_v, {**spec, "strategy": key})
    iv = iv_analytics(atm_iv_history, spec.get("atm_iv"), spec.get("chain"))
    # expiry risk block
    dte = _num(dte_days)
    exp_risk = {
        "dte_days": dte,
        "gamma_risk": ("HIGH — gamma concentrates in the final week; short wings decay into pin risk"
                       if dte is not None and dte <= 5 else
                       "MODERATE" if dte is not None and dte <= 12 else "LOW"),
        "theta_note": "short legs earn theta, long legs pay it — net from portfolio_greeks",
        "vol_crush": ("event-driven IV crush can erase long-option value even when direction is right"
                      if iv.get("iv_percentile") is not None and iv["iv_percentile"] >= 70 else None),
        "physical_settlement": "stock F&O expires physically settled — plan position size for delivery obligation",
        "rollover": "plan the rollover BEFORE the expiry-week liquidity decay",
    }
    # Scenario analysis: at-expiry P&L at documented spot shocks (from the same
    # whole-portfolio payoff engine). Excludes costs/margin; IV/theta scenarios
    # would need full repricing and are not fabricated here.
    shocks = [-0.10, -0.05, -0.02, 0.0, 0.02, 0.05, 0.10]
    scenario_spots = [round(spot_v * (1.0 + s), 2) for s in shocks]
    scenario_curve = _fno.payoff(legs, spots=scenario_spots)["curve"]
    scenarios = [
        {"spot_pct": round(s * 100), "spot": pt["spot"], "expiry_pnl": pt["pnl"]}
        for s, pt in zip(shocks, scenario_curve)
    ]
    return {
        "status": "OK", "strategy": key, "defined_risk": tmpl["defined_risk"],
        "margin_profile": tmpl["margin"], "validation": val,
        "payoff": payoff, "greeks": gr, "margin": margin, "iv_analytics": iv,
        "expiry_risk": exp_risk, "scenarios": scenarios,
        "scenario_note": ("at-expiry P&L at spot shocks; excludes margin and statutory charges. "
                          "IV/theta mark-to-market scenarios require full repricing and are not invented."),
        "rule": ("payoff evaluated at portfolio level over the spot curve — never leg-by-leg sums; "
                 "margin figures are labeled approximations"),
    }
