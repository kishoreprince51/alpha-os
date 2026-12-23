"""Senior Trader orchestrator — the central decision flow. Every applicable
strategy and AI agent must route through here; it produces one structured
decision with complete evidence:

  MARKET ANALYSIS → SETUP DETECTION → TRADE PLAN → RISK CALCULATION →
  EXECUTION VALIDATION → (verdict) and for open positions:
  POSITION MANAGEMENT → EXIT → TRADE REVIEW

The orchestrator NEVER approves by itself: the verdict is TRADE_CANDIDATE —
final authorization happens at the deterministic risk gate (risk.evaluate)
plus the checklist. NO_TRADE is a first-class outcome with structured reasons.
"""
from __future__ import annotations

import math

from alpha import EngineError
from alpha.trade_decision.market_context import build_context
from alpha.trade_decision.market_regime import assess_regime
from alpha.trade_decision.setup_analyzer import analyze_setups
from alpha.trade_decision.entry_planner import plan_entry
from alpha.trade_decision.stop_loss_engine import (compute_initial_stop, stop_management_plan,
                                                   validate_stop)
from alpha.trade_decision.target_engine import compute_targets, plan_partials
from alpha.trade_decision.position_sizer import size_position
from alpha.trade_decision.rr_expectancy import trade_rr
from alpha.trade_decision.liquidity_analyzer import analyze_liquidity
from alpha.trade_decision.portfolio_exposure import exposure_report, check_new_trade
from alpha.trade_decision.execution_planner import build_execution_plan
from alpha.trade_decision.decision_validator import run_checklist
from alpha.trade_decision.trade_manager import next_management_action
from alpha.trade_decision.exit_engine import evaluate_exit
from alpha.trade_decision.trade_review import review_trade


def _no_trade(reason: str, detail: str, stages: dict) -> dict:
    return {"verdict": "NO_TRADE", "reason_code": reason, "reason": detail,
            "stages_completed": list(stages.keys()), "stages": stages,
            "rule": "a senior trader does not trade every opportunity; refusal is a documented decision"}


