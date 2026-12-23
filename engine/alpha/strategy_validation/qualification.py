"""Stages 12-13 and the final decision function of the Strategy Validation
Pipeline: paper-trading qualification and independent final review.

No function here can authorise live trading. The final decision is one of the
six Phase 3 enum values and always carries live_trading_authorized=False.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from .constants import (
    DECISIONS,
    DEFAULT_GATES,
    FLOORS,
    REQUIRED_REVIEW_ROLES,
    STAGES,
)
from .core import crit, stage_result, ts_num

REVIEW_DECISIONS = (
    "QUALIFIED_FOR_SEPARATE_OWNER_REVIEW",
    "REQUIRES_REMEDIATION",
    "INSUFFICIENT_EVIDENCE",
    "PAPER_TRADING_FAILED",
    "REJECTED",
)


def _prior(ctx: dict, stage_id: int) -> dict:
    return ((ctx.get("_stage_results") or {}).get(stage_id) or {})


def _all_prior_passed(ctx: dict, upto: int) -> tuple[bool, list[str]]:
    failed = []
    for i in range(1, upto + 1):
        r = _prior(ctx, i)
        if r.get("status") != "PASSED":
            failed.append(f"stage_{i}:{r.get('status')}")
    return (len(failed) == 0), failed


# ───────────────────────── Stage 12 ─────────────────────────
def stage_12_paper_qualification(ctx: dict) -> dict:
    s = ctx.get("strategy") or {}
    cfg = ctx.get("config") or {}
    paper = ctx.get("paper") or {}
    plan = paper.get("qualification_plan") or ctx.get("qualification_plan") or {}
    criteria, reasons, warnings = [], [], []
    all_ok, failed_prior = _all_prior_passed(ctx, 11)
    criteria.append(crit("all_preceding_mandatory_gates_passed", all_ok, "" if all_ok else ",".join(failed_prior)))
    if not all_ok:
        reasons.append("PREREQUISITE_STAGE_NOT_PASSED: " + ", ".join(failed_prior))
        return stage_result("BLOCKED", criteria, reasons, warnings, metrics={"paper_status": "BLOCKED"})

    # qualification plan must be pre-registered BEFORE paper testing begins
    def _num(v, default=None):
        try:
            return float(v)
        except (TypeError, ValueError):
            return default

    min_days = _num(plan.get("min_observation_days"), 0) or 0
    min_trades = _num(plan.get("min_trades"), 0) or 0
    declared_at = plan.get("declared_at")
    justification = str(plan.get("justification") or "").strip()
    pre_reg = plan.get("pre_registered") is True
    floor_days = max(int(cfg.get("paper_min_observation_days", DEFAULT_GATES["paper_min_observation_days"])), FLOORS["paper_min_observation_days"])
    floor_trades = max(int(cfg.get("paper_min_trades", DEFAULT_GATES["paper_min_trades"])), FLOORS["paper_min_trades"])
    plan_checks = [
        crit("paper_plan_pre_registered", pre_reg, f"pre_registered={pre_reg}"),
        crit("paper_plan_declared_at", bool(declared_at) and ts_num(declared_at) > 0, str(declared_at)),
        crit("paper_plan_min_observation_days", min_days >= floor_days, f"{min_days:.0f} >= {floor_days}"),
        crit("paper_plan_min_trades", min_trades >= floor_trades, f"{min_trades:.0f} >= {floor_trades}"),
        crit("paper_plan_justification", len(justification) >= 20, justification[:120]),
        crit("paper_plan_owner_capital_declared", (_num(plan.get("owner_assigned_virtual_capital"), 0) or 0) > 0,
             f"owner_assigned_virtual_capital={plan.get('owner_assigned_virtual_capital')}"),
    ]
    criteria.extend(plan_checks)
    if not all(c["passed"] for c in plan_checks):
        reasons.append("paper qualification plan is missing, not pre-registered, not justified, or below statistical floors")
        return stage_result("FAILED", criteria, reasons, warnings, metrics={"paper_status": "PLAN_INVALID", "admission_eligible": False})

    # verified data is mandatory for paper qualification (synthetic TEST_ONLY never qualifies)
    data_ok = bool(_prior(ctx, 2).get("metrics", {}).get("qualification_data_eligible"))
    criteria.append(crit("verified_data_for_paper", data_ok, str(_prior(ctx, 2).get("metrics", {}).get("classification"))))
    if not data_ok:
        reasons.append("INSUFFICIENT_VERIFIED_DATA_FOR_PAPER_QUALIFICATION: TEST_ONLY/MOCK data cannot qualify a strategy")
        warnings.append("Paper admission blocked: synthetic TEST_ONLY fixture cannot be used as qualification evidence")
        return stage_result("BLOCKED", criteria, reasons, warnings, metrics={
            "paper_status": "INSUFFICIENT_VERIFIED_DATA", "admission_eligible": False,
        })

    records = paper.get("records") or {}
    signals = records.get("signals") or []
    orders = records.get("orders") or []
    fills = records.get("fills") or []
    trades = records.get("trades") or []
    rejections = records.get("rejections") or []
    if not records or (not signals and not orders and not trades):
        reasons.append("PAPER_TRADING_NOT_STARTED: all gates 1-11 passed; qualification needs paper-trading evidence")
        return stage_result("REQUIRES_REVIEW", criteria, reasons, warnings, metrics={
            "paper_status": "NOT_STARTED",
            "admission_eligible": True,
            "plan": {"min_observation_days": min_days, "min_trades": min_trades, "justification": justification},
            "next_step": "start paper trading with the existing Alpha OS paper system; owner approval still required",
        })

    # paper records present: evaluate completeness, risk constraints, execution quality and performance
    start = records.get("start_date") or records.get("from")
    end = records.get("end_date") or records.get("to")
    start_ok = ts_num(start) > 0; end_ok = ts_num(end) > 0
    obs_days = ((ts_num(end) - ts_num(start)) / 86400.0) if (start_ok and end_ok) else 0.0
    criteria.append(crit("paper_observation_period", start_ok and end_ok and obs_days >= min_days,
                         f"observation_days={round(obs_days, 1)} >= {min_days:.0f}"))
    if not (start_ok and end_ok and obs_days >= min_days):
        reasons.append(f"paper observation period insufficient: {round(obs_days, 1)} days < {min_days:.0f}")
    # plan must have been declared before paper start
    before_start = start_ok and ts_num(declared_at) <= ts_num(start) + 86400
    criteria.append(crit("paper_plan_declared_before_start", before_start, f"declared={declared_at}, start={start}"))
    if not before_start:
        reasons.append("paper qualification minimums were not declared before paper trading started")
    n_closed = len(trades)
    criteria.append(crit("paper_trade_sample", n_closed >= min_trades, f"closed_trades={n_closed} >= {min_trades:.0f}"))
    if n_closed < min_trades:
        reasons.append(f"INSUFFICIENT_PAPER_TRADES: {n_closed} < {min_trades:.0f}")
    # every signal / order / rejection recorded with required audit fields
    def _sig_ok(x): return isinstance(x, dict) and x.get("id") and ts_num(x.get("ts")) > 0 and x.get("strategy_version") == s.get("version")
    def _order_ok(x):
        return isinstance(x, dict) and x.get("id") and x.get("status") and ts_num(x.get("ts")) > 0 \
            and isinstance(x.get("status_history"), list) and x.get("strategy_version") == s.get("version")
    complete = all(_sig_ok(x) for x in signals) and all(_order_ok(x) for x in orders) \
        and all(isinstance(x, dict) and x.get("reason") for x in rejections) \
        and all(isinstance(x, dict) and x.get("order_id") and x.get("expected_price") is not None and x.get("fill_price") is not None for x in fills)
    criteria.append(crit("paper_audit_records_complete", complete and len(signals) >= 1 and len(orders) >= 1,
                         f"signals={len(signals)}, orders={len(orders)}, fills={len(fills)}, rejections={len(rejections)}"))
    if not complete or not signals or not orders:
        reasons.append("paper records are incomplete: each signal and simulated order needs id, timestamp, strategy version, status history and rejection reasons")
    # no live broker permissions in paper phase
    live_perm = bool(records.get("broker_live_permissions") or paper.get("broker_live_permissions"))
    criteria.append(crit("no_broker_live_permissions", not live_perm, f"broker_live_permissions={live_perm}"))
    if live_perm:
        reasons.append("paper trading must never use broker live-order permissions")
    # central Risk Manager / capital enforcement evidence for every order
    owner_cap = float(plan.get("owner_assigned_virtual_capital") or 0.0)
    within_cap = all(isinstance(o, dict) and o.get("within_capital_limit") is True for o in orders)
    risk_approved = all(isinstance(o, dict) and o.get("risk_approved") is True for o in orders)
    peak_exposure = max([float(o.get("notional", 0) or 0) for o in orders] or [0.0])
    cap_ok = owner_cap > 0 and peak_exposure <= owner_cap + 1e-6
    criteria.append(crit("paper_risk_manager_approval", risk_approved and within_cap and cap_ok,
                         f"risk_approved={risk_approved}, within_cap={within_cap}, peak_order_notional={peak_exposure}, owner_cap={owner_cap}"))
    if not (risk_approved and within_cap and cap_ok):
        reasons.append("paper orders bypass the central Risk Manager or owner capital limit")
    # stale feed monitoring
    stale = records.get("stale_feed_events") or []
    unhandled = [e for e in stale if isinstance(e, dict) and e.get("handled") is not True]
    monitoring = records.get("stale_feed_monitoring") is True
    criteria.append(crit("stale_feed_monitoring", monitoring and len(unhandled) == 0,
                         f"monitoring={monitoring}, events={len(stale)}, unhandled={len(unhandled)}"))
    if not (monitoring and len(unhandled) == 0):
        reasons.append("stale-feed/missing-data monitoring missing or unhandled stale-feed events recorded")
    # expected vs simulated execution discrepancy
    slip_bps = []
    for f in fills:
        exp = f.get("expected_price"); got = f.get("fill_price")
        try:
            exp_f, got_f = float(exp), float(got)
            if exp_f > 0:
                slip_bps.append(abs(got_f - exp_f) / exp_f * 10000.0)
        except (TypeError, ValueError):
            pass
    mean_slip = sum(slip_bps) / len(slip_bps) if slip_bps else None
    max_slip = float(cfg.get("max_paper_slippage_bps", 50.0))
    exec_ok = mean_slip is not None and mean_slip <= max_slip
    criteria.append(crit("paper_execution_discrepancy", exec_ok,
                         f"mean_abs_slippage_bps={round(mean_slip, 2) if mean_slip is not None else None} <= {max_slip} over {len(slip_bps)} fills"))
    if not exec_ok:
        reasons.append(f"paper execution discrepancy missing or above tolerance: {mean_slip} bps (max {max_slip})")
    # net paper performance and drawdown within plan
    pnls = []
    for t in trades:
        try:
            pnls.append(float(t.get("net_pnl", 0) or 0))
        except (TypeError, ValueError):
            pnls.append(0.0)
    paper_net = sum(pnls) if pnls else float(records.get("net_pnl", 0) or 0)
    paper_dd = abs(float(records.get("max_drawdown_pct", cfg.get("max_drawdown_pct", 30.0)) or 0.0))
    max_dd = float(cfg.get("max_drawdown_pct", 30.0))
    perf_ok = paper_net > 0 and paper_dd <= max_dd
    criteria.append(crit("paper_performance_acceptable", perf_ok, f"net_pnl={round(paper_net, 2)}, max_dd_pct={paper_dd} <= {max_dd}"))
    if not perf_ok:
        reasons.append(f"paper performance unacceptable: net_pnl={round(paper_net, 2)}, drawdown={paper_dd}% (limit {max_dd}%)")
    passed = all(c["passed"] for c in criteria)
    return stage_result("PASSED" if passed else "FAILED", criteria, reasons, warnings, metrics={
        "paper_status": "COMPLETED" if passed else "FAILED",
        "admission_eligible": True,
        "observation_days": round(obs_days, 2),
        "closed_trades": n_closed,
        "signals": len(signals), "orders": len(orders), "fills": len(fills), "rejections": len(rejections),
        "rejection_reasons": [r.get("reason") for r in rejections if isinstance(r, dict)],
        "mean_abs_slippage_bps": round(mean_slip, 2) if mean_slip is not None else None,
        "net_pnl": round(paper_net, 2),
        "max_drawdown_pct": paper_dd,
        "peak_order_notional": peak_exposure,
        "owner_assigned_virtual_capital": owner_cap,
        "stale_feed_events": len(stale), "unhandled_stale_events": len(unhandled),
        "plan_min_days": min_days, "plan_min_trades": min_trades,
        "paper_system": "existing Alpha OS paper trading (PaperAccount/PaperOrder/PaperTrade); no live broker permission",
    })


# ───────────────────────── Stage 13 ─────────────────────────
def stage_13_final_review(ctx: dict) -> dict:
    s = ctx.get("strategy") or {}
    review = ctx.get("review") or {}
    criteria, reasons, warnings = [], [], []
    all_ok, failed_prior = _all_prior_passed(ctx, 12)
    criteria.append(crit("all_preceding_gates_passed", all_ok, "" if all_ok else ",".join(failed_prior)))
    if not all_ok:
        # no committee vote or reviewer opinion may bypass a failed/missing gate
        reasons.append("PREREQUISITE_STAGE_NOT_PASSED: final qualification requires stages 1-12 PASSED")
        return stage_result("BLOCKED", criteria, reasons, warnings, metrics={
            "review_completed": False, "committee_override_attempted": bool(review),
            "note": "no committee vote can bypass a mandatory failed or incomplete gate",
        })
    if not review or not isinstance(review, dict):
        criteria.append(crit("independent_review_supplied", False, "no independent review record"))
        reasons.append("INDEPENDENT_REVIEW_MISSING: independent reviewer evidence is required")
        return stage_result("REQUIRES_REVIEW", criteria, reasons, warnings, metrics={"review_completed": False})

    reviewer = str(review.get("reviewer") or review.get("reviewer_role") or "")
    independent = review.get("independent") is True
    not_author = reviewer.lower() not in ("strategy_author", "implementer", "author", "self", "")
    criteria.append(crit("reviewer_independent_of_author", independent and not_author, f"reviewer={reviewer}, independent={independent}"))
    if not (independent and not_author):
        reasons.append("review must come from an independent reviewer who is not the strategy author/implementer")
    roles_raw = review.get("evidence_roles") or []
    roles = {str(r).split(":")[0].upper() for r in roles_raw} if isinstance(roles_raw, list) else set()
    required = list(REQUIRED_REVIEW_ROLES)
    uses_ml = bool(s.get("uses_ml"))
    missing_roles = []
    for r in required:
        if r == "ML_VALIDATION" and not uses_ml:
            if not any(x in roles for x in ("ML_VALIDATION", "ML_VALIDATION_NOT_APPLICABLE", "NOT_APPLICABLE")):
                missing_roles.append(r)
            continue
        if r not in roles:
            missing_roles.append(r)
    criteria.append(crit("required_evidence_roles_present", len(missing_roles) == 0, "missing=" + ",".join(missing_roles) if missing_roles else "all roles present"))
    if missing_roles:
        reasons.append("missing independent evidence roles: " + ", ".join(missing_roles))
    for field in ("strengths", "weaknesses", "unresolved_risks", "operational_limitations"):
        val = review.get(field)
        ok = isinstance(val, list) and len(val) > 0 and all(isinstance(x, str) and x.strip() for x in val)
        criteria.append(crit(f"review_{field}_reported", ok, f"items={len(val) if isinstance(val, list) else 0}"))
        if not ok:
            reasons.append(f"review must report {field}")
    untested = review.get("untested_conditions")
    criteria.append(crit("review_untested_conditions_reported", isinstance(untested, list), f"count={len(untested) if isinstance(untested, list) else 'n/a'}"))
    uncertainty = str(review.get("statistical_uncertainty") or "").strip()
    criteria.append(crit("review_statistical_uncertainty_reported", len(uncertainty) >= 10, uncertainty[:100]))
    if len(uncertainty) < 10:
        reasons.append("review must state statistical uncertainty")
    failed_tests = review.get("failed_tests") or []
    criteria.append(crit("review_no_unresolved_failed_tests", isinstance(failed_tests, list) and len(failed_tests) == 0,
                         f"failed_tests={failed_tests if isinstance(failed_tests, list) else 'invalid'}"))
    if failed_tests:
        reasons.append("review lists unresolved failed tests: " + ", ".join(str(x) for x in failed_tests))
    committee = review.get("committee") or {}
    votes = committee.get("votes") if isinstance(committee, dict) else None
    committee_ok = isinstance(votes, list) and len(votes) > 0
    criteria.append(crit("committee_votes_recorded", committee_ok, f"votes={len(votes) if isinstance(votes, list) else 0}"))
    if not committee_ok:
        reasons.append("committee review votes are missing")
    committee_recommendation = str((committee.get("recommendation") if isinstance(committee, dict) else "") or "").upper()
    rejecting_votes = [v for v in (votes or []) if isinstance(v, dict) and str(v.get("vote", "")).upper() in ("REJECT", "REJECTED", "VETO")]
    if rejecting_votes:
        warnings.append(f"committee contains {len(rejecting_votes)} dissenting/rejecting vote(s); reasoned in review record")
    committee_rejected = committee_recommendation in ("REJECT", "REJECTED", "VETO")
    criteria.append(crit("committee_did_not_reject", not committee_rejected, f"recommendation={committee_recommendation or 'not stated'}, rejecting_votes={len(rejecting_votes)}"))
    if committee_rejected:
        reasons.append("committee rejection: the committee recommendation is REJECT")
    decision = str(review.get("decision") or "").upper()
    if committee_rejected:
        decision = "REJECTED"
    decision_ok = decision in REVIEW_DECISIONS
    criteria.append(crit("review_decision_valid", decision_ok, decision))
    if not decision_ok:
        reasons.append(f"review decision must be one of {REVIEW_DECISIONS}")
    # A review that rejects cannot be overridden by positive metrics
    if decision == "QUALIFIED_FOR_SEPARATE_OWNER_REVIEW":
        status = "PASSED" if all(c["passed"] for c in criteria) else "FAILED"
    elif decision == "REJECTED":
        status = "FAILED"
    elif decision == "PAPER_TRADING_FAILED":
        status = "FAILED"
    elif decision == "REQUIRES_REMEDIATION":
        status = "FAILED"
        if not reasons:
            reasons.append("independent review requires remediation")
    elif decision == "INSUFFICIENT_EVIDENCE":
        status = "REQUIRES_REVIEW"
        reasons.append("independent review finds insufficient evidence")
    else:
        status = "FAILED"
    return stage_result(status, criteria, reasons, warnings, metrics={
        "review_completed": True, "reviewer": reviewer, "independent": independent,
        "review_decision": decision,
        "committee": committee if isinstance(committee, dict) else {},
        "strengths": review.get("strengths"), "weaknesses": review.get("weaknesses"),
        "unresolved_risks": review.get("unresolved_risks"),
        "failed_tests": failed_tests, "untested_conditions": untested,
        "statistical_uncertainty": uncertainty,
        "operational_limitations": review.get("operational_limitations"),
        "automatic_promotion": False,
        "note": "qualification is not live-trading authorisation; owner decision remains separate",
    })


# ───────────────────────── Final decision ─────────────────────────
def final_decision(stage_results: dict[int, dict], review: dict | None = None) -> tuple[str, list[str]]:
    by = stage_results
    reasons: list[str] = []
    # prefer the stage-13 recorded review decision (it includes a committee veto mapping)
    stage13_decision = ((by.get(13) or {}).get("metrics") or {}).get("review_decision")
    review_decision = str(stage13_decision or (review or {}).get("decision") or "").upper()

    def st(i: int) -> str:
        return str((by.get(i) or {}).get("status") or "BLOCKED")

    # critical failures that reject the strategy outright
    for i in (1, 3, 4):
        if st(i) == "FAILED":
            reasons.append(f"critical mandatory stage {STAGES[i - 1]['name']} failed")
            return "REJECTED", reasons
    # paper-trading stage failures
    if st(12) == "FAILED":
        reasons.append("paper-trading qualification failed")
        return "PAPER_TRADING_FAILED", reasons
    # final review failures
    if st(13) == "FAILED":
        if review_decision == "REJECTED":
            reasons.append("independent final review rejected the strategy")
            return "REJECTED", reasons
        if review_decision == "PAPER_TRADING_FAILED":
            reasons.append("final review decision: PAPER_TRADING_FAILED")
            return "PAPER_TRADING_FAILED", reasons
        if review_decision == "REQUIRES_REMEDIATION":
            reasons.append("final review requires remediation")
            return "REQUIRES_REMEDIATION", reasons
        reasons.append("final review did not approve qualification")
        return "REQUIRES_REMEDIATION", reasons
    # any other failed mandatory stage
    for i in range(1, 13):
        if st(i) == "FAILED":
            rs = (by.get(i) or {}).get("reasons") or []
            if any("INSUFFICIENT_" in str(x) for x in rs):
                reasons.append(f"stage {STAGES[i - 1]['name']} has insufficient evidence: {rs[0]}")
                return "INSUFFICIENT_EVIDENCE", reasons
            reasons.append(f"stage {STAGES[i - 1]['name']} failed; remediation required")
            return "REQUIRES_REMEDIATION", reasons
    # full success path
    if st(13) == "PASSED" and all(st(i) == "PASSED" for i in range(1, 13)):
        if review_decision == "QUALIFIED_FOR_SEPARATE_OWNER_REVIEW":
            reasons.append("all 13 stages passed with independent review; owner review is still required and live trading is not authorised")
            return "QUALIFIED_FOR_SEPARATE_OWNER_REVIEW", reasons
        reasons.append("final review decision does not allow qualification")
        return "INSUFFICIENT_EVIDENCE", reasons
    # paper eligible (stages 1-11 passed, stage 12 says paper not started, plan valid, verified data)
    if all(st(i) == "PASSED" for i in range(1, 12)) and st(12) == "REQUIRES_REVIEW" \
            and (by.get(12) or {}).get("metrics", {}).get("admission_eligible") is True:
        reasons.append("all mandatory validation stages passed with verified data and pre-registered paper plan; eligible to enter paper trading")
        return "PAPER_TRADING_ELIGIBLE", reasons
    # blocked or review-required stages
    reasons.append("evidence is incomplete, blocked, or requires review; insufficient for qualification")
    return "INSUFFICIENT_EVIDENCE", reasons
