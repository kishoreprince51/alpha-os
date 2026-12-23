"""Deterministic position sizing engine.

Core identity (never violated):
    RiskAmount   = AccountEquity × ConfiguredRiskFraction     (fraction from policy)
    RawQuantity  = RiskAmount / (StopDistance × PointValue)
then ADJUSTED DOWN ONLY by: fees+spread+slippage buffer, lot size, quantity
freeze, margin availability, liquidity participation cap, existing exposure,
max single-stock and portfolio caps. The final quantity is rounded DOWN to the
valid permitted unit and may be zero — never negative, never increased because
capital is unused. No martingale, no averaging down.
"""
from __future__ import annotations

import math

from alpha import EngineError

SIZING_MODES = ["FIXED_FRACTIONAL", "VOLATILITY", "RISK_BASED", "PORTFOLIO_CONSTRAINED", "STRATEGY_SPECIFIC"]


def _finite(v) -> bool:
    return v is not None and isinstance(v, (int, float)) and math.isfinite(float(v)) and float(v) > 0


def size_position(equity: float, risk_fraction_pct: float, entry: float, stop: float,
                  side: str = "BUY", *, lot_size: int = 1, point_value: float = 1.0,
                  contract_multiplier: float | None = None, product: str = "EQ",
                  tick_size: float = 0.05, freeze_qty: int | None = None,
                  fee_buffer_pct: float = 0.25, spread_bps: float = 6.0,
                  slippage_bps: float = 5.0, margin_requirement_per_unit: float | None = None,
                  available_cash: float | None = None, available_margin: float | None = None,
                  adv_value: float | None = None, max_participation_pct: float = 1.0,
                  existing_symbol_exposure_value: float = 0.0,
                  max_single_stock_pct: float = 10.0,
                  portfolio_gross_exposure_value: float = 0.0,
                  max_gross_exposure_pct: float = 300.0,
                  volatility_adjust: bool = False, atr_pct: float | None = None,
                  mode: str = "FIXED_FRACTIONAL", strategy_policy: dict | None = None) -> dict:
    """Compute the tradable quantity. Raises NUMERIC_INVALID on non-finite
    inputs (fail-closed); returns qty=0 with a reason when policy blocks."""
    equity = float(equity)
    entry, stop = float(entry), float(stop)
    if not (_finite(equity) and _finite(entry) and _finite(stop)):
        raise EngineError("NUMERIC_INVALID", "equity/entry/stop must be finite positive numbers")
    if not (_finite(risk_fraction_pct) and 0 < float(risk_fraction_pct) <= 5):
        raise EngineError("BAD_INPUT", "risk_fraction_pct must be in (0, 5]")
    long = side in ("BUY", "LONG")
    stop_dist = abs(entry - stop)
    if stop_dist <= 0:
        return {"qty": 0, "status": "BLOCKED", "reason": "INVALID_GEOMETRY",
                "detail": "entry == stop: no risk distance, sizing impossible"}
    pv = float(point_value) * (float(contract_multiplier) if contract_multiplier else 1.0)
    if pv <= 0:
        raise EngineError("BAD_INPUT", "point_value/contract_multiplier must be positive")
    lot = int(lot_size) if lot_size and lot_size >= 1 else 1
    mode = (mode or "FIXED_FRACTIONAL").upper()
    if mode not in SIZING_MODES:
        raise EngineError("BAD_INPUT", f"unknown sizing mode {mode}")
    policy = strategy_policy or {}
    adjustments: list[dict] = []

    # 1. risk budget
    risk_amount = equity * float(risk_fraction_pct) / 100.0
    if mode == "VOLATILITY" and _finite(atr_pct) and float(atr_pct) > 0:
        # volatility targeting: scale risk budget inversely with current vol vs policy baseline
        baseline = float(policy.get("baseline_atr_pct", 2.0))
        cap = float(policy.get("vol_scale_max", 1.5))
        scale = min(cap, max(0.25, baseline / float(atr_pct)))
        risk_amount *= scale
        adjustments.append({"step": "VOLATILITY_SCALE", "atr_pct": float(atr_pct),
                            "baseline": baseline, "scale": round(scale, 3)})
    elif mode == "STRATEGY_SPECIFIC":
        sf = float(policy.get("risk_fraction_pct", risk_fraction_pct))
        risk_amount = equity * sf / 100.0
        adjustments.append({"step": "STRATEGY_RISK_FRACTION", "applied_pct": sf})

    raw_qty = risk_amount / (stop_dist * pv)
    adjustments.append({"step": "RAW_QUANTITY", "risk_amount": round(risk_amount, 2),
                        "stop_distance": round(stop_dist, 4), "point_value": round(pv, 4),
                        "raw_qty": round(raw_qty, 2)})

    # 2. transaction-cost buffer: fees + half-spread + slippage reduce the
    #    effective risk budget (notional can still be smaller, never larger)
    cost_buffer = float(fee_buffer_pct) + (float(spread_bps) + float(slippage_bps)) / 100.0  # bps→% of notional
    if cost_buffer > 0:
        cost_adj_qty = raw_qty / (1 + cost_buffer / 100.0)
        if cost_adj_qty < raw_qty:
            adjustments.append({"step": "COST_BUFFER", "buffer_pct": round(cost_buffer, 4),
                                "qty": round(cost_adj_qty, 2)})
            raw_qty = cost_adj_qty

    # 3. margin / cash availability
    notional_unit = entry * pv
    if margin_requirement_per_unit is not None and _finite(margin_requirement_per_unit):
        budget = float(available_margin) if _finite(available_margin) else equity
        cap_qty = budget / float(margin_requirement_per_unit)
        if cap_qty < raw_qty:
            adjustments.append({"step": "MARGIN_CAP", "available": round(budget, 2),
                                "margin_per_unit": float(margin_requirement_per_unit),
                                "qty": round(cap_qty, 2)})
            raw_qty = cap_qty
    elif product in ("EQ",) and (available_cash is not None):
        budget = float(available_cash)
        cap_qty = budget / notional_unit if notional_unit > 0 else 0
        if cap_qty < raw_qty:
            adjustments.append({"step": "CASH_CAP", "available_cash": round(budget, 2),
                                "qty": round(cap_qty, 2)})
            raw_qty = cap_qty

    # 4. liquidity participation cap (ADV value based)
    if _finite(adv_value) and float(max_participation_pct) > 0:
        cap_qty = float(adv_value) * float(max_participation_pct) / 100.0 / notional_unit
        if cap_qty < raw_qty:
            adjustments.append({"step": "LIQUIDITY_CAP", "adv_value": float(adv_value),
                                "max_participation_pct": float(max_participation_pct),
                                "qty": round(cap_qty, 2)})
            raw_qty = cap_qty

    # 5. concentration caps
    if _finite(max_single_stock_pct) and max_single_stock_pct > 0:
        cap_value = equity * float(max_single_stock_pct) / 100.0
        cap_qty = max(0.0, (cap_value - float(existing_symbol_exposure_value)) / notional_unit)
        if cap_qty < raw_qty:
            adjustments.append({"step": "SINGLE_STOCK_CAP", "cap_value": round(cap_value, 2),
                                "existing_exposure": float(existing_symbol_exposure_value),
                                "qty": round(cap_qty, 2)})
            raw_qty = cap_qty
    if _finite(max_gross_exposure_pct) and max_gross_exposure_pct > 0:
        cap_value = equity * float(max_gross_exposure_pct) / 100.0
        headroom = max(0.0, cap_value - float(portfolio_gross_exposure_value))
        cap_qty = headroom / notional_unit
        if cap_qty < raw_qty:
            adjustments.append({"step": "GROSS_EXPOSURE_CAP", "headroom_value": round(headroom, 2),
                                "qty": round(cap_qty, 2)})
            raw_qty = cap_qty

    # 6. quantity freeze (exchange-level max order size)
    if freeze_qty is not None and int(freeze_qty) > 0:
        if raw_qty > int(freeze_qty):
            adjustments.append({"step": "FREEZE_QTY_CAP", "freeze_qty": int(freeze_qty)})
            raw_qty = int(freeze_qty)

    # 7. round DOWN to lot (never up)
    qty = int(raw_qty // lot) * lot
    status = "OK"
    reason = None
    if qty <= 0:
        status, reason = "BLOCKED", "SIZED_TO_ZERO"
        detail = ("risk budget or caps leave no tradable quantity at this stop distance — "
                  "no trade, never a larger position than the risk authorization")
        return {"qty": 0, "status": status, "reason": reason, "detail": detail,
                "risk_amount_budget": round(risk_amount, 2), "adjustments": adjustments,
                "lot_size": lot, "mode": mode}

    per_unit_risk = stop_dist * pv
    est_entry_fees_pct = float(fee_buffer_pct)
    return {
        "qty": qty, "status": status, "mode": mode, "lot_size": lot,
        "risk_amount": round(per_unit_risk * qty, 2),
        "risk_amount_budget": round(risk_amount, 2),
        "notional": round(qty * notional_unit, 2),
        "per_unit_risk": round(per_unit_risk, 4),
        "estimated_fee_buffer_pct": est_entry_fees_pct,
        "spread_bps": float(spread_bps), "slippage_bps": float(slippage_bps),
        "adjustments": adjustments,
        "rules": ["rounded DOWN to lot", "adjusted down only", "no martingale / averaging down",
                  "unused capital never increases size"],
    }
