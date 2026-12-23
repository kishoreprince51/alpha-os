"""Chronological, cost-aware model evaluation for the learning kernel.

Deliberate design for small, noisy trading samples:
  * low-variance estimators first (logistic regression / ridge) — a challenger
    must earn extra complexity through the promotion gate, never by default;
  * every metric is out-of-sample and chronological (expanding walk-forward
    when enough dated folds exist, otherwise one honest holdout split);
  * calibration is measured (Brier + reliability bins), not assumed;
  * risk is measured with Expected Shortfall on realized R, not win rate;
  * insufficient data returns INSUFFICIENT_DATA instead of a number.

This module never writes to the database and never promotes anything: it
returns evidence. Promotion lives in registry.py + the owner-approval flow.
"""
from __future__ import annotations

import math

import numpy as np

from alpha import EngineError

from .dataset import ENTRY_FEATURES, code_vocab, feature_matrix, split_rows

MODEL_IDS = ("OUTCOME", "REGIME", "SETUP_QUALITY", "STOP_LOSS", "EXIT", "SIZING")

# Labels a model may predict. Anything else is refused.
_TASK = {
    "net_positive": "classification",
    "target_before_stop": "classification",
    "regime": "multiclass",
    "r_multiple": "regression",
    "mae": "regression",
    "mfe": "regression",
    "holding_hours": "regression",
}

# Features that describe the market/setup but not the strategy identity. The
# setup-quality model uses this subset so it cannot memorise a strategy label.
SETUP_FEATURES = [f for f in ENTRY_FEATURES if f not in ("strategy", "rr_planned", "risk_fraction_pct")]


def _finite(v) -> float | None:
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def _xy(rows: list[dict], feature_names: list[str], label: str):
    vocab = code_vocab(rows, feature_names)
    cats = list(vocab.keys())
    X, Y = [], []
    for r in rows:
        y = r.get(label)
        if y is None:
            continue
        if _TASK[label] == "regression":
            y = _finite(y)
            if y is None:
                continue
        else:
            try:
                y = int(y)
            except (TypeError, ValueError):
                continue
        line = []
        ok = False
        for f in feature_names:
            if f in cats:
                v = r.get(f)
                line.append(float(vocab[f].get(str(v), -1)) if v is not None else np.nan)
                ok = ok or v is not None
            else:
                v = _finite(r.get(f))
                line.append(np.nan if v is None else v)
                ok = ok or v is not None
        if not ok:
            continue
        X.append(line)
        Y.append(y)
    return np.asarray(X, dtype=float), np.asarray(Y)


def _pipeline(task: str, seed: int):
    from sklearn.impute import SimpleImputer
    from sklearn.linear_model import LogisticRegression, Ridge
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import StandardScaler

    if task == "regression":
        return Pipeline([
            ("impute", SimpleImputer(strategy="median")),
            ("scale", StandardScaler()),
            ("model", Ridge(alpha=1.0)),
        ])
    return Pipeline([
        ("impute", SimpleImputer(strategy="median")),
        ("scale", StandardScaler()),
        # sklearn >= 1.5 removed `multi_class`; LogisticRegression handles
        # multiclass natively via multinomial loss when classes > 2.
        ("model", LogisticRegression(max_iter=1000, random_state=seed, C=1.0)),
    ])


def _auc(y_true: np.ndarray, p: np.ndarray) -> float | None:
    from sklearn.metrics import roc_auc_score
    if len(set(y_true.tolist())) < 2:
        return None
    try:
        return round(float(roc_auc_score(y_true, p)), 4)
    except ValueError:
        return None