def evaluate_trade_request(payload: dict) -> dict:
    """Full decision for ONE candidate. payload:
      symbol, strategy, side/params, bars, index_bars?, breadth_rows?,
      intraday_bars?, vix?, tick_size?, lot_size?, freeze_qty?, equity,
      risk_fraction_pct?, policy {per-strategy overrides}, liquidity {...},
      exposure: {positions, config}, account: {cash, margin}, data: {fresh,
      authorized, purpose_labels}, event_hours?, now_iso? (unused in math)
    """
    stages: dict = {}
    symbol = str(payload.get("symbol") or "")
    policy = payload.get("policy") or {}
    bars = payload.get("bars") or []
    if not bars or len(bars) < 30:
        return _no_trade("DATA_MISSING", f"need >=30 closed bars, got {len(bars)}", stages)
    if not payload.get("data", {}).get("fresh", False):
        return _no_trade("DATA_STALE", "labeled market data is stale beyond policy — no new risk (fail-closed)", stages)
    if not payload.get("data", {}).get("authorized", False):
        return _no_trade("ENTITLEMENT_MISSING", "required data permissions are missing for this purpose (entitlement service verdict)", stages)

    # 1 MARKET ANALYSIS
    context = build_context(bars, payload.get("index_bars"), payload.get("breadth_rows"),
                            payload.get("intraday_bars"), payload.get("vix"))
    stages["market_analysis"] = {"context": context}
    regime = assess_regime(payload.get("index_bars"), context, payload.get("vix_bars"),
                           policy.get("regime_policy"))
    stages["regime"] = regime

    # 2 SETUP DETECTION
    setups = analyze_setups(context, regime, policy)
    stages["setup_detection"] = setups
    if not setups["top"]:
        return _no_trade("NO_VALID_SETUP", "no setup candidate met the evidence rules", stages)

    # 3 TRADE PLAN (entry + stop + targets)
    candidate = setups["top"]
    tick = float(payload.get("tick_size") or 0.05)
    ep = plan_entry(candidate, context, regime, policy, tick, str(payload.get("strategy") or candidate["method"]), bars=bars)
    stages["entry_plan"] = ep
    if ep["verdict"] == "NO_TRADE":
        return {"verdict": "NO_TRADE", "reason_code": ep.get("reason_code"),
                "reason": ep.get("reason"), "stages": stages, "stages_completed": list(stages.keys())}
    sp = ep["stop_plan"]
    tp = ep["target_plan"]

    # 4 RISK CALCULATION (sizing + R/R)
    equity = payload.get("equity")
    if equity is None or not math.isfinite(float(equity)) or float(equity) <= 0:
        return _no_trade("INVALID_QTY_OR_MARGIN", "account equity missing/invalid — sizing impossible", stages)
    side = ep["side"]
    preferred = ep["preferred_entry"]
    stop_price = sp["stop_price"]
    sz = size_position(
        float(equity), float(payload.get("risk_fraction_pct") or policy.get("risk_fraction_pct", 0.5)),
        preferred, stop_price, side,
        lot_size=int(payload.get("lot_size") or 1), product=payload.get("product", "EQ"),
        tick_size=tick, freeze_qty=payload.get("freeze_qty"),
        spread_bps=float(policy.get("spread_bps", 6.0)),
        slippage_bps=float(policy.get("slippage_bps", 5.0)),
        available_cash=payload.get("account", {}).get("cash"),
        available_margin=payload.get("account", {}).get("margin"),
        margin_requirement_per_unit=payload.get("margin_requirement_per_unit"),
        adv_value=payload.get("liquidity", {}).get("adv_value"),
        max_participation_pct=float(policy.get("max_participation_pct", 1.0)),
        max_single_stock_pct=float(policy.get("max_single_stock_pct", 10.0)),
        existing_symbol_exposure_value=float(payload.get("existing_symbol_exposure_value", 0.0)),
        portfolio_gross_exposure_value=float(payload.get("portfolio_gross_exposure_value", 0.0)),
        mode=policy.get("sizing_mode", "FIXED_FRACTIONAL"),
        strategy_policy=policy,
    )
    stages["sizing"] = sz
    if sz["qty"] <= 0:
        return {"verdict": "NO_TRADE", "reason_code": sz.get("reason") or "INVALID_QTY_OR_MARGIN",
                "reason": sz.get("detail") or "sizing produced zero quantity", "stages": stages,
                "stages_completed": list(stages.keys())}
    targets_list = [t["price"] for t in tp["targets"]]
    rr = trade_rr(preferred, stop_price, targets_list, sz["qty"],
                  fee_buffer_per_unit=float(policy.get("fee_buffer_per_unit", 0.0)))
    stages["risk_reward"] = rr

    # 5 EXECUTION VALIDATION (liquidity + portfolio exposure + execution plan)
    liq_in = payload.get("liquidity") or {}
    liq = analyze_liquidity(symbol=symbol, price=preferred, qty_planned=sz["qty"],
                            freeze_qty=payload.get("freeze_qty"), planned_side=side,
                            max_spread_pct=float(policy.get("max_spread_pct", 1.0)),
                            max_participation_pct=float(policy.get("max_participation_pct", 1.0)),
                            min_adv_value=float(policy.get("min_adv_value", 1_00_00_000.0)),
                            max_freshness_minutes=float(policy.get("max_freshness_minutes", 15.0)),
                            **{k: liq_in[k] for k in ("bid", "ask", "bid_qty", "ask_qty", "depth_levels",
                                                      "adv_value", "adv_volume", "adv_stale", "volume_today",
                                                      "recent_volume", "trading_status", "price_band_low",
                                                      "price_band_high", "freshness_minutes") if k in liq_in})
    stages["liquidity"] = liq
    if not liq["ok"]:
        return {"verdict": "NO_TRADE", "reason_code": ("SPREAD_EXCEEDS_LIMIT" if "SPREAD" in liq["rejections"]
                                                       else "LIQUIDITY_INSUFFICIENT"),
                "reason": f"liquidity validation failed: {', '.join(liq['rejections'])}",
                "stages": stages, "stages_completed": list(stages.keys())}
    expo_in = payload.get("exposure") or {}
    if expo_in.get("positions") is not None:
        report = exposure_report(expo_in["positions"], equity, expo_in.get("config"))
        ok_new = check_new_trade(report, {"symbol": symbol, "sector": payload.get("sector"),
                                          "correlation_group": payload.get("correlation_group"),
                                          "strategy": payload.get("strategy"),
                                          "notional": sz["notional"], "risk_amount": sz["risk_amount"]})
        stages["portfolio_exposure"] = {"report": report, "check": ok_new}
        if not ok_new["allowed"]:
            return {"verdict": "NO_TRADE", "reason_code": "PORTFOLIO_EXPOSURE",
                    "reason": "; ".join(b["detail"] for b in ok_new["blocks"]),
                    "stages": stages, "stages_completed": list(stages.keys())}
    exec_plan = build_execution_plan(symbol, side, sz["qty"], ep["planned_order_type"],
                                     limit_price=preferred if ep["planned_order_type"] == "LIMIT" else None,
                                     stop_price=stop_price, target_price=targets_list[0],
                                     broker=str(payload.get("broker") or "NSE_PAPER"),
                                     expected_slippage_bps=(liq.get("caps") or {}).get("expected_slippage_bps"),
                                     estimated_costs=rr.get("round_trip_cost_estimate"),
                                     entry_deviation_ref=payload.get("liquidity", {}).get("last_price"))
    stages["execution_plan"] = exec_plan
    if not exec_plan.get("ok"):
        return {"verdict": "NO_TRADE", "reason_code": "EXECUTION_DISCONNECTED",
                "reason": f"broker profile cannot honor the plan: {exec_plan.get('unsupported')}",
                "stages": stages, "stages_completed": list(stages.keys())}

    # 6 CHECKLIST + management policy
    checklist = run_checklist({
        "context": context, "regime": regime, "entry_plan": ep, "stop_plan": sp,
        "target_plan": tp, "sizing": sz, "rr": rr, "liquidity": liq,
        "exposure_check": stages.get("portfolio_exposure", {}).get("check", {"allowed": True}),
        "data": payload.get("data"),
        "margin": {"available": payload.get("account", {}).get("margin",
                                                                   payload.get("account", {}).get("cash")),
                   "required": sz["notional"]},
        "execution_plan": exec_plan, "event_hours": payload.get("event_hours"),
    }, policy)
    stages["checklist"] = checklist
    mgmt = stop_management_plan("LONG" if side == "BUY" else "SHORT", preferred, stop_price,
                                context.get("volatility", {}).get("atr14"), policy)
    partials = plan_partials(sz["qty"], {"partial_plan": policy.get("partial_plan"),
                                         "lot_size": int(payload.get("lot_size") or 1)})

    verdict = "TRADE_CANDIDATE" if checklist["authorized"] else "NO_TRADE"
    out = {
        "verdict": verdict,
        "reason_code": None if checklist["authorized"] else "CHECKLIST_CRITICAL_FAIL",
        "reason": None if checklist["authorized"] else f"critical checklist failures: {checklist['critical_failures']}",
        "symbol": symbol,
        "strategy": ep.get("strategy"),
        "direction": ep["direction"], "side": side,
        "trade_plan": {
            "method": ep["method"], "entry_zone": ep["entry_zone"],
            "preferred_entry": preferred, "entry_trigger": ep["entry_trigger"],
            "confirmations": ep["confirmation_conditions"],
            "invalidations": ep["invalidation_conditions"],
            "max_entry_deviation_pct": ep["max_entry_deviation_pct"],
            "order_type": ep["planned_order_type"],
            "holding_period": ep["expected_holding_period"],
            "regime_compatible": ep["regime_compatible"],
            "setup_confidence": ep["setup_confidence"],
            "evidence": ep["evidence"],
        },
        "stop_plan": sp, "target_plan": tp,
        "sizing": sz, "risk_reward": rr,
        "liquidity": {"ok": liq["ok"], "rejections": liq["rejections"], "caps": liq["caps"]},
        "portfolio_exposure": stages.get("portfolio_exposure", {}).get("check"),
        "execution_plan": exec_plan,
        # real margin figures echoed so downstream checklist re-runs (API route)
        # never substitute booleans for amounts
        "margin": {"available": payload.get("account", {}).get("margin",
                                                            payload.get("account", {}).get("cash")),
                   "required": sz["notional"]},
        "management_policy": {"stop_management": mgmt, "partial_plan": partials.get("partials")},
        "checklist": checklist,
        "stages": stages,
        "final_gates": ["risk.evaluate (deterministic risk engine)", "owner budget gate", "entitlement service"],
        "rule": ("a candidate — final authorization at the deterministic risk gate; "
                 "an AI agent may never bypass it"),
    }
    return out


