"""Champion/challenger governance, drift detection and rollback rules.

The registry is deliberately PASSIVE: it never promotes a model on its own and
never touches live trading. It answers one question — "may this challenger be
offered to the owner as a paper-shadow replacement?" — using pre-declared,
out-of-sample criteria. The database row (LearningModel) is the source of
truth; every call here returns evidence plus the exact failed checks.

Predeclared promotion criteria (all must pass; thresholds are config):
  1. out-of-sample metrics present for challenger AND champion;
  2. primary metric beats champion by >= margin (AUC up / MAE down);
  3. calibration error not worse by more than cal_tolerance;
  4. worst-fold metric not materially worse than champion (stability);
  5. sample size >= min_samples (uncertainty discipline, not significance);
  6. drawdown / expected shortfall not worse;
  7. an explicit human approval is still required (always).
"""
from __future__ import annotations

import math

from alpha import EngineError

DEFAULT_CRITERIA = {
    "primary_metric": "auc",          # auc (higher better) | mae (lower better)
    "margin": 0.02,
    "cal_tolerance": 0.02,
    "stability_tolerance": 0.05,
    "min_samples": 30,
    "es_tolerance": 0.10,
    "require_human_approval": True,
}

STATES = ("EXPERIMENTAL", "VALIDATED", "PAPER_SHADOW", "PAPER_ACTIVE", "RETIRED")


def _f(v):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def evaluate_challenger(challenger: dict, champion: dict | None, criteria: dict | None = None) -> dict:
    """Return {decision, checks, reasons} for a proposed promotion."""
    c = {**DEFAULT_CRITERIA, **(criteria or {})}
    checks: list[dict] = []

    def chk(name: str, ok: bool, detail: str) -> None:
        checks.append({"check": name, "passed": bool(ok), "detail": detail})

    if not challenger:
        raise EngineError("BAD_INPUT", "challenger metrics are required")
    ch_metrics = challenger.get("metrics") or challenger
    ch_ev = challenger.get("evaluation") or {}
    ch_oos = ch_ev.get("out_of_sample") or ch_metrics.get("out_of_sample")
    chk("challenger_out_of_sample", bool(ch_oos),
        "challenger has out-of-sample evidence" if ch_oos else "no out-of-sample evidence — cannot be promoted")

    primary = str(c["primary_metric"])
    lower_better = primary in ("mae", "rmse", "calibration_error")
    ch_val = _f(ch_metrics.get(primary))
    chk(f"challenger_has_{primary}", ch_val is not None,
        f"challenger {primary}={ch_val}" if ch_val is not None else f"challenger lacks {primary}")

    if champion is None:
        chk("no_incumbent", True, "no champion exists — challenger may be offered as first candidate, still owner-approved")
        chk("human_approval_required", True, "promotion is never automatic")
        failed = [x for x in checks if not x["passed"]]
        return {"decision": "ELIGIBLE_FOR_REVIEW" if not failed else "REJECT",
                "checks": checks, "reasons": [x["detail"] for x in failed],
                "criteria": c, "automatic_promotion": False}

    cp_metrics = champion.get("metrics") or champion
    cp_val = _f(cp_metrics.get(primary))
    if ch_val is not None and cp_val is not None:
        delta = (cp_val - ch_val) if lower_better else (ch_val - cp_val)
        chk(f"beats_{primary}_by_margin", delta >= float(c["margin"]),
            f"{primary}: challenger {ch_val} vs champion {cp_val} (delta {round(delta, 4)}, margin {c['margin']})")
    else:
        chk(f"beats_{primary}_by_margin", False, "one side lacks the primary metric")

    ch_cal = _f(ch_metrics.get("calibration_error"))
    cp_cal = _f(cp_metrics.get("calibration_error"))
    if ch_cal is not None and cp_cal is not None:
        chk("calibration_not_worse", ch_cal <= cp_cal + float(c["cal_tolerance"]),
            f"calibration error {ch_cal} vs champion {cp_cal} (tolerance {c['cal_tolerance']})")
    else:
        chk("calibration_not_worse", primary != "auc",
            "calibration unavailable (acceptable only for non-classification primary metric)")

    ch_worst = _f(ch_metrics.get(f"{primary}_std"))
    cp_worst = _f(cp_metrics.get(f"{primary}_std"))
    if ch_worst is not None and cp_worst is not None:
        chk("stability", ch_worst <= cp_worst + float(c["stability_tolerance"]),
            f"metric dispersion {ch_worst} vs champion {cp_worst}")
    else:
        chk("stability", False, "fold dispersion unavailable — stability cannot be evidenced")

    ch_n = _f(ch_metrics.get("n_out_of_sample")) or _f(ch_metrics.get("n"))
    chk("sample_size", (ch_n or 0) >= float(c["min_samples"]),
        f"out-of-sample rows {int(ch_n or 0)} vs minimum {c['min_samples']}")

    ch_es = _f(ch_metrics.get("expected_shortfall_r"))
    cp_es = _f(cp_metrics.get("expected_shortfall_r"))
    if ch_es is not None and cp_es is not None:
        chk("tail_risk", ch_es >= cp_es - float(c["es_tolerance"]),
            f"expected shortfall {ch_es} vs champion {cp_es}")
    else:
        chk("tail_risk", False, "expected shortfall missing on one side")

    chk("human_approval_required", True, "a challenger can only reach PAPER_SHADOW after owner approval")

    failed = [x for x in checks if not x["passed"]]
    decision = "ELIGIBLE_FOR_REVIEW" if not failed else "REJECT"
    return {"decision": decision, "checks": checks,
            "reasons": [x["detail"] for x in failed],
            "criteria": c, "automatic_promotion": False,
            "requires_owner_approval": True}


