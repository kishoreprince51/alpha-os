"""Senior-trader pre-trade checklist — 20 questions, each answered PASS /
FAIL / WARNING / NOT_APPLICABLE with evidence. Critical failures block trade
authorization; warnings are recorded and evaluated against strategy policy.
This is the machine-checkable form of the human checklist (master prompt §14).
"""
from __future__ import annotations

STATES = ("PASS", "FAIL", "WARNING", "NOT_APPLICABLE")
# questions that FAIL = trade cannot be authorized (safety-critical)
CRITICAL = {
    12,  # stop-loss defined
    13,  # maximum loss quantified
    14,  # position size calculated
    17,  # margin available
    19,  # data fresh and authorized
}


def _item(no: int, question: str, state: str, evidence: dict | None = None,
         detail: str = "") -> dict:
    if state not in STATES:
        raise ValueError(f"bad checklist state {state}")
    return {"no": no, "question": question, "state": state,
            "critical": no in CRITICAL, "evidence": evidence or {}, "detail": detail}


def run_checklist(inputs: dict, policy: dict | None = None) -> dict:
    """inputs: {context, regime, entry_plan, stop_plan, target_plan, sizing,
    rr, liquidity, exposure_check, data:{fresh, authorized, purpose_labels},
    margin:{available, required}, execution_plan?, event_hours?, setup}"""
    p = policy or {}
    items: list[dict] = []
    ctx = inputs.get("context") or {}
    regime = inputs.get("regime") or {}
    ep = inputs.get("entry_plan") or {}
    sp = inputs.get("stop_plan") or {}
    tp = inputs.get("target_plan") or {}
    sz = inputs.get("sizing") or {}
    rr = inputs.get("rr") or {}
    liq = inputs.get("liquidity") or {}
    exp = inputs.get("exposure_check") or {}
    data = inputs.get("data") or {}
    margin = inputs.get("margin") or {}
    ex = inputs.get("execution_plan") or {}

    # 1 regime understood
    understood = regime.get("regime_state") not in (None, "UNKNOWN")
    items.append(_item(1, "Is the current market regime understood?",
                       "PASS" if understood else "WARNING",
                       {"regime": regime.get("regime_state"), "degraded": regime.get("degraded")},
                       "" if understood else "regime UNKNOWN (insufficient index history) — warning recorded"))
    # 2 underlying trend clear
    strength = (ctx.get("trend_strength") or {}).get("strength")
    items.append(_item(2, "Is the underlying trend clear?",
                       "PASS" if strength in ("STRONG", "MODERATE") else "WARNING" if strength else "FAIL",
                       {"strength": strength, "disagreements": (ctx.get("trend_strength") or {}).get("disagreements")}))
    # 3 setup defined
    items.append(_item(3, "Is the setup defined?", "PASS" if ep.get("method") else "FAIL",
                       {"method": ep.get("method"), "confidence": ep.get("setup_confidence")}))
    # 4 entry confirmation
    conf = ep.get("confirmation_conditions") or []
    items.append(_item(4, "Is there an entry confirmation?", "PASS" if conf else "WARNING",
                       {"confirmations": conf}, "" if conf else "no explicit confirmation conditions set"))
    # 5 support/resistance considered
    struct = ctx.get("structure") or {}
    items.append(_item(5, "Is support/resistance considered?",
                       "PASS" if (struct.get("support") or struct.get("resistance")) else "WARNING",
                       {"support": struct.get("support"), "resistance": struct.get("resistance")}))
    # 6 volatility acceptable
    vol = ctx.get("volatility") or {}
    vol_state = vol.get("state")
    items.append(_item(6, "Is volatility acceptable?",
                       "FAIL" if vol_state in (None,) else "PASS" if vol_state in ("NORMAL", "EXPANSION") else "WARNING",
                       {"state": vol_state, "atr_pct": vol.get("atr_pct")}))
    # 7 volume confirmation
    items.append(_item(7, "Is volume confirmation available?", "WARNING",
                       {"note": "volume confirmation is evaluated by the setup evidence; standalone verdict = WARNING unless setup includes it"}))
    # 8 liquidity sufficient
    liq_ok = liq.get("ok") is True
    items.append(_item(8, "Is liquidity sufficient?",
                       "PASS" if liq_ok else "FAIL" if liq else "NOT_APPLICABLE",
                       {"rejections": liq.get("rejections"), "ok": liq_ok}))
    # 9 spread acceptable
    spread = (liq.get("metrics") or {}).get("spread_pct")
    spread_ok = not any(r == "SPREAD" for r in liq.get("rejections", [])) and liq
    items.append(_item(9, "Is the bid/ask spread acceptable?",
                       "PASS" if (spread_ok and liq) else "FAIL" if liq else "NOT_APPLICABLE",
                       {"spread_pct": spread}))
    # 10 news/event risk
    ev_h = inputs.get("event_hours")
    ev_state = "NOT_APPLICABLE" if ev_h is None else ("PASS" if ev_h > float(p.get("event_block_hours", 4)) else "FAIL")
    items.append(_item(10, "Is news/event risk checked?", ev_state,
                       {"nearest_event_hours": ev_h, "policy_block_hours": p.get("event_block_hours", 4)}))
    # 11 entry price valid
    items.append(_item(11, "Is the entry price valid?",
                       "PASS" if ep.get("preferred_entry") else "FAIL",
                       {"preferred_entry": ep.get("preferred_entry"), "zone": ep.get("entry_zone")}))
    # 12 stop-loss defined (CRITICAL)
    stop_ok = sp.get("status") == "OK" and sp.get("stop_price")
    items.append(_item(12, "Is the stop-loss defined?", "PASS" if stop_ok else "FAIL",
                       {"stop": sp.get("stop_price"), "method": sp.get("method"), "side": sp.get("side")}))
    # 13 maximum loss quantified (CRITICAL)
    max_loss = (sz.get("risk_amount") if sz.get("risk_amount") is not None
                else rr.get("initial_risk"))
    items.append(_item(13, "Is the maximum loss quantified?", "PASS" if max_loss else "FAIL",
                       {"max_loss": max_loss}))
    # 14 position size calculated (CRITICAL)
    sized = sz.get("qty") is not None
    items.append(_item(14, "Is position size calculated?",
                       "PASS" if (sized and (sz.get("qty") or 0) > 0) else "FAIL",
                       {"qty": sz.get("qty"), "status": sz.get("status"), "reason": sz.get("reason")}))
    # 15 risk/reward acceptable
    rr_val = rr.get("reward_risk_ratios", [None])
    min_rr = float(p.get("min_risk_reward", 1.2))
    rr_ok = bool(rr_val and rr_val[0] and rr_val[0] >= min_rr)
    items.append(_item(15, "Is risk/reward acceptable?",
                       "PASS" if rr_ok else "FAIL",
                       {"rr": rr_val, "policy_min": min_rr}))
    # 16 portfolio exposure acceptable
    items.append(_item(16, "Is portfolio exposure acceptable?",
                       "PASS" if exp.get("allowed") else "FAIL",
                       {"blocks": exp.get("blocks")}))
    # 17 margin available (CRITICAL)
    marg_ok = margin.get("available") is not None and (
        margin.get("required") is None or float(margin.get("available")) >= float(margin.get("required")))
    items.append(_item(17, "Is margin available?", "PASS" if marg_ok else "FAIL",
                       {"available": margin.get("available"), "required": margin.get("required")}))
    # 18 execution method appropriate
    items.append(_item(18, "Is the execution method appropriate?",
                       "PASS" if ex.get("ok") else "WARNING" if ex else "NOT_APPLICABLE",
                       {"broker": ex.get("broker_profile"), "order_type": ex.get("order_type"),
                        "unsupported": ex.get("unsupported")}))
    # 19 data fresh and authorized (CRITICAL)
    fresh = data.get("fresh") is True
    authorized = data.get("authorized") is True
    items.append(_item(19, "Is the data fresh and authorized?",
                       "PASS" if (fresh and authorized) else "FAIL",
                       {"fresh": fresh, "authorized": authorized,
                        "labels": data.get("purpose_labels"),
                        "note": "entitlement service enforces authorization centrally (fail-closed)"}))
    # 20 exit plan defined
    exit_ok = bool(tp.get("targets")) and bool(sp.get("stop_price"))
    items.append(_item(20, "Is the exit plan defined?", "PASS" if exit_ok else "FAIL",
                       {"targets": [t.get("price") for t in (tp.get("targets") or [])],
                        "stop": sp.get("stop_price")}))

    fails = [i for i in items if i["state"] == "FAIL"]
    critical_fails = [i for i in fails if i["critical"]]
    warnings = [i for i in items if i["state"] == "WARNING"]
    authorized = len(critical_fails) == 0 and len(fails) <= int(p.get("max_non_critical_fails", 0))
    return {
        "authorized": authorized,
        "verdict": ("AUTHORIZED" if authorized else "BLOCKED"),
        "items": items,
        "summary": {"pass": sum(1 for i in items if i["state"] == "PASS"),
                    "fail": len(fails), "critical_fail": len(critical_fails),
                    "warning": len(warnings), "not_applicable": sum(1 for i in items if i["state"] == "NOT_APPLICABLE")},
        "critical_failures": [i["question"] for i in critical_fails],
        "warnings": [i["question"] for i in warnings],
        "policy": {"max_non_critical_fails": int(p.get("max_non_critical_fails", 0)),
                   "note": "warnings are recorded and evaluated under strategy policy; critical failures always block"},
    }
