"""Single-variable scientific experiments over realized trade history.

Rules encoded here, not left to convention:
  * exactly ONE variable may be tested per experiment (multi-variable requests
    are refused — unrestricted parameter sweeps are how backtests overfit);
  * every comparison is net-of-cost (R multiples are already net) and paired
    on the SAME trades where possible;
  * the decision rule is pre-declared: minimum sample, minimum improvement,
    bootstrap 95% CI of the paired difference excluding zero;
  * counterfactual stop/exit simulations are labelled APPROXIMATE_SIMULATION
    with their limitations stated, because no tick-level replay is available;
  * a PASSED experiment is still only a proposal — it cannot modify active
    strategy code or risk policy.
"""
from __future__ import annotations

import math

import numpy as np

from alpha import EngineError

DEFAULT_RULES = {
    "min_candidate_n": 20,
    "min_improvement_r": 0.05,
    "alpha": 0.05,
    "bootstrap_draws": 500,
    "seed": 42,
}


def _r(row: dict) -> float | None:
    """Realized R. Accepts a flattened row, labels container or outcome block."""
    for container in (row, row.get("labels") or {}, row.get("outcome") or {}):
        if not isinstance(container, dict):
            continue
        v = container.get("r_multiple", container.get("realized_r"))
        try:
            x = float(v)
        except (TypeError, ValueError):
            continue
        if math.isfinite(x):
            return x
    return None


def _feature(row: dict, name: str) -> float | None:
    pre = row.get("pre_trade") or {}
    containers = [row, row.get("features") or {}, pre.get("features") if isinstance(pre, dict) else {}]
    for container in containers:
        if not isinstance(container, dict):
            continue
        v = container.get(name)
        try:
            x = float(v)
        except (TypeError, ValueError):
            continue
        if math.isfinite(x):
            return x
    return None


def _stats(rvals: list[float]) -> dict:
    if not rvals:
        return {"n": 0, "expectancy_r": None, "win_rate": None, "std_r": None}
    arr = np.asarray(rvals, dtype=float)
    k = max(1, int(math.ceil(len(arr) * 0.2)))
    return {
        "n": len(arr),
        "expectancy_r": round(float(arr.mean()), 4),
        "win_rate": round(float((arr > 0).mean()), 4),
        "std_r": round(float(arr.std(ddof=1)) if len(arr) > 1 else 0.0, 4),
        "expected_shortfall_r": round(float(np.sort(arr)[:k].mean()), 4),
        "median_r": round(float(np.median(arr)), 4),
    }


def _paired_bootstrap(base: list[float], cand: list[float], seed: int, draws: int, alpha: float) -> dict:
    n = min(len(base), len(cand))
    if n < 5:
        return {"n": n, "delta": None, "ci_low": None, "ci_high": None, "p_value": None}
    b = np.asarray(base[:n], dtype=float)
    c = np.asarray(cand[:n], dtype=float)
    d = c - b
    rng = np.random.default_rng(seed)
    means = np.asarray([rng.choice(d, size=n, replace=True).mean() for _ in range(draws)])
    observed = float(d.mean())
    p = float((means <= 0).mean()) if observed > 0 else float((means >= 0).mean())
    return {
        "n": n,
        "delta": round(observed, 4),
        "ci_low": round(float(np.quantile(means, alpha / 2)), 4),
        "ci_high": round(float(np.quantile(means, 1 - alpha / 2)), 4),
        "p_value": round(min(1.0, p * 2), 4),
    }


def _verdict(cand: dict, base: dict, boot: dict, rules: dict) -> tuple[str, list[str]]:
    reasons: list[str] = []
    ok = True
    if cand["n"] < int(rules["min_candidate_n"]):
        ok = False
        reasons.append(f"candidate sample {cand['n']} < min {rules['min_candidate_n']}")
    if cand["expectancy_r"] is None or base["expectancy_r"] is None:
        ok = False
        reasons.append("expectancy unavailable")
    else:
        delta = cand["expectancy_r"] - base["expectancy_r"]
        if delta < float(rules["min_improvement_r"]):
            ok = False
            reasons.append(f"improvement {round(delta, 4)}R < required {rules['min_improvement_r']}R")
    if boot.get("ci_low") is None:
        ok = False
        reasons.append("bootstrap CI unavailable (sample too small)")
    elif boot["ci_low"] <= 0:
        ok = False
        reasons.append(f"95% CI includes zero (low={boot['ci_low']})")
    if cand.get("expected_shortfall_r") is not None and base.get("expected_shortfall_r") is not None:
        if cand["expected_shortfall_r"] < base["expected_shortfall_r"] - 0.25:
            ok = False
            reasons.append("tail risk worsened by more than 0.25R")
    if ok:
        return "PASSED", ["all pre-declared criteria met — still requires review before any strategy change"]
    if cand["n"] < int(rules["min_candidate_n"]) or boot.get("ci_low") is None:
        return "INCONCLUSIVE", reasons
    return "REJECTED", reasons


