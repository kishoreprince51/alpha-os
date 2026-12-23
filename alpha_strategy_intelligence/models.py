"""Baseline and optional supervised model benchmark.

Simple, low-variance models come first (logistic regression / ridge). More
complex models (Random Forest, Extra Trees, XGBoost) are evaluated by the same
chronological walk-forward and only offered as challengers. LightGBM / CatBoost
are optional: when missing they are reported as OPTIONAL_DEPENDENCY_MISSING,
never faked.

The module returns evidence only. It never promotes, writes to a DB, or
places orders.
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np

from .validation import purged_walk_forward


def available_models() -> dict[str, str]:
    """Return model_name -> 'AVAILABLE' | 'OPTIONAL_DEPENDENCY_MISSING'."""
    import importlib.util

    out = {"logistic_regression": "AVAILABLE", "linear_regression": "AVAILABLE",
           "random_forest": "AVAILABLE", "extra_trees": "AVAILABLE"}
    for name, mod in (("xgboost", "xgboost"), ("lightgbm", "lightgbm"), ("catboost", "catboost")):
        out[name] = "AVAILABLE" if importlib.util.find_spec(mod) else "OPTIONAL_DEPENDENCY_MISSING"
    return out


def _make_model(name: str, seed: int, task: str):
    from sklearn.ensemble import ExtraTreesClassifier, RandomForestClassifier
    from sklearn.linear_model import LinearRegression, LogisticRegression, Ridge
    from sklearn.impute import SimpleImputer
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import StandardScaler

    if task == "regression":
        if name == "linear_regression":
            return Pipeline([("impute", SimpleImputer(strategy="median")),
                             ("model", LinearRegression())])
        return Pipeline([("impute", SimpleImputer(strategy="median")),
                         ("scale", StandardScaler()), ("model", Ridge(alpha=1.0))])
    if name == "logistic_regression":
        return Pipeline([("impute", SimpleImputer(strategy="median")),
                         ("scale", StandardScaler()),
                         ("model", LogisticRegression(max_iter=1000, random_state=seed))])
    if name == "random_forest":
        return Pipeline([("impute", SimpleImputer(strategy="median")),
                         ("model", RandomForestClassifier(n_estimators=200, max_depth=5,
                                                          random_state=seed, n_jobs=-1))])
    if name == "extra_trees":
        return Pipeline([("impute", SimpleImputer(strategy="median")),
                         ("model", ExtraTreesClassifier(n_estimators=200, max_depth=5,
                                                        random_state=seed, n_jobs=-1))])
    if name == "xgboost":
        from xgboost import XGBClassifier
        return Pipeline([("impute", SimpleImputer(strategy="median")),
                         ("model", XGBClassifier(n_estimators=200, max_depth=4,
                                                 learning_rate=0.05, eval_metric="logloss",
                                                 random_state=seed, verbosity=0))])
    if name == "lightgbm":
        from lightgbm import LGBMClassifier
        return Pipeline([("impute", SimpleImputer(strategy="median")),
                         ("model", LGBMClassifier(n_estimators=200, max_depth=5,
                                                  random_state=seed, verbose=-1))])
    if name == "catboost":
        from catboost import CatBoostClassifier
        return Pipeline([("impute", SimpleImputer(strategy="median")),
                         ("model", CatBoostClassifier(iterations=200, depth=4,
                                                      random_seed=seed, verbose=False))])
    raise ValueError(f"unknown model {name}")


def _metrics(y_true: np.ndarray, p: np.ndarray) -> dict:
    from sklearn.metrics import accuracy_score, brier_score_loss, roc_auc_score
    out: dict[str, Any] = {"n": int(len(y_true))}
    if len(set(y_true.tolist())) > 1:
        out["auc"] = round(float(roc_auc_score(y_true, p)), 4)
    out["accuracy"] = round(float(accuracy_score(y_true, (p >= 0.5).astype(int))), 4)
    out["base_rate"] = round(float(y_true.mean()), 4) if len(y_true) else None
    try:
        out["brier"] = round(float(brier_score_loss(y_true, p)), 4)
    except ValueError:
        out["brier"] = None
    return out


def _fit_score(Xtr, ytr, Xte, yte, model_name: str, seed: int) -> dict:
    try:
        pipe = _make_model(model_name, seed, "classification")
        pipe.fit(Xtr, ytr)
        proba = pipe.predict_proba(Xte)
        classes = list(pipe.named_steps["model"].classes_)
        pos = classes.index(1) if 1 in classes else len(classes) - 1
        return _metrics(yte, proba[:, pos])
    except Exception as e:  # honest failure, never fabricated
        return {"status": "FIT_FAILED", "error": f"{type(e).__name__}: {e}"}


def rule_baseline(feature_series: np.ndarray, y: np.ndarray | None = None) -> dict:
    """Trivial rule baseline: predict positive when a single indicator > median.
    Used only as a reference floor for trained models."""
    if len(feature_series) == 0:
        return {"status": "NO_DATA"}
    thr = float(np.nanmedian(feature_series))
    pred = (feature_series > thr).astype(int)
    if y is None:
        return {"rule": f"feature > {thr:.4f}", "signal_rate": round(float(pred.mean()), 4)}
    return {"rule": f"feature > {thr:.4f}", "signal_rate": round(float(pred.mean()), 4),
            "accuracy": round(float((pred == y).mean()), 4)}


def benchmark(dataset: dict, label: str, config: dict | None = None) -> dict:
    """Chronological walk-forward benchmark of baseline models.

    dataset: {data: pandas.DataFrame with feature columns + label + time column}
    """
    cfg = config or {}
    df = dataset.get("data")
    if df is None or len(df) == 0:
        return {"status": "INSUFFICIENT_DATA", "detail": "empty dataset"}
    feature_cols = dataset.get("feature_names") or [c for c in df.columns
                                                     if c not in ("ts", "label", label)]
    feature_cols = [c for c in feature_cols if c in df.columns]
    if label not in df.columns:
        return {"status": "INSUFFICIENT_DATA", "detail": f"label {label} not in dataset"}
    sub = df.dropna(subset=[label]).reset_index(drop=True)
    if len(sub) < int(cfg.get("min_rows", 60)):
        return {"status": "INSUFFICIENT_DATA",
                "detail": f"{len(sub)} rows < min_rows {cfg.get('min_rows', 60)}"}
    y = sub[label].astype(int).to_numpy()
    X = sub[feature_cols].astype(float).to_numpy()
    times = sub["ts"].tolist() if "ts" in sub.columns else list(range(len(sub)))
    seed = int(cfg.get("seed", 42))
    models = cfg.get("models") or [m for m, s in available_models().items()
                                   if s == "AVAILABLE" and m in
                                   ("logistic_regression", "random_forest", "extra_trees", "xgboost")]
    results: dict[str, dict] = {}
    for m in models:
        fold_metrics: list[dict] = []
        for tr, te in purged_walk_forward(times, n_folds=int(cfg.get("folds", 4)),
                                          embargo=float(cfg.get("embargo", 0)),
                                          mode=cfg.get("mode", "expanding")):
            if len(set(y[tr].tolist())) < 2:
                continue
            mm = _fit_score(X[tr], y[tr], X[te], y[te], m, seed)
            if mm.get("status") == "FIT_FAILED":
                fold_metrics = [mm]
                break
            fold_metrics.append(mm)
        ok = [f for f in fold_metrics if "auc" in f or "accuracy" in f]
        if not ok:
            results[m] = {"status": "NO_VALID_FOLDS", "folds": len(fold_metrics)}
            continue
        results[m] = {
            "status": "OK",
            "folds": len(ok),
            "auc_mean": round(float(np.mean([f["auc"] for f in ok if "auc" in f])), 4) if any("auc" in f for f in ok) else None,
            "accuracy_mean": round(float(np.mean([f["accuracy"] for f in ok])), 4),
            "accuracy_std": round(float(np.std([f["accuracy"] for f in ok])), 4),
            "brier_mean": round(float(np.mean([f["brier"] for f in ok if f.get("brier") is not None])), 4) if any(f.get("brier") is not None for f in ok) else None,
            "fold_metrics": ok,
        }
    results["rule_baseline"] = rule_baseline(
        sub[feature_cols[0]].astype(float).to_numpy(), y) if feature_cols else {"status": "NO_FEATURES"}
    return {
        "status": "OK", "label": label, "rows": len(sub), "feature_names": feature_cols,
        "models": results, "seed": seed, "validation": "purged_walk_forward",
        "note": "evidence only; does not promote any model or place orders",
    }
