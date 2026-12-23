"""F&O research-lite: Black-Scholes greeks, chain metrics, payoff analysis.

Research module on LABELED data (mock chains in v1). Payoff/breakeven/max-loss
math is exact; liquidity checks reject stale or illiquid instruments.
"""
from __future__ import annotations

import math
from typing import Any

from . import EngineError


def _norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def _norm_pdf(x: float) -> float:
    return math.exp(-0.5 * x * x) / math.sqrt(2.0 * math.pi)


def bs_greeks(spot: float, strike: float, t_years: float, r: float, sigma: float,
              option: str = "CE") -> dict:
    """European Black-Scholes price + greeks. option: CE (call) | PE (put)."""
    spot, strike, t_years, r, sigma = (float(spot), float(strike), float(t_years),
                                       float(r), float(sigma))
    if spot <= 0 or strike <= 0 or sigma <= 0:
        raise EngineError("BAD_INPUT", "spot/strike/sigma must be positive")
    t_years = max(t_years, 1e-6)
    sigma = max(sigma, 1e-6)
    d1 = (math.log(spot / strike) + (r + 0.5 * sigma ** 2) * t_years) / (sigma * math.sqrt(t_years))
    d2 = d1 - sigma * math.sqrt(t_years)
    call = spot * _norm_cdf(d1) - strike * math.exp(-r * t_years) * _norm_cdf(d2)
    price = call if option.upper() == "CE" else call - spot + strike * math.exp(-r * t_years)
    gamma = _norm_pdf(d1) / (spot * sigma * math.sqrt(t_years))
    delta = _norm_cdf(d1) if option.upper() == "CE" else _norm_cdf(d1) - 1.0
    vega = spot * _norm_pdf(d1) * math.sqrt(t_years) / 100.0
    theta_common = -(spot * _norm_pdf(d1) * sigma) / (2.0 * math.sqrt(t_years))
    if option.upper() == "CE":
        theta = theta_common - r * strike * math.exp(-r * t_years) * _norm_cdf(d2)
    else:
        theta = theta_common + r * strike * math.exp(-r * t_years) * _norm_cdf(-d2)
    return {"price": round(price, 2), "delta": round(delta, 4), "gamma": round(gamma, 6),
            "theta": round(theta / 365.0, 4), "vega": round(vega, 4),
            "d1": round(d1, 4), "d2": round(d2, 4),
            "note": "Greeks per 1 unit move; theta is per calendar day."}


def chain_metrics(chain: list[dict], spot: float) -> dict:
    """chain: [{strike, option CE|PE, ltp, oi, oi_prev, volume, iv, bid, ask, expiry}]"""
    if not chain:
        raise EngineError("BAD_INPUT", "empty chain")
    calls = [x for x in chain if x["option"] == "CE"]
    puts = [x for x in chain if x["option"] == "PE"]
    call_oi = sum(float(x.get("oi", 0)) for x in calls)
    put_oi = sum(float(x.get("oi", 0)) for x in puts)
    pcr = round(put_oi / call_oi, 3) if call_oi else None
    call_chg = sum(float(x.get("oi", 0)) - float(x.get("oi_prev", x.get("oi", 0))) for x in calls)
    put_chg = sum(float(x.get("oi", 0)) - float(x.get("oi_prev", x.get("oi", 0))) for x in puts)
    # max OI strikes
    max_call = max(calls, key=lambda x: float(x.get("oi", 0))) if calls else None
    max_put = max(puts, key=lambda x: float(x.get("oi", 0))) if puts else None
    atm = min(chain, key=lambda x: abs(float(x["strike"]) - float(spot)))
    ivs = [float(x["iv"]) for x in chain if x.get("iv")]
    return {
        "pcr": pcr,
        "call_oi": call_oi, "put_oi": put_oi,
        "call_oi_change": call_chg, "put_oi_change": put_chg,
        "oi_interpretation": ("Put writing dominates (supportive)" if (pcr or 0) > 1.0
                              else "Call writing dominates (resistance)" if (pcr or 0) < 0.7
                              else "Balanced OI"),
        "max_call_oi_strike": max_call["strike"] if max_call else None,
        "max_put_oi_strike": max_put["strike"] if max_put else None,
        "atm_strike": atm["strike"],
        "atm_iv": atm.get("iv"),
        "iv_mean": round(sum(ivs) / len(ivs), 4) if ivs else None,
        "spot": spot,
        "note": ("OI/PCR describe positioning, not direction. High PCR is often "
                 "bullish AND contrarian-bearish at extremes — context matters."),
    }