def _filter_experiment(rows: list[dict], variables: dict) -> tuple[list[dict], list[dict], str]:
    feature = str(variables.get("feature") or "")
    op = str(variables.get("op") or ">=")
    threshold = variables.get("threshold")
    if not feature or threshold is None:
        raise EngineError("BAD_INPUT", "STRATEGY_FILTER requires feature and threshold")
    try:
        t = float(threshold)
    except (TypeError, ValueError):
        raise EngineError("BAD_INPUT", "threshold must be numeric")
    cmp = {">=": lambda v: v >= t, ">": lambda v: v > t,
           "<=": lambda v: v <= t, "<": lambda v: v < t}.get(op)
    if not cmp:
        raise EngineError("BAD_INPUT", f"unsupported op {op}")
    cand, base = [], []
    for r in rows:
        rv = _r(r)
        if rv is None:
            continue
        fv = _feature(r, feature)
        if fv is None:
            continue
        base.append(r)
        if cmp(fv):
            cand.append(r)
    return cand, base, f"{feature} {op} {t}"


def _stop_experiment(rows: list[dict], variables: dict) -> tuple[list[dict], list[dict], str]:
    k = variables.get("atr_multiple")
    if k is None:
        raise EngineError("BAD_INPUT", "STOP_METHOD requires atr_multiple")
    k = float(k)
    if k <= 0:
        raise EngineError("BAD_INPUT", "atr_multiple must be positive")
    cand, base = [], []
    for r in rows:
        rv = _r(r)
        planned = _feature(r, "stop_distance_atr")
        mae_r = r.get("mae_r")
        mfe_r = r.get("mfe_r")
        if rv is None or planned is None or planned <= 0:
            continue
        # approximate: scale the realized adverse excursion from the planned
        # stop distance to the candidate ATR distance, then re-label the trade
        src = None
        if mae_r is not None:
            src = float(mae_r)          # already in R units of planned risk
        elif r.get("mae") is not None and r.get("initial_risk"):
            src = abs(float(r["mae"]) / float(r["initial_risk"]))
        if src is None:
            continue
        mae_candidate = -abs(src) * (k / planned)
        stopped = mae_candidate <= -1.0
        cand_r = -1.0 if stopped else rv
        base_r = rv
        base.append({"r_multiple": base_r})
        cand.append({"r_multiple": cand_r})
        # MFE not needed here but recorded for transparency
        if mfe_r is not None:
            cand[-1]["mfe_r"] = float(mfe_r)
    return cand, base, f"stop at {k}×ATR (baseline: planned stop distance)"


def _exit_experiment(rows: list[dict], variables: dict) -> tuple[list[dict], list[dict], str]:
    target_r = variables.get("target_r")
    if target_r is None:
        raise EngineError("BAD_INPUT", "EXIT_RULE requires target_r")
    target_r = float(target_r)
    if target_r <= 0:
        raise EngineError("BAD_INPUT", "target_r must be positive")
    cand, base = [], []
    for r in rows:
        rv = _r(r)
        if rv is None:
            continue
        mfe_r = r.get("mfe_r")
        if mfe_r is None and r.get("mfe") is not None and r.get("initial_risk"):
            mfe_r = float(r["mfe"]) / float(r["initial_risk"])
        if mfe_r is None:
            continue
        # fixed target: take target if touched, else the realized outcome
        cand_r = target_r if float(mfe_r) >= target_r else rv
        base.append({"r_multiple": rv})
        cand.append({"r_multiple": cand_r})
    return cand, base, f"fixed target {target_r}R vs realized exits"


