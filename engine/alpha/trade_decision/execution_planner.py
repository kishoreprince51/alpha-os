"""Execution planner — converts an authorized trade plan into a broker-safe
execution plan. Broker profiles declare which order types and TIF values they
ACTUALLY support; the planner refuses orders the broker cannot honor rather
than pretending every broker implements everything (NSE paper profile ships
with the engine).
"""
from __future__ import annotations

from alpha import EngineError

BROKER_PROFILES = {
    # SIMULATED NSE retail profile (paper execution path)
    "NSE_PAPER": {
        "order_types": ["MARKET", "LIMIT", "SL", "SL_M"],
        "tif": ["DAY", "GTC"],
        "products": ["INTRADAY", "DELIVERY"],
        "note": "simulated profile mirroring NSE retail order types",
    },
    "GENERIC": {
        "order_types": ["MARKET", "LIMIT"],
        "tif": ["DAY"],
        "products": ["INTRADAY"],
        "note": "least-common-denominator profile",
    },
}


def build_execution_plan(symbol: str, side: str, qty: int, order_type: str,
                         *, limit_price=None, trigger_price=None, stop_price=None,
                         target_price=None, product: str = "INTRADAY", tif: str = "DAY",
                         broker: str = "NSE_PAPER", expected_slippage_bps: float | None = None,
                         max_spread_pct: float | None = None, estimated_costs: float | None = None,
                         partial_fill_policy: str = "ACCEPT_PARTIALS",
                         max_order_deviation_pct: float = 0.5,
                         cancel_replace_policy: str = "CANCEL_AFTER_TTL",
                         entry_deviation_ref: float | None = None) -> dict:
    broker_p = BROKER_PROFILES.get((broker or "").upper())
    if not broker_p:
        raise EngineError("BAD_INPUT", f"unknown broker profile {broker!r} — declare supported order types first")
    side = (side or "").upper()
    order_type = (order_type or "").upper()
    tif = (tif or "DAY").upper()
    product = (product or "INTRADAY").upper()
    if side not in ("BUY", "SELL"):
        raise EngineError("BAD_INPUT", f"side must be BUY|SELL, got {side!r}")
    if int(qty) <= 0:
        raise EngineError("BAD_INPUT", "qty must be positive")
    plan: dict = {
        "symbol": symbol, "side": side, "qty": int(qty),
        "order_type": order_type, "product": product, "time_in_force": tif,
        "broker_profile": broker, "broker_note": broker_p["note"],
        "partial_fill_policy": partial_fill_policy,
        "cancel_replace_policy": cancel_replace_policy,
        "max_order_deviation_pct": max_order_deviation_pct,
        "expected_slippage_bps": expected_slippage_bps,
        "max_acceptable_spread_pct": max_spread_pct,
        "estimated_costs": estimated_costs,
        "protections": {},
        "unsupported": [],
        "ok": True,
    }
    if order_type not in broker_p["order_types"]:
        plan["ok"] = False
        plan["unsupported"].append({"field": "order_type", "value": order_type,
                                    "supported": broker_p["order_types"],
                                    "detail": f"broker {broker} does not implement {order_type} — choose a supported type, never assume"})
    if tif not in broker_p["tif"]:
        plan["ok"] = False
        plan["unsupported"].append({"field": "time_in_force", "value": tif, "supported": broker_p["tif"]})
    if product not in broker_p["products"]:
        plan["ok"] = False
        plan["unsupported"].append({"field": "product", "value": product, "supported": broker_p["products"]})
    # stop-loss protection: SL/SL_M carry their own trigger; other types get a
    # separate protective instruction the lifecycle engine must place
    if order_type in ("SL", "SL_M"):
        if trigger_price is None:
            raise EngineError("BAD_INPUT", "SL/SL_M require trigger_price")
        plan["protections"]["stop"] = {"kind": "INLINE", "trigger": trigger_price,
                                       "limit": limit_price if order_type == "SL" else None}
    else:
        if stop_price is not None:
            plan["protections"]["stop"] = {"kind": "SEPARATE_ORDER", "trigger": stop_price,
                                           "note": "protective stop placed immediately after entry fills"}
    if target_price is not None:
        plan["protections"]["target"] = {"kind": "SEPARATE_ORDER", "trigger": target_price}
    if limit_price is not None and order_type == "LIMIT":
        plan["limit_price"] = limit_price
    if entry_deviation_ref is not None:
        plan["entry_deviation_ref"] = entry_deviation_ref
        plan["deviation_guard"] = (f"reject fills worse than {entry_deviation_ref * (1 + max_order_deviation_pct / 100):.2f}"
                                   if side == "BUY" else
                                   f"reject fills worse than {entry_deviation_ref * (1 - max_order_deviation_pct / 100):.2f}")
    plan["monitoring"] = ["PENDING", "ACCEPTED", "REJECTED", "PARTIAL", "FILLED",
                          "CANCELLED", "UNKNOWN_ACK", "DUPLICATE_EVENT"]
    plan["note"] = ("every order still passes the independent risk gateway at submit time; "
                    "this plan only pre-declares execution intent")
    return plan
