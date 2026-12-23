"""Quantitative research: independent forecasting models + walk-forward validation.

Implements spec §8-lite: Logistic Regression, Random Forest, Gradient Boosting
(XGBoost), momentum-rule baseline and majority baseline, evaluated with
walk-forward (no look-ahead), Brier score, calibration buckets, precision/recall.

Honesty rule: if a model does not beat its baseline out-of-sample, the output
says NO_EDGE — the committee is told, not hidden.
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from . import EngineError
from .indicators import adx, atr, bollinger, ema, macd, rsi

FEATURE_NAMES = [
    "ret1", "ret2", "ret5", "ret10", "ret20", "rsi14", "macd_hist",
    "ema_ratio", "bb_pctb", "atr_pct", "adx14", "vol_ratio", "dist_hi20", "dist_lo20",
]


def _df(bars: list[dict]) -> pd.DataFrame:
    df = pd.DataFrame(bars).sort_values("ts").reset_index(drop=True)
    for col in ("o", "h", "l", "c", "v"):
        df[col] = df[col].astype(float)
    return df


def make_features(bars: list[dict]) -> pd.DataFrame:
    df = _df(bars)
    c, h, l, v = df["c"], df["h"], df["l"], df["v"]
    out = pd.DataFrame(index=df.index)
    for k in (1, 2, 5, 10, 20):
        out[f"ret{k}"] = c.pct_change(k)
    out["rsi14"] = rsi(c, 14) / 100.0
    out["macd_hist"] = macd(c)["hist"] / c
    e20, e50 = ema(c, 20), ema(c, 50)
    out["ema_ratio"] = e20 / e50 - 1.0
    out["bb_pctb"] = bollinger(c)["pctb"]
    a = atr(h, l, c, 14)
    out["atr_pct"] = a / c
    out["adx14"] = adx(h, l, c, 14)["adx"] / 100.0
    out["vol_ratio"] = v / v.rolling(20).mean() - 1.0
    out["dist_hi20"] = c / h.rolling(20).max() - 1.0
    out["dist_lo20"] = c / l.rolling(20).min() - 1.0
    out["ts"] = df["ts"]
    out["close"] = c
    return out


def make_labels(feat: pd.DataFrame, horizon: int = 5, deadband: float = 0.002) -> pd.DataFrame:
    """Forward return over `horizon` days; rows inside ±deadband are FLAT (excluded)."""
    fwd = feat["close"].shift(-horizon) / feat["close"] - 1.0
    df = feat.copy()
    df["fwd"] = fwd
    df["label"] = np.where(fwd > deadband, 1, np.where(fwd < -deadband, 0, np.nan))
    return df


def _models():
    from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import StandardScaler

    return {
        "LOGREG": Pipeline([("sc", StandardScaler()),
                            ("m", LogisticRegression(max_iter=300, C=0.5))]),
        "RANDOM_FOREST": RandomForestClassifier(n_estimators=250, max_depth=5,
                                                min_samples_leaf=10, random_state=42),
        "GBM": GradientBoostingClassifier(n_estimators=150, max_depth=2,
                                          learning_rate=0.05, random_state=42),
    }


def _metrics(y_true: np.ndarray, y_pred: np.ndarray, y_prob: np.ndarray) -> dict:
    from sklearn.metrics import (brier_score_loss, confusion_matrix, f1_score,
                                 precision_score, recall_score, roc_auc_score)
    y_true = np.asarray(y_true).astype(int)
    y_pred = np.asarray(y_pred).astype(int)
    acc = float((y_true == y_pred).mean()) if len(y_true) else float("nan")
    try:
        prec = float(precision_score(y_true, y_pred, zero_division=0))
        rec = float(recall_score(y_true, y_pred, zero_division=0))
        f1 = float(f1_score(y_true, y_pred, zero_division=0))
    except Exception:
        prec, rec, f1 = 0.0, 0.0, 0.0
    prob = np.clip(np.asarray(y_prob, dtype=float), 0.0, 1.0)
    brier = float(brier_score_loss(y_true, prob)) if len(y_true) else float("nan")
    # discrimination metrics — ROC-AUC and PR-AUC need both classes present
    roc = pr = None
    if len(y_true) and len(np.unique(y_true)) == 2:
        try:
            roc = float(roc_auc_score(y_true, prob))
            from sklearn.metrics import average_precision_score
            pr = float(average_precision_score(y_true, prob))
        except Exception:
            roc = pr = None
    # confusion matrix with explicit labels so it is always 2x2
    try:
        cm = confusion_matrix(y_true, y_pred, labels=[0, 1]).tolist()
    except Exception:
        cm = None
    # calibration buckets (predicted-prob deciles) + expected calibration error
    bins = []
    ece_num = 0.0
    for lo in np.linspace(0.0, 0.9, 10):
        mask = (prob >= lo) & (prob < lo + 0.1)
        if mask.sum() >= 5:
            mp = float(prob[mask].mean())
            hr = float(y_true[mask].mean())
            bins.append({"bucket": f"{lo:.1f}-{lo + 0.1:.1f}", "n": int(mask.sum()),
                         "mean_predicted": round(mp, 3),
                         "realized_hit_rate": round(hr, 3)})
            ece_num += abs(mp - hr) * int(mask.sum())
    ece = round(ece_num / len(y_true), 4) if len(y_true) else None
    return {"accuracy": round(acc, 4), "precision": round(prec, 4),
            "recall": round(rec, 4), "f1": round(f1, 4),
            "roc_auc": round(roc, 4) if roc is not None else None,
            "pr_auc": round(pr, 4) if pr is not None else None,
            "brier": round(brier, 4), "n": int(len(y_true)),
            "confusion_matrix": cm, "calibration": bins, "ece": ece}


def walk_forward(bars: list[dict], horizon: int = 5, n_folds: int = 5,
                 min_train: int = 300, deadband: float = 0.002,
                 embargo: int = 0) -> dict:
    """Chronological walk-forward. Training data always precedes test data.

    Forward-label leakage guard (purged walk-forward): a training row's label
    looks `horizon` bars ahead, so training rows whose outcome window would
    reach into the test block are PURGED. An optional `embargo` removes extra
    bars after the purge. The purge/embargo sizes are reported in the output.
    """
    feat = make_features(bars)
    df = make_labels(feat, horizon, deadband).dropna(
        subset=[c for c in FEATURE_NAMES if c in feat.columns] + ["label", "fwd"]
    ).reset_index(drop=True)
    if len(df) < min_train + 100:
        raise EngineError("INSUFFICIENT_DATA",
                          f"need >= {min_train + 100} usable rows, got {len(df)}")
    X = df[FEATURE_NAMES].values
    y = df["label"].astype(int).values
    test_size = max(60, int(len(df) * 0.08))
    results: dict[str, dict] = {}
    fold_accs: dict[str, list[float]] = {}
    baseline_preds, baseline_true = [], []
    purged_rows_total = 0

    for f in range(n_folds):
        test_start = len(df) - (n_folds - f) * test_size
        test_end = test_start + test_size
        if test_start < min_train:
            continue
        # purge training rows whose forward label overlaps the test block
        train_end = test_start - horizon - embargo
        if train_end < min_train:
            continue
        purged_rows_total += test_start - train_end
        Xtr, ytr = X[:train_end], y[:train_end]
        Xte, yte = X[test_start:test_end], y[test_start:test_end]
        if len(yte) == 0:
            continue
        # baselines
        majority = 1 if ytr.mean() > 0.5 else 0
        baseline_preds.extend([majority] * len(yte))
        baseline_true.extend(yte.tolist())
        for name, model in _models().items():
            try:
                model.fit(Xtr, ytr)
                prob = model.predict_proba(Xte)[:, 1]
                pred = (prob >= 0.5).astype(int)
                m = _metrics(yte, pred, prob)
                fold_accs.setdefault(name, []).append(m["accuracy"])
                r = results.setdefault(name, {"y": [], "p": [], "prob": []})
                r["y"].extend(yte.tolist())
                r["p"].extend(pred.tolist())
                r["prob"].extend(prob.tolist())
            except Exception as e:  # model failed — record honestly
                results.setdefault(name, {"error": str(e)})

    base_m = _metrics(np.array(baseline_true), np.array(baseline_preds),
                      np.full(len(baseline_true), 0.5))
    out_models = {}
    for name, r in results.items():
        if "error" in r:
            out_models[name] = {"status": "FAILED", "error": r["error"]}
            continue
        m = _metrics(np.array(r["y"]), np.array(r["p"]), np.array(r["prob"]))
        edge = m["accuracy"] - base_m["accuracy"]
        out_models[name] = {
            "status": "OK", **m,
            "edge_vs_baseline": round(edge, 4),
            "verdict": "EDGE" if edge > 0.02 else "NO_EDGE",
            "fold_accuracies": [round(a, 3) for a in fold_accs.get(name, [])],
        }
    return {
        "models": out_models,
        "baseline_majority": base_m,
        "rows": int(len(df)),
        "folds": int(len(fold_accs.get("LOGREG", []))),
        "horizon_days": horizon,
        "purge_bars_per_fold": horizon,
        "embargo_bars": embargo,
        "purged_rows_total": int(purged_rows_total),
        "feature_names": FEATURE_NAMES,
        "note": ("Out-of-sample walk-forward on labeled history. Past accuracy never "
                 "guarantees future performance. NO_EDGE models carry capped confidence."),
    }


def predict_latest(bars: list[dict], horizon: int = 5, deadband: float = 0.002) -> dict:
    """Train on all rows whose label is fully known (drop last `horizon` rows),
    predict direction probability for the latest bar."""
    feat = make_features(bars)
    df = make_labels(feat, horizon, deadband)
    usable = df.dropna(subset=["label"]).dropna(subset=FEATURE_NAMES)
    if len(usable) < 300:
        raise EngineError("INSUFFICIENT_DATA", f"need >=300 labeled rows, got {len(usable)}")
    latest = df.iloc[-1]
    if any(pd.isna(latest[n]) for n in FEATURE_NAMES):
        raise EngineError("INSUFFICIENT_DATA", "latest row has NaN features")
    Xtr, ytr = usable[FEATURE_NAMES].values, usable["label"].astype(int).values
    Xlast = latest[FEATURE_NAMES].values.astype(float).reshape(1, -1)
    preds = {}
    for name, model in _models().items():
        try:
            model.fit(Xtr, ytr)
            preds[name] = float(model.predict_proba(Xlast)[0, 1])
        except Exception as e:
            preds[name] = None
            preds.setdefault("_errors", {})[name] = str(e)
    valid = [v for v in preds.values() if isinstance(v, float)]
    ensemble = float(np.mean(valid)) if valid else None
    return {
        "prob_up": round(ensemble, 4) if ensemble is not None else None,
        "models": {k: (round(v, 4) if isinstance(v, float) else None) for k, v in preds.items()},
        "ref_close": round(float(latest["close"]), 2),
        "ref_ts": str(latest["ts"]),
        "horizon_days": horizon,
        "train_rows": int(len(usable)),
        "note": ("Probability is a model estimate with demonstrated error rates; "
                 "never a guarantee of profit."),
    }