def legal_transition(current: str, target: str) -> tuple[bool, str]:
    allowed = {
        ("EXPERIMENTAL", "VALIDATED"), ("VALIDATED", "PAPER_SHADOW"),
        ("PAPER_SHADOW", "PAPER_ACTIVE"),
        ("EXPERIMENTAL", "RETIRED"), ("VALIDATED", "RETIRED"),
        ("PAPER_SHADOW", "RETIRED"), ("PAPER_ACTIVE", "RETIRED"),
    }
    if current not in STATES or target not in STATES:
        return False, f"unknown state {current}→{target}"
    if (current, target) not in allowed:
        return False, f"illegal transition {current}→{target}"
    return True, "ok"


def drift(reference: dict, recent: dict, config: dict | None = None) -> dict:
    """Compare a recent window with the training reference.

    Feature drift uses Population Stability Index on numeric lists when both
    sides supply them; metric drift compares the primary metric. Thresholds
    are explicit (PSI 0.1 watch / 0.25 drift).
    """
    cfg = config or {}
    psi_watch, psi_drift = float(cfg.get("psi_watch", 0.1)), float(cfg.get("psi_drift", 0.25))
    metric = str(cfg.get("primary_metric", "auc"))
    out: dict = {"status": "STABLE", "metric": metric, "features": {}, "reasons": []}

    ref_feats = reference.get("features") or {}
    rec_feats = recent.get("features") or {}
    worst = 0.0
    for name, ref_vals in ref_feats.items():
        rec_vals = rec_feats.get(name)
        if not ref_vals or not rec_vals:
            continue
        psi = _psi(list(ref_vals), list(rec_vals))
        out["features"][name] = {"psi": psi}
        worst = max(worst, psi)
    out["max_psi"] = round(worst, 4)

    ref_m = _f((reference.get("metrics") or {}).get(metric))
    rec_m = _f((recent.get("metrics") or {}).get(metric))
    if ref_m is not None and rec_m is not None:
        out["reference_metric"], out["recent_metric"] = ref_m, rec_m
        out["metric_delta"] = round(rec_m - ref_m, 4)
        tol = float(cfg.get("metric_tolerance", 0.05))
        if metric in ("mae", "rmse", "calibration_error"):
            if rec_m > ref_m + tol:
                out["status"] = "DRIFT"
                out["reasons"].append(f"{metric} degraded by {round(rec_m - ref_m, 4)} > {tol}")
            elif rec_m > ref_m + tol / 2:
                out["status"] = "WATCH"
                out["reasons"].append(f"{metric} degrading ({round(rec_m - ref_m, 4)})")
        else:
            if rec_m < ref_m - tol:
                out["status"] = "DRIFT"
                out["reasons"].append(f"{metric} degraded by {round(ref_m - rec_m, 4)} > {tol}")
            elif rec_m < ref_m - tol / 2:
                out["status"] = "WATCH"
                out["reasons"].append(f"{metric} degrading ({round(ref_m - rec_m, 4)})")

    if worst >= psi_drift:
        out["status"] = "DRIFT"
        out["reasons"].append(f"feature PSI {round(worst, 4)} >= {psi_drift}")
    elif worst >= psi_watch and out["status"] == "STABLE":
        out["status"] = "WATCH"
        out["reasons"].append(f"feature PSI {round(worst, 4)} >= {psi_watch}")
    out["action"] = {"STABLE": "continue monitoring", "WATCH": "schedule retraining review",
                     "DRIFT": "open a retraining review; champion stays in place until a validated challenger passes the gate"
                     }[out["status"]]
    return out


def _psi(ref: list[float], rec: list[float], bins: int = 5) -> float:
    """Population Stability Index with quantile bins from the reference."""
    import numpy as np
    r = np.asarray([float(x) for x in ref if x is not None], dtype=float)
    q = np.asarray([float(x) for x in rec if x is not None], dtype=float)
    if len(r) < 5 or len(q) < 5:
        return 0.0
    edges = np.unique(np.quantile(r, np.linspace(0, 1, bins + 1)))
    if len(edges) < 3:
        return 0.0
    r_hist, _ = np.histogram(r, bins=edges)
    q_hist, _ = np.histogram(q, bins=edges)
    r_pct = np.clip(r_hist / max(1, r_hist.sum()), 1e-4, None)
    q_pct = np.clip(q_hist / max(1, q_hist.sum()), 1e-4, None)
    return round(float(np.sum((q_pct - r_pct) * np.log(q_pct / r_pct))), 4)


def rollback_target(versions: list[dict]) -> dict:
    """Pick the most recent previously-championed version for rollback.

    versions: [{version, state, is_champion, promoted_at}] newest first.
    Refuses when no prior champion exists — never invents a version.
    """
    prior = [v for v in versions if v.get("is_champion") and not v.get("current")]
    if not prior:
        return {"ok": False, "error": "NO_PRIOR_CHAMPION",
                "detail": "no earlier champion version exists; rollback cannot invent one"}
    return {"ok": True, "version": prior[0]["version"], "state": prior[0].get("state")}
