"""Market-regime detection with minimum-sample discipline.

Methods: statistical volatility state (always available), K-Means, Gaussian
Mixture. Hidden Markov Models are optional (reported missing if hmmlearn is not
installed — never faked).
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd


def _features(bars: list[dict]) -> pd.DataFrame:
    df = pd.DataFrame(bars).sort_values("ts").reset_index(drop=True)
    c = df["c"].astype(float)
    r = c.pct_change()
    out = pd.DataFrame({"ts": df["ts"]})
    out["ret_20"] = c.pct_change(20)
    out["vol_20"] = r.rolling(20).std() * np.sqrt(252)
    return out.dropna().reset_index(drop=True)


def _label_state(ret: float, vol: float, vol_hi: float) -> str:
    if vol >= vol_hi:
        return "HIGH_VOLATILITY"
    if ret > 0.05:
        return "BULL_TREND"
    if ret < -0.05:
        return "BEAR_TREND"
    return "RANGE_BOUND"


def detect(bars: list[dict], method: str = "vol_state", n_states: int = 3,
           min_rows: int = 60) -> dict:
    feats = _features(bars)
    if len(feats) < min_rows:
        return {"status": "INSUFFICIENT_DATA",
                "detail": f"{len(feats)} rows < {min_rows}", "method": method}
    x = feats[["ret_20", "vol_20"]].to_numpy(dtype=float)
    method = method.lower()
    if method == "vol_state":
        vol_hi = float(np.nanquantile(x[:, 1], 0.75))
        labels = [_label_state(float(r), float(v), vol_hi) for r, v in x]
    elif method == "kmeans":
        from sklearn.cluster import KMeans
        km = KMeans(n_clusters=n_states, random_state=42, n_init=10).fit(x)
        labels = [f"STATE_{i}" for i in km.labels_]
    elif method == "gmm":
        from sklearn.mixture import GaussianMixture
        gm = GaussianMixture(n_components=n_states, random_state=42).fit(x)
        labels = [f"STATE_{i}" for i in gm.predict(x)]
    elif method == "hmm":
        try:
            from hmmlearn.hmm import GaussianHMM
            m = GaussianHMM(n_components=n_states, covariance_type="diag", n_iter=200,
                            random_state=42).fit(x)
            labels = [f"STATE_{i}" for i in m.predict(x)]
        except Exception:
            return {"status": "OPTIONAL_DEPENDENCY_MISSING",
                    "detail": "hmmlearn not installed", "method": "hmm"}
    else:
        return {"status": "BAD_INPUT", "detail": f"unknown method {method}"}
    feats = feats.assign(regime=labels)
    counts = feats["regime"].value_counts().to_dict()
    latest = str(feats.iloc[-1]["regime"])
    return {"status": "OK", "method": method, "rows": len(feats),
            "regime_counts": {str(k): int(v) for k, v in counts.items()},
            "regime_share": {str(k): round(v / len(feats), 4) for k, v in counts.items()},
            "latest_regime": latest, "data": feats, "min_rows": min_rows}


def strategy_regime_performance(trades: list[dict], regimes: pd.DataFrame,
                                min_sample: int = 20) -> dict:
    """Map realized trades to regimes and compare strategy-family performance.
    Trades without a regime or with too few samples are reported, not concluded."""
    if regimes is None or "regime" not in regimes.columns:
        return {"status": "INSUFFICIENT_DATA", "detail": "no regime series"}
    reg = regimes[["ts", "regime"]].copy()
    reg["ts_num"] = pd.to_numeric(reg["ts"], errors="coerce")
    out: dict[str, dict] = {}
    for t in trades:
        fam = str(t.get("family") or "UNKNOWN")
        ts = t.get("ts")
        if ts is None:
            continue
        try:
            idx = int(np.searchsorted(reg["ts_num"].to_numpy(), float(ts), side="right")) - 1
        except (TypeError, ValueError):
            continue
        if idx < 0:
            continue
        regime = str(reg.iloc[idx]["regime"])
        b = out.setdefault(fam, {}).setdefault(regime, {"n": 0, "r_sum": 0.0})
        b["n"] += 1
        b["r_sum"] += float(t.get("r_multiple") or 0.0)
    result = {}
    for fam, by_reg in out.items():
        result[fam] = {}
        for regime, b in by_reg.items():
            published = b["n"] >= min_sample
            result[fam][regime] = {
                "n": b["n"],
                "expectancy_r": round(b["r_sum"] / b["n"], 4) if b["n"] else None,
                "published": published,
                "reason": None if published else f"n={b['n']} < min_sample={min_sample}",
            }
    return {"status": "OK", "min_sample": min_sample, "performance": result,
            "note": "descriptive research only; no strategy change"}