def _sizing_experiment(rows: list[dict], variables: dict) -> tuple[list[dict], list[dict], str]:
    """Expected log growth of a fractional-risk policy vs the realized policy."""
    f_candidate = variables.get("risk_fraction_pct")
    if f_candidate is None:
        raise EngineError("BAD_INPUT", "SIZING requires risk_fraction_pct")
    f_candidate = float(f_candidate) / 100.0
    if not (0 < f_candidate <= 0.05):
        raise EngineError("BAD_INPUT", "risk_fraction_pct must be in (0, 5]")
    cand, base = [], []
    for r in rows:
        rv = _r(r)
        if rv is None:
            continue
        rf = _feature(r, "risk_fraction_pct")
        f_base = (rf / 100.0) if rf else 0.005
        g_candidate = math.log(max(1e-9, 1 + f_candidate * rv))
        g_base = math.log(max(1e-9, 1 + f_base * rv))
        cand.append({"r_multiple": g_candidate})
        base.append({"r_multiple": g_base})
    return cand, base, f"risk fraction {f_candidate*100:.2f}% (baseline: realized risk fraction)"


def run(kind: str, rows: list[dict], variables: dict | None = None,
        rules: dict | None = None, dataset_fingerprint: str | None = None) -> dict:
    kind = (kind or "").upper()
    variables = variables or {}
    rl = {**DEFAULT_RULES, **(rules or {})}
    # Single-variable rule: the vocabulary for each kind is fixed. A caller may
    # not smuggle extra knobs into the same experiment — that is how parameter
    # sweeps turn into overfitting.
    allowed = {
        "STRATEGY_FILTER": {"feature", "op", "threshold"},
        "STOP_METHOD": {"atr_multiple"},
        "EXIT_RULE": {"target_r", "giveback_pct"},
        "SIZING": {"risk_fraction_pct"},
    }.get(kind, set())
    unknown = sorted(set(variables) - allowed)
    if unknown:
        raise EngineError("BAD_INPUT",
                          f"single-variable rule: {kind} does not accept {unknown} "
                          f"(allowed: {sorted(allowed)})")
    if kind == "STRATEGY_FILTER":
        cand_rows, base_rows, label = _filter_experiment(rows, variables)
    elif kind == "STOP_METHOD":
        cand_rows, base_rows, label = _stop_experiment(rows, variables)
    elif kind == "EXIT_RULE":
        cand_rows, base_rows, label = _exit_experiment(rows, variables)
    elif kind == "SIZING":
        cand_rows, base_rows, label = _sizing_experiment(rows, variables)
    else:
        raise EngineError("BAD_INPUT", f"unknown experiment kind {kind}")

    cand_r = [x for x in (_r(r) for r in cand_rows) if x is not None]
    base_r = [x for x in (_r(r) for r in base_rows) if x is not None]
    cand, base = _stats(cand_r), _stats(base_r)
    boot = _paired_bootstrap(base_r, cand_r, int(rl["seed"]), int(rl["bootstrap_draws"]), float(rl["alpha"]))
    verdict, reasons = _verdict(cand, base, boot, rl)
    return {
        "kind": kind,
        "variable": label,
        "single_variable": True,
        "baseline": base,
        "candidate": cand,
        "paired_bootstrap": boot,
        "verdict": verdict,
        "reasons": reasons,
        "rules": rl,
        "seed": int(rl["seed"]),
        "dataset_fingerprint": dataset_fingerprint,
        "reproducible": True,
        "simulation": "APPROXIMATE_SIMULATION" if kind in ("STOP_METHOD", "EXIT_RULE", "SIZING") else "REALIZED_HISTORY",
        "limitations": _limitations(kind),
        "can_modify_strategy": False,
        "note": "a PASSED experiment is a research proposal; production strategy code and risk policy are never changed by it",
    }


def _limitations(kind: str) -> str:
    if kind == "STOP_METHOD":
        return ("counterfactual stop levels are scaled from realized MAE/MFE because no tick replay is "
                "stored; intrabar path ambiguity and gap risk are not modelled. Treat results as directional evidence.")
    if kind == "EXIT_RULE":
        return ("fixed-target counterfactual assumes the target filled when MFE reached it; intrabar "
                "sequence, partial fills and slippage on the target are approximated.")
    if kind == "SIZING":
        return ("log-growth comparison holds the R distribution fixed; correlation, margin and capacity "
                "effects are not re-simulated. The risk engine still bounds every real order.")
    return ("observational comparison on realized trades — no re-simulation; market regime mix may differ "
            "between baseline and candidate subsets.")