def _calibration(y_true: np.ndarray, p: np.ndarray, bins: int = 5) -> dict:
    buckets = []
    err = 0.0
    count = 0
    for i in range(bins):
        lo, hi = i / bins, (i + 1) / bins
        mask = (p >= lo) & (p < hi if i < bins - 1 else p <= hi)
        k = int(mask.sum())
        if not k:
            buckets.append({"bin": f"{lo:.1f}-{hi:.1f}", "n": 0, "predicted": None, "actual": None})
            continue
        pred = float(p[mask].mean())
        act = float(y_true[mask].mean())
        err += abs(pred - act) * k
        count += k
        buckets.append({"bin": f"{lo:.1f}-{hi:.1f}", "n": k,
                        "predicted": round(pred, 3), "actual": round(act, 3)})
    return {"bins": buckets, "expected_calibration_error": round(err / count, 4) if count else None}


def _expected_shortfall(returns: list[float], q: float = 0.2) -> float | None:
    if not returns:
        return None
    arr = np.sort(np.asarray(returns, dtype=float))
    k = max(1, int(math.ceil(len(arr) * q)))
    return round(float(arr[:k].mean()), 4)


def _bootstrap_ci(values: list[float], seed: int, draws: int = 500, alpha: float = 0.05) -> dict | None:
    if len(values) < 5:
        return None
    rng = np.random.default_rng(seed)
    arr = np.asarray(values, dtype=float)
    means = [float(rng.choice(arr, size=len(arr), replace=True).mean()) for _ in range(draws)]
    lo = float(np.quantile(means, alpha / 2))
    hi = float(np.quantile(means, 1 - alpha / 2))
    return {"mean": round(float(arr.mean()), 4), "ci_low": round(lo, 4), "ci_high": round(hi, 4)}


def _fit_eval(Xtr, ytr, Xte, yte, task: str, seed: int) -> dict:
    pipe = _pipeline(task, seed)
    try:
        pipe.fit(Xtr, ytr)
    except Exception as e:  # pragma: no cover - honest failure, never fabricated
        return {"status": "FIT_FAILED", "error": f"{type(e).__name__}: {e}"}
    if task == "regression":
        pred = pipe.predict(Xte)
        mae = float(np.mean(np.abs(pred - yte)))
        rmse = float(np.sqrt(np.mean((pred - yte) ** 2)))
        ss_res = float(np.sum((yte - pred) ** 2))
        ss_tot = float(np.sum((yte - yte.mean()) ** 2)) or 1.0
        return {
            "status": "OK", "task": "regression", "n_test": int(len(yte)),
            "mae": round(mae, 4), "rmse": round(rmse, 4),
            "r2": round(1 - ss_res / ss_tot, 4),
            "predictions_mean": round(float(pred.mean()), 4),
        }
    proba = pipe.predict_proba(Xte)
    classes = list(pipe.named_steps["model"].classes_)
    if len(classes) == 2:
        pos = classes.index(1) if 1 in classes else len(classes) - 1
        p = proba[:, pos]
        pred = (p >= 0.5).astype(int)
        from sklearn.metrics import brier_score_loss, log_loss
        metrics = {
            "status": "OK", "task": "classification", "n_test": int(len(yte)),
            "auc": _auc(yte, p),
            "brier": round(float(brier_score_loss(yte, p)), 4) if len(set(yte.tolist())) > 1 else None,
            "log_loss": round(float(log_loss(yte, p, labels=[0, 1])), 4) if len(set(yte.tolist())) > 1 else None,
            "accuracy": round(float((pred == yte).mean()), 4),
            "base_rate": round(float(yte.mean()), 4),
            "calibration": _calibration(yte, p),
        }
        return metrics
    pred = classes[np.argmax(proba, axis=1)]
    from sklearn.metrics import balanced_accuracy_score
    return {
        "status": "OK", "task": "multiclass", "n_test": int(len(yte)),
        "accuracy": round(float((pred == yte).mean()), 4),
        "balanced_accuracy": round(float(balanced_accuracy_score(yte, pred)), 4),
        "classes": [str(c) for c in classes],
        "base_rate_majority": round(float(np.bincount(yte.astype(int)).max() / max(1, len(yte))), 4),
    }