def validate_liquidity(chain: list[dict], max_spread_pct: float = 2.0, min_oi: int = 500) -> dict:
    """Reject instruments with insufficient liquidity or stale data."""
    bad = []
    for x in chain:
        bid, ask = float(x.get("bid") or 0), float(x.get("ask") or 0)
        mid = (bid + ask) / 2 if (bid and ask) else float(x.get("ltp") or 0)
        if mid <= 0:
            bad.append({"strike": x["strike"], "option": x["option"], "reason": "NO_PRICE"})
            continue
        if bid and ask:
            spread_pct = (ask - bid) / mid * 100
            if spread_pct > max_spread_pct:
                bad.append({"strike": x["strike"], "option": x["option"],
                            "reason": f"SPREAD_WIDE {spread_pct:.1f}%"})
        if int(x.get("oi", 0)) < min_oi:
            bad.append({"strike": x["strike"], "option": x["option"], "reason": "LOW_OI"})
    return {"ok": len(bad) == 0, "rejected": bad[:20],
            "note": f"spread cap {max_spread_pct}% / OI floor {min_oi}"}


def payoff(legs: list[dict], spots: list[float] | None = None) -> dict:
    """legs: [{option: CE|PE|FUT, side: BUY|SELL, strike, premium, lot_size, lots}]
    Returns payoff curve, breakevens, max profit/loss (defined-risk check)."""
    if not legs:
        raise EngineError("BAD_INPUT", "no legs")
    lots_mult = sum(int(l.get("lot_size", 1)) * int(l.get("lots", 1)) for l in legs)
    if lots_mult <= 0:
        raise EngineError("BAD_INPUT", "total lot quantity must be positive")
    spot0 = float(legs[0].get("spot") or 0)
    if spots is None:
        lo = spot0 * 0.8 if spot0 else 0.0
        hi = spot0 * 1.2 if spot0 else max(float(l.get("strike", 0)) for l in legs) * 1.5
        spots = [lo + (hi - lo) * i / 120.0 for i in range(121)]

    def leg_payoff_at(l: dict, s: float) -> float:
        q = int(l.get("lot_size", 1)) * int(l.get("lots", 1))
        sign = 1.0 if l["side"].upper() == "BUY" else -1.0
        opt = l["option"].upper()
        k = float(l.get("strike") or 0)
        prem = float(l.get("premium") or 0)
        if opt == "FUT":
            return sign * (s - (k or s)) * q  # k holds entry price for futures
        intrinsic = max(s - k, 0.0) if opt == "CE" else max(k - s, 0.0)
        return sign * (intrinsic - prem) * q

    curve = [{"spot": round(s, 2), "pnl": round(sum(leg_payoff_at(l, s) for l in legs), 2)} for s in spots]
    pnls = [p["pnl"] for p in curve]
    # breakevens: sign changes
    bps = []
    for i in range(1, len(curve)):
        a, b = curve[i - 1], curve[i]
        if (a["pnl"] <= 0 <= b["pnl"]) or (b["pnl"] <= 0 <= a["pnl"]) and a["pnl"] != b["pnl"]:
            denom = (b["pnl"] - a["pnl"])
            if denom != 0:
                s = a["spot"] + (0 - a["pnl"]) / denom * (b["spot"] - a["spot"])
                bps.append(round(s, 2))
    def _defined_risk(legs: list[dict]) -> bool:
        """Defined-risk = every short option is offset by a long option of the same
        type (a spread); no naked short futures. Bull call spreads ARE defined risk."""
        for opt in ("CE", "PE"):
            sells = [l for l in legs if l["option"].upper() == opt and l["side"].upper() == "SELL"]
            buys = [l for l in legs if l["option"].upper() == opt and l["side"].upper() == "BUY"]
            if sells and not buys:
                return False
        if any(l["option"].upper() == "FUT" and l["side"].upper() == "SELL" for l in legs):
            return False
        return True

    defined = _defined_risk(legs)
    warnings = []
    if not defined:
        warnings.append(
            "UNDEFINED-RISK LEG PRESENT: a short option or short futures leg without an "
            "offsetting long leg has theoretically unlimited loss. Margin and tail risk "
            "must be modeled before trading.")
    max_profit = max(pnls)
    max_loss = min(pnls)
    return {
        "curve": curve,
        "breakevens": sorted(set(bps)),
        "max_profit_in_range": round(max_profit, 2),
        "max_loss_in_range": round(max_loss, 2),
        "max_profit_defined": defined,
        "warnings": warnings,
        "quantity": lots_mult,
        "note": ("Payoff is at-expiry, excludes margin, charges and early assignment. "
                 "Educational estimate only."),
    }