def manage_position_request(payload: dict) -> dict:
    """Management step for an OPEN position: trade-manager action + exit check.
    payload: {position, market, plan, risk_state?, actor?}
    """
    pos = payload.get("position") or {}
    mkt = payload.get("market") or {}
    plan = payload.get("plan") or {}
    action = next_management_action(pos, mkt, plan, payload.get("config") or {},
                                    str(payload.get("actor") or "SYSTEM"))
    exit_dec = evaluate_exit(pos, mkt, plan, payload.get("risk_state") or {})
    # the exit engine's mandatory verdict always outranks the manager's advisory action
    if exit_dec["exit"] and exit_dec["mandatory"]:
        final = {"action": "EXIT_FULL", "exit_signal": exit_dec["exit"], "mandatory": True,
                 "reason": exit_dec["signals"][0]["detail"] if exit_dec["signals"] else exit_dec["exit"],
                 "overridable": False}
    elif action.get("action") not in ("NONE", None):
        final = {"action": action["action"], "mandatory": bool(action.get("mandatory")),
                 "overridable": not action.get("mandatory", False),
                 "detail": action.get("reason") or action.get("detail"), "new_stop": action.get("new_stop"),
                 "timeline": action.get("timeline")}
    else:
        final = {"action": "MONITOR", "detail": exit_dec["rule"]}
    return {"management_action": action, "exit_check": exit_dec, "final": final,
            "rule": "deterministic exits outrank any agent/LLM suggestion (master prompt §17)"}


def post_trade_review_request(payload: dict) -> dict:
    """payload: {trade, plan?, bars?, fills?, strategy_policy?}"""
    return review_trade(payload.get("trade") or {}, payload.get("plan"),
                        payload.get("bars"), payload.get("fills"),
                        payload.get("strategy_policy"))
