"""Model drift monitoring for ML models.

Tracks prediction accuracy degradation over time using statistical
tests and performance metrics. Alerts when model performance
degrades beyond configured thresholds.

All metrics are computed from labeled historical data only.
No synthetic or fabricated data is used.
"""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any, Callable


def _mean(xs: list[float]) -> float:
    return sum(xs) / len(xs) if xs else 0.0


def _std(xs: list[float]) -> float:
    if len(xs) < 2:
        return 0.0
    m = _mean(xs)
    var = sum((x - m) ** 2 for x in xs) / (len(xs) - 1)
    return math.sqrt(max(var, 0.0))


def population_stability_index(expected: list[float], actual: list[float],
                               bins: int = 10) -> dict[str, Any]:
    """Compute Population Stability Index (PSI) between expected and actual distributions.

    PSI < 0.1: no significant change
    0.1 <= PSI < 0.2: moderate change
    PSI >= 0.2: significant change (drift detected)
    """
    if not expected or not actual:
        return {"psi": None, "status": "INSUFFICIENT_DATA", "bins": []}

    # Create bins from expected distribution
    mn = min(expected + actual)
    mx = max(expected + actual)
    if mx == mn:
        return {"psi": 0.0, "status": "NO_VARIATION", "bins": []}

    width = (mx - mn) / bins
    edges = [mn + i * width for i in range(bins + 1)]
    edges[-1] = mx + 1e-9  # ensure max is included

    def bin_counts(data: list[float]) -> list[int]:
        counts = [0] * bins
        for v in data:
            idx = min(int((v - mn) / width), bins - 1)
            idx = max(0, idx)
            counts[idx] += 1
        return counts

    exp_counts = bin_counts(expected)
    act_counts = bin_counts(actual)

    n_exp = len(expected)
    n_act = len(actual)

    psi = 0.0
    bin_details = []
    for i in range(bins):
        exp_pct = max(exp_counts[i] / n_exp, 1e-6)
        act_pct = max(act_counts[i] / n_act, 1e-6)
        contribution = (act_pct - exp_pct) * math.log(act_pct / exp_pct)
        psi += contribution
        bin_details.append({
            "bin": i,
            "range": [round(edges[i], 4), round(edges[i + 1], 4)],
            "expected_pct": round(exp_pct * 100, 2),
            "actual_pct": round(act_pct * 100, 2),
            "contribution": round(contribution, 6),
        })

    if psi < 0.1:
        status = "STABLE"
    elif psi < 0.2:
        status = "MODERATE_DRIFT"
    else:
        status = "SIGNIFICANT_DRIFT"

    return {
        "psi": round(psi, 6),
        "status": status,
        "bins": bin_details,
        "n_expected": n_exp,
        "n_actual": n_act,
        "thresholds": {"stable": 0.1, "moderate": 0.2},
    }


def prediction_drift(predictions: list[float], actuals: list[float],
                     baseline_rmse: float | None = None) -> dict[str, Any]:
    """Monitor prediction accuracy drift.

    Compares current RMSE against baseline RMSE.
    Returns drift status and metrics.
    """
    if len(predictions) != len(actuals) or not predictions:
        return {"status": "INSUFFICIENT_DATA", "rmse": None, "drift_detected": False}

    errors = [p - a for p, a in zip(predictions, actuals)]
    rmse = math.sqrt(sum(e ** 2 for e in errors) / len(errors))
    mae = sum(abs(e) for e in errors) / len(errors)
    bias = sum(errors) / len(errors)

    drift_detected = False
    drift_ratio = None
    if baseline_rmse and baseline_rmse > 0:
        drift_ratio = rmse / baseline_rmse
        drift_detected = drift_ratio > 1.5  # 50% degradation threshold

    return {
        "rmse": round(rmse, 6),
        "mae": round(mae, 6),
        "bias": round(bias, 6),
        "n_samples": len(predictions),
        "baseline_rmse": baseline_rmse,
        "drift_ratio": round(drift_ratio, 3) if drift_ratio is not None else None,
        "drift_detected": drift_detected,
        "status": "DRIFT_DETECTED" if drift_detected else "STABLE",
    }


def feature_drift_report(features: dict[str, list[float]],
                        baseline_features: dict[str, list[float]]) -> dict[str, Any]:
    """Generate drift report for multiple features.

    Compares each feature's distribution against baseline.
    """
    report = {}
    overall_drift = False
    for name, values in features.items():
        baseline = baseline_features.get(name, [])
        if not baseline:
            report[name] = {"status": "NO_BASELINE", "psi": None}
            continue
        psi_result = population_stability_index(baseline, values)
        report[name] = psi_result
        if psi_result.get("status") == "SIGNIFICANT_DRIFT":
            overall_drift = True

    return {
        "features": report,
        "overall_drift": overall_drift,
        "n_features": len(features),
        "n_drifted": sum(1 for r in report.values() if r.get("status") == "SIGNIFICANT_DRIFT"),
    }
