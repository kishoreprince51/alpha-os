"""Strategy meta-labelling.

Evaluates historical signals produced by rule-based strategies. Labels use a
volatility-aware triple barrier (upper = target, lower = stop, horizontal =
fixed horizon) and subtract transaction costs. The trained meta-model can
FILTER or RANK signals; it cannot change risk limits or authorize orders.
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd


def _bar_vol(close: np.ndarray, idx: int, window: int = 20) -> float:
    """Point-in-time annualised-equivalent per-bar volatility from past returns."""
    lo = max(1, idx - window + 1)
    rets = np.diff(np.log(close[lo - 1: idx + 1])) if idx >= 1 else np.array([])
    if len(rets) < 2:
        return 0.01
    v = float(np.std(rets))
    return v if v > 0 else 0.01


def meta_label_signal(bars: list[dict], signal_idx: int, side: str,
                      horizon: int, vol_mult: float = 1.0,
                      cost_bps: float = 0.0, success_r: float = 1.0) -> dict:
    """Label one signal. side: 'long' | 'short'.

    Upper barrier = entry + success_r * risk; lower = entry - risk, where risk
    = vol_mult * point-in-time per-bar volatility * entry price. Returns label 1
    when the upper barrier is touched before the lower within `horizon` bars
    (net of `cost_bps` one-way cost), else 0. If horizon ends first, label is
    based on the net return sign relative to the risk unit (0 = failure).
    """
    if signal_idx < 0 or signal_idx >= len(bars) - 1:
        return {"status": "INVALID_INDEX"}
    close = np.asarray([float(b["c"]) for b in bars], dtype=float)
    entry = close[signal_idx]
    vol = _bar_vol(close, signal_idx)
    risk = vol_mult * vol * entry
    if risk <= 0 or not np.isfinite(risk):
        return {"status": "BAD_VOL"}
    sign = 1.0 if side.lower() in ("long", "buy", "ce") else -1.0
    upper = entry + sign * success_r * risk
    lower = entry - sign * risk
    cost = cost_bps / 10000.0 * entry
    end = min(len(bars) - 1, signal_idx + horizon)
    outcome = 0
    hit = "TIMEOUT"
    for j in range(signal_idx + 1, end + 1):
        hi, lo = float(bars[j]["h"]), float(bars[j]["l"])
        if sign > 0:
            hit_upper = hi >= upper + cost
            hit_lower = lo <= lower - cost
        else:
            hit_upper = lo <= upper - cost
            hit_lower = hi >= lower + cost
        if hit_upper and hit_lower:
            outcome = 0
            hit = "BOTH_AMBIGUOUS_FAIL"
            break
        if hit_upper:
            outcome = 1
            hit = "UPPER"
            break
        if hit_lower:
            outcome = 0
            hit = "LOWER"
            break
    if hit == "TIMEOUT":
        final = close[end]
        net = sign * (final - entry) - cost
        outcome = 1 if net >= success_r * risk else 0
    return {"status": "OK", "label": outcome, "barrier_hit": hit,
            "entry": entry, "risk": risk, "upper": upper, "lower": lower,
            "horizon": horizon, "vol": vol, "cost_bps": cost_bps}


def build_meta_dataset(signals: list[dict], bars: list[dict], feature_cols: list[str] | None = None,
                       config: dict | None = None) -> dict:
    """Collect features + forward outcome for each historical signal.

    signals: [{ts, idx (optional), side, ...}]
    Features are taken from the bar at or before the signal timestamp only.
    """
    cfg = config or {}
    horizon = int(cfg.get("horizon", 5))
    vol_mult = float(cfg.get("vol_mult", 1.0))
    cost_bps = float(cfg.get("cost_bps", 10))
    success_r = float(cfg.get("success_r", 1.0))
    bars_df = pd.DataFrame(bars).sort_values("ts").reset_index(drop=True)
    ts_list = bars_df["ts"].tolist()
    rows = []
    for sig in signals:
        idx = sig.get("idx")
        if idx is None:
            ts = sig.get("ts")
            idx = int(np.searchsorted(ts_list, ts, side="right")) - 1
        if idx is None or idx < 0 or idx >= len(bars_df) - 1:
            continue
        side = sig.get("side", "long")
        lab = meta_label_signal(bars, idx, side, horizon, vol_mult, cost_bps, success_r)
        if lab.get("status") != "OK":
            continue
        row = {
            "ts": bars_df.iloc[idx]["ts"], "idx": idx, "side": side,
            "entry": lab["entry"], "stop": lab["lower"],
            "target": lab["upper"], "label": lab["label"],
            "barrier_hit": lab["barrier_hit"], "risk": lab["risk"],
        }
        for k, v in sig.items():
            if k not in ("ts", "idx"):
                row[k] = v
        rows.append(row)
    df = pd.DataFrame(rows)
    return {"status": "OK" if len(df) else "NO_SIGNALS", "rows": len(df),
            "data": df, "horizon": horizon, "vol_mult": vol_mult,
            "cost_bps": cost_bps, "note": "point-in-time labels; costs subtracted"}


def train_meta_model(meta_dataset: dict, feature_cols: list[str], config: dict | None = None) -> dict:
    """Train a classifier that estimates P(signal succeeds).

    Returns calibrated evidence only; cannot change risk limits or place orders.
    """
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.impute import SimpleImputer
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import StandardScaler

    from .validation import purged_walk_forward

    df = meta_dataset.get("data")
    if df is None or len(df) < int((config or {}).get("min_rows", 40)):
        return {"status": "INSUFFICIENT_DATA",
                "detail": "not enough labelled signals"}
    df = df.dropna(subset=["label"]).reset_index(drop=True)
    y = df["label"].astype(int).to_numpy()
    if len(set(y.tolist())) < 2:
        return {"status": "SINGLE_CLASS", "detail": "all labels identical"}
    cols = [c for c in feature_cols if c in df.columns]
    X = df[cols].astype(float).to_numpy()
    times = df["ts"].tolist()
    out = {}
    for name, factory in (
        ("logistic_regression", lambda: Pipeline([("i", SimpleImputer(strategy="median")),
                                                  ("s", StandardScaler()),
                                                  ("m", LogisticRegression(max_iter=1000, random_state=42))])),
        ("random_forest", lambda: Pipeline([("i", SimpleImputer(strategy="median")),
                                            ("m", RandomForestClassifier(n_estimators=200, max_depth=5,
                                                                         random_state=42, n_jobs=-1))])),
    ):
        accs, aucs = [], []
        for tr, te in purged_walk_forward(times, n_folds=4):
            if len(set(y[tr].tolist())) < 2:
                continue
            pipe = factory()
            pipe.fit(X[tr], y[tr])
            proba = pipe.predict_proba(X[te])[:, 1]
            accs.append(float(((proba >= 0.5).astype(int) == y[te]).mean()))
            if len(set(y[te].tolist())) > 1:
                from sklearn.metrics import roc_auc_score
                aucs.append(float(roc_auc_score(y[te], proba)))
        out[name] = {"accuracy_mean": round(float(np.mean(accs)), 4) if accs else None,
                     "auc_mean": round(float(np.mean(aucs)), 4) if aucs else None,
                     "folds": len(accs)}
    return {"status": "OK", "rows": len(df), "models": out,
            "role": "filter_rank_only",
            "restrictions": "cannot alter risk limits, position size or authorize orders"}
