"""Orchestrator for the 13-stage Strategy Validation Pipeline (Phase 3).

Pure deterministic function `run_strategy_validation(payload)` that runs each
mandatory stage in order, blocks all later stages after a failure, and returns
an auditable record. No database, network or broker access. Persistence and
owner workflow live in Alpha OS (src/lib/validation/*).
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from .constants import (
    DEFAULT_GATES,
    ENGINE_VERSION,
    FLOORS,
    STAGES,
    STAGE_STATUSES,
)
from .core import (
    _normalise_bars,
    bars_fingerprint,
    canonical_hash,
    stage_1_strategy_definition,
    stage_2_data_verification,
    stage_3_logic_verification,
    stage_4_leakage,
    stage_5_backtest,
    stage_6_costs,
)
from .qualification import final_decision, stage_12_paper_qualification, stage_13_final_review
from .robustness_ml import (
    stage_7_robustness,
    stage_8_walk_forward,
    stage_9_regimes,
    stage_10_engine_comparison,
    stage_11_ml,
)

STAGE_FUNCS = {
    1: stage_1_strategy_definition,
    2: stage_2_data_verification,
    3: stage_3_logic_verification,
    4: stage_4_leakage,
    5: stage_5_backtest,
    6: stage_6_costs,
    7: stage_7_robustness,
    8: stage_8_walk_forward,
    9: stage_9_regimes,
    10: stage_10_engine_comparison,
    11: stage_11_ml,
    12: stage_12_paper_qualification,
    13: stage_13_final_review,
}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _validate_request(payload: dict) -> list[str]:
    errors: list[str] = []
    if not isinstance(payload, dict):
        return ["payload must be an object"]
    if not isinstance(payload.get("strategy"), dict):
        errors.append("strategy object is required")
    if not isinstance(payload.get("dataset"), dict):
        errors.append("dataset object is required")
    if not isinstance(payload.get("bars"), list) or len(payload["bars"]) == 0:
        errors.append("bars array is required")
    else:
        if len(payload["bars"]) > 20000:
            errors.append("bars exceeds 20000 row limit")
        for i, b in enumerate(payload["bars"][:5]):
            if not isinstance(b, dict) or not all(k in b for k in ("ts", "o", "h", "l", "c")):
                errors.append(f"bar[{i}] missing ts/o/h/l/c")
                break
    cfg = payload.get("config") or {}
    if not isinstance(cfg, dict):
        errors.append("config must be an object")
        return errors
    for k, floor in FLOORS.items():
        if k in cfg:
            try:
                if float(cfg[k]) < float(floor):
                    errors.append(f"config.{k} below hard floor {floor}")
            except (TypeError, ValueError):
                errors.append(f"config.{k} must be numeric")
    cap = cfg.get("initial_capital", 100000.0)
    try:
        if float(cap) <= 0:
            errors.append("config.initial_capital must be > 0")
    except (TypeError, ValueError):
        errors.append("config.initial_capital must be numeric")
    return errors


def run_strategy_validation(payload: dict) -> dict:
    errors = _validate_request(payload)
    if errors:
        raise ValueError("INVALID_VALIDATION_REQUEST: " + "; ".join(errors))

    started = _now()
    strategy = dict(payload["strategy"])
    dataset = dict(payload["dataset"])
    bars = _normalise_bars(payload["bars"])
    cfg = dict(DEFAULT_GATES)
    cfg.update(payload.get("config") or {})
    cfg.setdefault("initial_capital", 100000.0)
    cfg.setdefault("risk_pct_per_trade", 0.5)
    cfg.setdefault("spread_bps", 6.0)
    cfg.setdefault("product", "DELIVERY")
    cfg.setdefault("train_split_pct", 70.0)
    cfg.setdefault("folds", 3)
    cfg.setdefault("seed", 7)

    dataset_fp = bars_fingerprint(bars, dataset)
    strategy_fp = canonical_hash(strategy)
    config_fp = canonical_hash({"strategy": strategy, "config": cfg, "dataset": dataset})
    ctx: dict[str, Any] = {
        "strategy": strategy,
        "dataset": dataset,
        "bars": bars,
        "config": cfg,
        "comparison": payload.get("comparison"),
        "paper": payload.get("paper"),
        "qualification_plan": payload.get("qualification_plan"),
        "review": payload.get("review"),
        "universe": payload.get("universe"),
        "dataset_fingerprint": dataset_fp,
        "strategy_fingerprint": strategy_fp,
        "config_hash": config_fp,
        "_cache": {},
        "_stage_results": {},
    }

    stage_results: dict[int, dict] = {}
    audit: list[dict] = []
    first_blocker: int | None = None

    for meta in STAGES:
        sid = meta["id"]
        entry = {
            "id": sid,
            "key": meta["key"],
            "name": meta["name"],
            "mandatory": bool(meta["mandatory"]),
            "status": "BLOCKED",
            "criteria": [],
            "reasons": [],
            "warnings": [],
            "metrics": {},
            "evidence_label": "SIMULATED",
            "started_at": _now(),
            "finished_at": None,
            "duration_ms": None,
        }
        # prerequisite gating: a failed/blocked mandatory stage cannot be bypassed
        if sid <= 11 and first_blocker is not None:
            entry["reasons"] = [f"PREREQUISITE_STAGE_NOT_PASSED: stage {first_blocker} did not pass"]
            entry["criteria"] = [{"name": "prerequisite_gate", "passed": False,
                                  "detail": f"blocked by stage {first_blocker}"}]
        elif sid == 12 and any(stage_results.get(i, {}).get("status") != "PASSED" for i in range(1, 12)):
            failed = [f"stage_{i}" for i in range(1, 12) if stage_results.get(i, {}).get("status") != "PASSED"]
            entry["reasons"] = ["PREREQUISITE_STAGE_NOT_PASSED: " + ", ".join(failed)]
            entry["criteria"] = [{"name": "prerequisite_gate", "passed": False, "detail": ",".join(failed)}]
        elif sid == 13 and stage_results.get(12, {}).get("status") != "PASSED":
            entry["reasons"] = ["PREREQUISITE_STAGE_NOT_PASSED: stage 12 paper-trading qualification is not PASSED"]
            entry["criteria"] = [{"name": "prerequisite_gate", "passed": False,
                                  "detail": f"stage 12 status={stage_results.get(12, {}).get('status')}"}]
        else:
            t0 = datetime.now(timezone.utc)
            try:
                res = STAGE_FUNCS[sid](ctx)
            except Exception as e:
                res = {
                    "status": "FAILED",
                    "criteria": [{"name": "stage_execution", "passed": False, "detail": str(e)}],
                    "reasons": [f"stage execution error: {type(e).__name__}: {e}"],
                    "warnings": [], "metrics": {}, "evidence_label": "ERROR",
                }
            elapsed = (datetime.now(timezone.utc) - t0).total_seconds() * 1000.0
            entry.update({
                "status": res["status"] if res["status"] in STAGE_STATUSES else "FAILED",
                "criteria": res.get("criteria", []),
                "reasons": res.get("reasons", []),
                "warnings": res.get("warnings", []),
                "metrics": res.get("metrics", {}),
                "evidence_label": res.get("evidence_label", "SIMULATED"),
                "duration_ms": round(elapsed, 2),
            })
            if sid <= 11 and entry["status"] != "PASSED" and first_blocker is None:
                first_blocker = sid
        entry["passed"] = entry["status"] == "PASSED"
        entry["finished_at"] = _now()
        stage_results[sid] = entry
        ctx["_stage_results"][sid] = entry
        audit.append({"at": entry["finished_at"], "event": f"STAGE_{entry['status']}", "stage_id": sid,
                      "stage": meta["name"], "passed": entry["passed"]})

    review = payload.get("review") if isinstance(payload.get("review"), dict) else None
    decision, decision_reasons = final_decision(stage_results, review)
    paper_metrics = (stage_results.get(12) or {}).get("metrics", {})
    qualified = decision == "QUALIFIED_FOR_SEPARATE_OWNER_REVIEW"
    paper_eligible = decision == "PAPER_TRADING_ELIGIBLE"

    audit.append({"at": _now(), "event": "FINAL_DECISION", "decision": decision,
                  "live_trading_authorized": False})

    return {
        "engine_version": ENGINE_VERSION,
        "phase": "PHASE_3",
        "run_id": str(uuid.uuid4()),
        "environment": "VALIDATION_ONLY",
        "securities_label": "RESEARCH / PAPER QUALIFICATION ONLY — NOT LIVE TRADING",
        "started_at": started,
        "completed_at": _now(),
        "strategy": {
            "strategy_id": strategy.get("strategy_id"), "name": strategy.get("name"), "version": strategy.get("version"),
            "engine_strategy": strategy.get("engine_strategy"), "params": strategy.get("params") or {},
            "uses_ml": bool(strategy.get("uses_ml")),
        },
        "dataset": {
            "provider": dataset.get("provider"), "exchange": dataset.get("exchange"),
            "instrument": dataset.get("instrument"), "classification": dataset.get("classification"),
            "provenance": dataset.get("provenance"), "license": dataset.get("license"),
            "data_start": dataset.get("data_start"), "data_end": dataset.get("data_end"),
            "rows": len(bars),
        },
        "fingerprints": {
            "dataset_fingerprint": dataset_fp,
            "strategy_fingerprint": strategy_fp,
            "config_hash": config_fp,
            "snapshot": {
                "strategy_id": strategy.get("strategy_id"),
                "strategy_version": strategy.get("version"),
                "engine_strategy": strategy.get("engine_strategy"),
                "params": strategy.get("params") or {},
                "indicators": strategy.get("indicators") or [],
                "dataset_fingerprint": dataset_fp,
                "dataset_provider": dataset.get("provider"),
                "instrument": dataset.get("instrument"),
                "exchange": dataset.get("exchange"),
                "execution_model": {"spread_bps": cfg.get("spread_bps"), "product": cfg.get("product"), "execution": "NEXT_OPEN/DAILY_OHLC"},
                "ml_model_version": (strategy.get("ml") or {}).get("model_version") if isinstance(strategy.get("ml"), dict) else None,
            },
        },
        "config": cfg,
        "stages": [stage_results[m["id"]] for m in STAGES],
        "stage_summary": {str(m["id"]): stage_results[m["id"]]["status"] for m in STAGES},
        "stages_passed": sum(1 for r in stage_results.values() if r["status"] == "PASSED"),
        "stages_failed": sum(1 for r in stage_results.values() if r["status"] == "FAILED"),
        "stages_blocked": sum(1 for r in stage_results.values() if r["status"] == "BLOCKED"),
        "decision": decision,
        "decision_reasons": decision_reasons,
        "paper_trading_eligible": paper_eligible,
        "qualified_for_separate_owner_review": qualified,
        "live_trading_authorized": False,
        "owner_authority_required": True,
        "automatic_promotion": False,
        "paper": {
            "status": paper_metrics.get("paper_status", "UNKNOWN"),
            "admission_eligible": bool(paper_metrics.get("admission_eligible")) if paper_metrics else False,
            "observation_days": paper_metrics.get("observation_days"),
            "closed_trades": paper_metrics.get("closed_trades"),
            "net_pnl": paper_metrics.get("net_pnl"),
            "mean_abs_slippage_bps": paper_metrics.get("mean_abs_slippage_bps"),
        },
        "ml": next((r.get("metrics") for r in stage_results.values() if r["id"] == 11), {}),
        "regimes": next((r.get("metrics") for r in stage_results.values() if r["id"] == 9), {}),
        "engine_comparison": next((r.get("metrics") for r in stage_results.values() if r["id"] == 10), {}),
        "warnings": sorted({w for r in stage_results.values() for w in (r.get("warnings") or [])}),
        "rejection_reasons": sorted({x for r in stage_results.values() for x in (r.get("reasons") or [])}),
        "audit": audit,
        "limitations": [
            "validation runs on supplied historical bars only; no live market access",
            "Phase 2B NautilusTrader integration is simulation-only and RC (2.0.0rc11)",
            "options/F&O, intraday, tick and order-book execution are not activated",
            "survivorship bias checks require universe metadata including delisted instruments",
            "qualification is not live-trading authorisation",
        ],
    }