def _fold_eval(rows: list[dict], feature_names: list[str], label: str, cfg: dict) -> dict:
    """Expanding walk-forward using the dataset's dated folds, else holdout."""
    task = _TASK.get(label)
    if not task:
        raise EngineError("BAD_INPUT", f"unsupported label {label}")
    seed = int(cfg.get("seed", 42))
    purge_days = float(cfg.get("purge_days", 5))
    folds = int(cfg.get("folds", 5))

    dates = sorted({str(r["entry_at"])[:10] for r in rows if r.get("entry_at")})
    metrics: list[dict] = []
    used_folds: list[dict] = []
    if len(dates) >= folds + 1:
        size = max(1, len(dates) // (folds + 1))
        for k in range(1, folds + 1):
            cut = dates[size * k]
            train = [r for r in rows if str(r["entry_at"])[:10] < cut and r.get(label) is not None]
            # purge: a training trade must have closed at least purge_days before the cut
            def closed_before(r):
                try:
                    from datetime import datetime
                    ex = datetime.fromisoformat(str(r["exit_at"]).replace("Z", "+00:00"))
                    cu = datetime.fromisoformat(cut + "T00:00:00+00:00")
                    return (cu - ex).total_seconds() >= purge_days * 86400
                except (TypeError, ValueError):
                    return False
            train = [r for r in train if closed_before(r)]
            test = [r for r in rows if str(r["entry_at"])[:10] >= cut and r.get(label) is not None]
            if len(train) < 10 or len(test) < 3:
                continue
            Xtr, ytr = _xy(train, feature_names, label)
            Xte, yte = _xy(test, feature_names, label)
            if len(Xtr) < 10 or len(Xte) < 3:
                continue
            m = _fit_eval(Xtr, ytr, Xte, yte, task, seed)
            m["fold"] = k
            m["cut"] = cut
            metrics.append(m)
            used_folds.append({"fold": k, "cut": cut, "train": len(train), "test": len(test)})

    method = "WALK_FORWARD_PURGED"
    if not metrics:
        tr, va, te = split_rows({"rows_data": rows})
        # validate on validation+test combined only if both exist; else holdout
        holdout = va + te
        Xtr, ytr = _xy(tr, feature_names, label)
        Xte, yte = _xy(holdout, feature_names, label)
        if len(Xtr) < 10 or len(Xte) < 3:
            return {"status": "INSUFFICIENT_DATA", "label": label,
                    "detail": f"need >=10 training and >=3 out-of-sample rows with {label}; "
                              f"got {len(Xtr)}/{len(Xte)}"}
        m = _fit_eval(Xtr, ytr, Xte, yte, task, seed)
        m["fold"] = 1
        m["cut"] = "holdout"
        metrics.append(m)
        used_folds.append({"fold": 1, "cut": "holdout", "train": len(Xtr), "test": len(Xte)})
        method = "CHRONOLOGICAL_HOLDOUT"
        if len(rows) < 60:
            method = "CHRONOLOGICAL_HOLDOUT_LOW_SAMPLE"

    agg: dict = {"status": "OK", "label": label, "task": task,
                 "method": method, "folds": used_folds,
                 "fold_metrics": metrics, "seed": seed}
    if task == "regression":
        for k in ("mae", "rmse", "r2"):
            vals = [m.get(k) for m in metrics if m.get(k) is not None]
            if vals:
                agg[k] = round(float(np.mean(vals)), 4)
                agg[f"{k}_std"] = round(float(np.std(vals)), 4)
    else:
        for k in ("auc", "brier", "accuracy"):
            vals = [m.get(k) for m in metrics if m.get(k) is not None]
            if vals:
                agg[k] = round(float(np.mean(vals)), 4)
                agg[f"{k}_std"] = round(float(np.std(vals)), 4)
        eces = [m.get("calibration", {}).get("expected_calibration_error") for m in metrics
                if m.get("calibration")]
        eces = [e for e in eces if e is not None]
        if eces:
            agg["calibration_error"] = round(float(np.mean(eces)), 4)
    # Provenance: a model that never saw these rows cannot claim this result.
    agg["out_of_sample"] = True
    agg["n_training"] = sum(f["train"] for f in used_folds)
    agg["n_out_of_sample"] = sum(f["test"] for f in used_folds)
    return agg


def train_all(rows: list[dict], dataset_meta: dict, config: dict | None = None) -> dict:
    """Train and evaluate every research model that the data can support."""
    cfg = config or {}
    seed = int(cfg.get("seed", 42))
    min_rows = int(cfg.get("min_rows", 30))
    feature_names = dataset_meta.get("feature_names") or list(ENTRY_FEATURES.keys())
    n = len(rows)
    if n == 0:
        return {"status": "INSUFFICIENT_DATA", "rows": 0,
                "detail": "no usable trade experiences — nothing may be trained",
                "models": {}}

    results: dict[str, dict] = {}

    def add(model_id: str, spec: dict) -> None:
        spec["model_id"] = model_id
        spec["trained_at"] = None  # stamped by the caller (DB clock, auditable)
        results[model_id] = spec

    # ── A. Trade outcome: P(net positive), expected R, MAE, MFE, holding time
    outcome = {"kind": "TRADE_OUTCOME", "feature_set": "entry_snapshot"}
    for label in ("net_positive", "r_multiple", "mae", "mfe", "holding_hours"):
        sub = [r for r in rows if r.get(label) is not None]
        if len(sub) < min_rows:
            outcome[label] = {"status": "INSUFFICIENT_DATA",
                              "detail": f"{len(sub)} labelled rows < min_rows {min_rows}"}
            continue
        outcome[label] = _fold_eval(sub, feature_names, label, cfg)
    expects = [r.get("r_multiple") for r in rows if r.get("r_multiple") is not None]
    outcome["realized_expectancy_r"] = round(float(np.mean(expects)), 4) if expects else None
    outcome["expected_shortfall_r"] = _expected_shortfall(expects)
    outcome["expectancy_ci"] = _bootstrap_ci(expects, seed)
    outcome["n"] = n
    trained_labels = [k for k in ("net_positive", "r_multiple", "mae", "mfe", "holding_hours")
                      if isinstance(outcome.get(k), dict) and outcome[k].get("status") == "OK"]
    outcome["status"] = "OK" if trained_labels else "INSUFFICIENT_DATA"
    outcome["trained_labels"] = trained_labels
    add("OUTCOME", outcome)

    # ── B. Market regime model (entry snapshot → regime label)
    reg_rows = [r for r in rows if r.get("regime")]
    if len(reg_rows) >= min_rows and len({r["regime"] for r in reg_rows}) >= 2:
        add("REGIME", {"kind": "MARKET_REGIME", "feature_set": "entry_snapshot",
                       "classifier": _fold_eval(reg_rows, feature_names, "regime", cfg),
                       "n": len(reg_rows), "classes": sorted({r["regime"] for r in reg_rows})})
    else:
        add("REGIME", {"status": "INSUFFICIENT_DATA", "n": len(reg_rows),
                       "detail": f"need >= {min_rows} rows with >=2 regimes"})

    # ── C. Setup quality (context only — no strategy identity)
    setup_rows = [r for r in rows if r.get("net_positive") is not None]
    if len(setup_rows) >= min_rows:
        add("SETUP_QUALITY", {"kind": "SETUP_QUALITY", "feature_set": "context_only",
                              "excluded_features": ["strategy", "rr_planned", "risk_fraction_pct"],
                              "classifier": _fold_eval(setup_rows, SETUP_FEATURES, "net_positive", cfg),
                              "n": len(setup_rows)})
    else:
        add("SETUP_QUALITY", {"status": "INSUFFICIENT_DATA", "n": len(setup_rows)})

    # ── D. Stop-loss research: P(target before stop) + MAE distribution
    stop_rows = [r for r in rows if r.get("target_before_stop") is not None and r.get("mae") is not None]
    if len(stop_rows) >= min_rows:
        maes = sorted(abs(float(r["mae"])) for r in stop_rows if r.get("mae") is not None)
        q = lambda p: round(float(np.quantile(maes, p)), 4) if maes else None  # noqa: E731
        buckets: dict[str, dict] = {}
        for r in stop_rows:
            sd = _finite(r.get("stop_distance_atr"))
            key = "NO_ATR" if sd is None else ("TIGHT_<1ATR" if sd < 1 else "NORMAL_1-2ATR" if sd <= 2 else "WIDE_>2ATR")
            b = buckets.setdefault(key, {"n": 0, "wins": 0, "r_sum": 0.0, "mae_sum": 0.0})
            b["n"] += 1
            b["wins"] += int(r.get("net_positive") or 0)
            b["r_sum"] += float(r.get("r_multiple") or 0)
            b["mae_sum"] += abs(float(r.get("mae") or 0))
        for b in buckets.values():
            b["win_rate"] = round(b["wins"] / b["n"], 3) if b["n"] else None
            b["expectancy_r"] = round(b["r_sum"] / b["n"], 3) if b["n"] else None
            b["mean_abs_mae"] = round(b["mae_sum"] / b["n"], 3) if b["n"] else None
            del b["r_sum"], b["mae_sum"], b["wins"]
        add("STOP_LOSS", {"kind": "STOP_LOSS_RESEARCH", "feature_set": "entry_snapshot",
                          "classifier": _fold_eval(stop_rows, feature_names, "target_before_stop", cfg),
                          "mae_quantiles": {"p50": q(0.5), "p75": q(0.75), "p90": q(0.9), "p95": q(0.95)},
                          "stop_distance_buckets": buckets, "n": len(stop_rows),
                          "note": "protective stops remain owned by the deterministic risk engine; "
                                  "this model can only inform research, never widen a live stop"})
    else:
        add("STOP_LOSS", {"status": "INSUFFICIENT_DATA", "n": len(stop_rows)})

    # ── E. Exit optimization: descriptive comparison of realized exit approaches
    exits: dict[str, dict] = {}
    for r in rows:
        key = str(r.get("exit_reason") or "UNKNOWN").upper()
        e = exits.setdefault(key, {"n": 0, "r_sum": 0.0, "pnl_sum": 0.0, "capture": [], "hours": []})
        e["n"] += 1
        e["r_sum"] += float(r.get("r_multiple") or 0)
        e["pnl_sum"] += float(r.get("net_positive") or 0)
        mfe, rmult = _finite(r.get("mfe")), _finite(r.get("r_multiple"))
        if mfe and mfe > 0 and rmult is not None:
            e["capture"].append(max(-1.0, min(2.0, rmult / max(mfe, 1e-9))))
        if r.get("holding_hours") is not None:
            e["hours"].append(float(r["holding_hours"]))
    for e in exits.values():
        e["expectancy_r"] = round(e["r_sum"] / e["n"], 3) if e["n"] else None
        e["win_rate"] = round(e["pnl_sum"] / e["n"], 3) if e["n"] else None
        e["mean_mfe_capture_ratio"] = round(float(np.mean(e["capture"])), 3) if e["capture"] else None
        e["mean_holding_hours"] = round(float(np.mean(e["hours"])), 2) if e["hours"] else None
        del e["r_sum"], e["pnl_sum"], e["capture"], e["hours"]
    if n < min_rows:
        add("EXIT", {"status": "INSUFFICIENT_DATA", "n": n,
                     "detail": f"{n} rows < min_rows {min_rows}"})
    else:
        add("EXIT", {"kind": "EXIT_OPTIMIZATION", "feature_set": "outcome_by_exit_style",
                     "by_exit_reason": exits, "n": n,
                     "note": "descriptive only; a counterfactual exit rule must pass experiments.run "
                             "before it can be proposed"})

    # ── F. Position sizing research: bucketed risk exposure vs outcome
    size_buckets: dict[str, dict] = {}
    for r in rows:
        rf = _finite(r.get("risk_fraction_pct"))
        key = "UNKNOWN" if rf is None else ("<=0.25%" if rf <= 0.25 else "0.25-0.5%" if rf <= 0.5 else ">0.5%")
        b = size_buckets.setdefault(key, {"n": 0, "r": [], "wins": 0})
        b["n"] += 1
        if r.get("r_multiple") is not None:
            b["r"].append(float(r["r_multiple"]))
        b["wins"] += int(r.get("net_positive") or 0)
    for b in size_buckets.values():
        b["expectancy_r"] = round(float(np.mean(b["r"])), 3) if b["r"] else None
        b["expected_shortfall_r"] = _expected_shortfall(b["r"])
        b["win_rate"] = round(b["wins"] / b["n"], 3) if b["n"] else None
        del b["r"], b["wins"]
    if n < min_rows:
        add("SIZING", {"status": "INSUFFICIENT_DATA", "n": n,
                       "detail": f"{n} rows < min_rows {min_rows}"})
    else:
        add("SIZING", {"kind": "POSITION_SIZING_RESEARCH", "buckets": size_buckets, "n": n,
                       "note": "order quantity remains bounded by the deterministic risk engine; "
                               "this is research evidence only"})

    trained = [k for k, v in results.items() if v.get("status") != "INSUFFICIENT_DATA"]
    return {
        "status": "OK" if trained else "INSUFFICIENT_DATA",
        "rows": n, "seed": seed, "min_rows": min_rows,
        "models": results,
        "trained_models": trained,
        "skipped_models": [k for k in results if k not in trained],
        "dataset_fingerprint": dataset_meta.get("fingerprint"),
    }


def predict_outcome(rows: list[dict], context: dict, config: dict | None = None) -> dict:
    """Fit the outcome classifier on history and score ONE new context.

    Returns calibrated probability + expected R + a sample-size disclosure.
    Refuses (INSUFFICIENT_DATA) rather than guessing from a tiny sample.
    """
    cfg = config or {}
    min_rows = int(cfg.get("min_rows", 30))
    feature_names = cfg.get("feature_names") or list(ENTRY_FEATURES.keys())
    sub = [r for r in rows if r.get("net_positive") is not None]
    if len(sub) < min_rows:
        return {"status": "INSUFFICIENT_DATA", "n": len(sub), "min_rows": min_rows,
                "detail": "not enough labelled trades to score a new setup"}
    X, y = _xy(sub, feature_names, "net_positive")
    if len(set(y.tolist())) < 2:
        return {"status": "INSUFFICIENT_DATA", "detail": "outcomes are single-class in this sample"}
    pipe = _pipeline("classification", int(cfg.get("seed", 42)))
    pipe.fit(X, y)
    vocab = code_vocab(sub, feature_names)
    line = []
    for f in feature_names:
        v = context.get(f)
        if f in vocab:
            line.append(float(vocab[f].get(str(v), -1)) if v is not None else np.nan)
        else:
            line.append(np.nan if _finite(v) is None else _finite(v))
    p = float(pipe.predict_proba(np.asarray([line], dtype=float))[0][1])
    rs = [float(r["r_multiple"]) for r in sub if r.get("r_multiple") is not None]
    return {
        "status": "OK", "probability_net_positive": round(p, 4),
        "sample_size": len(sub),
        "realized_expectancy_r": round(float(np.mean(rs)), 4) if rs else None,
        "uncertainty": "in-sample fit for scoring only; predictive quality is the walk-forward metric",
        "limitations": f"fitted on {len(sub)} historical trades — not a guarantee",
    }
