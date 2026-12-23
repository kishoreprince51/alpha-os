"""Tests for alpha_strategy_intelligence — features, validation, models, meta, regime."""
import math

import numpy as np
import pandas as pd
import pytest

from alpha_strategy_intelligence import features, meta_labeling, models, regime, registry, validation


def _bars(n=200, seed=7, drift=0.0004):
    rng = np.random.default_rng(seed)
    price = 100.0
    ts0 = 1_700_000_000_000
    bars = []
    for i in range(n):
        ret = rng.normal(drift, 0.012)
        o = price
        c = price * (1 + ret)
        h = max(o, c) * (1 + abs(rng.normal(0, 0.004)))
        l = min(o, c) * (1 - abs(rng.normal(0, 0.004)))
        bars.append({"ts": ts0 + i * 86400000, "o": o, "h": h, "l": l, "c": c,
                     "v": float(rng.integers(80_000, 200_000))})
        price = c
    return bars


def test_features_have_columns_and_no_lookahead():
    bars = _bars(120)
    df1 = features.build_technical_features(bars)
    bars2 = [dict(b) for b in bars]
    bars2[-1]["c"] = bars2[-1]["c"] * 10  # change the future
    df2 = features.build_technical_features(bars2)
    # every row except possibly the last must be identical (trailing windows)
    cols = [c for c in features.TECHNICAL_FEATURES if c in df1.columns]
    a = df1[cols].iloc[:-1].fillna(-999).to_numpy()
    b = df2[cols].iloc[:-1].fillna(-999).to_numpy()
    assert np.allclose(a, b)


def test_dataset_from_bars_and_context():
    bars = _bars(120)
    ctx = [{"iv": 0.18, "pcr": 1.1} for _ in bars]
    ds = features.dataset_from_bars(bars, ctx)
    assert ds["rows"] > 0
    assert "rsi_14" in ds["feature_names"]
    assert "iv" in ds["feature_names"]


def test_purged_walk_forward_respects_time_and_embargo():
    times = [1_700_000_000 + i * 86400 for i in range(60)]
    folds = list(validation.purged_walk_forward(times, n_folds=4, embargo=86400))
    assert folds
    for tr, te in folds:
        assert max(times[i] for i in tr) < min(times[i] for i in te)
        assert min(times[i] for i in te) - max(times[i] for i in tr) >= 86400


def test_available_models_reports_optional_dependencies():
    avail = models.available_models()
    assert avail["logistic_regression"] == "AVAILABLE"
    assert avail["random_forest"] == "AVAILABLE"
    assert set(avail) >= {"xgboost", "lightgbm", "catboost"}


def test_benchmark_runs_and_returns_evidence():
    bars = _bars(300)
    df = features.build_technical_features(bars)
    df = df.dropna().reset_index(drop=True)
    df["label"] = (df["ret_1"].shift(-1) > 0).astype(int)
    df = df.dropna(subset=["label"]).reset_index(drop=True)
    ds = {"data": df, "feature_names": [c for c in features.TECHNICAL_FEATURES if c in df.columns]}
    res = models.benchmark(ds, "label", {"min_rows": 50, "folds": 3})
    assert res["status"] == "OK"
    assert res["models"]["logistic_regression"]["status"] == "OK"
    assert "rule_baseline" in res["models"]


def test_meta_label_signal_barriers():
    bars = _bars(80)
    idx = 40
    entry = bars[idx]["c"]
    lab = meta_labeling.meta_label_signal(bars, idx, "long", horizon=5, vol_mult=1.0, cost_bps=0)
    assert lab["status"] == "OK"
    assert lab["label"] in (0, 1)
    # craft a clear upper-barrier hit
    crafted = [{"ts": i, "o": 100, "h": 100, "l": 100, "c": 100, "v": 1} for i in range(30)]
    crafted[-1] = {"ts": 29, "o": 100, "h": 101, "l": 100, "c": 101, "v": 1}
    res = meta_labeling.meta_label_signal(crafted, 20, "long", horizon=15,
                                          vol_mult=0.001, success_r=0.5)
    assert res["status"] == "OK"
    assert res["label"] == 1
    assert res["barrier_hit"] == "UPPER"


def test_meta_dataset_and_model_insufficient():
    bars = _bars(120)
    signals = [{"ts": bars[i]["ts"], "idx": i, "side": "long"} for i in range(30, 110, 5)]
    ds = meta_labeling.build_meta_dataset(signals, bars, config={"horizon": 3, "cost_bps": 5})
    assert ds["status"] == "OK"
    assert ds["rows"] > 0
    out = meta_labeling.train_meta_model(ds, ["idx", "entry", "risk"], {"min_rows": 100000})
    assert out["status"] == "INSUFFICIENT_DATA"


def test_regime_detection_methods_and_minimum_sample():
    bars = _bars(300)
    res = regime.detect(bars, method="vol_state", min_rows=60)
    assert res["status"] == "OK"
    assert res["latest_regime"] in ("BULL_TREND", "BEAR_TREND", "RANGE_BOUND", "HIGH_VOLATILITY")
    for m in ("kmeans", "gmm"):
        r = regime.detect(bars, method=m, min_rows=60)
        assert r["status"] == "OK"
    hmm = regime.detect(bars, method="hmm", min_rows=60)
    assert hmm["status"] in ("OK", "OPTIONAL_DEPENDENCY_MISSING")
    small = regime.detect(_bars(10), method="vol_state", min_rows=60)
    assert small["status"] == "INSUFFICIENT_DATA"


def test_regime_performance_requires_min_sample():
    bars = _bars(300)
    reg = regime.detect(bars, method="vol_state", min_rows=60)
    trades = [{"ts": bars[120]["ts"], "family": "TREND_FOLLOWING", "r_multiple": 1.0},
              {"ts": bars[130]["ts"], "family": "TREND_FOLLOWING", "r_multiple": -1.0}]
    out = regime.strategy_regime_performance(trades, reg["data"], min_sample=20)
    cell = next(iter(out["performance"]["TREND_FOLLOWING"].values()))
    assert cell["published"] is False
    assert "min_sample" in cell["reason"]


def test_model_entry_and_no_auto_promotion():
    e = registry.model_entry(
        model_family="logistic_regression", dataset_fingerprint="fp123",
        feature_schema=["a", "b"], target="net_positive",
        train_period=("2020-01-01", "2022-12-31"),
        validation_period=("2023-01-01", "2023-12-31"),
        hyperparameters={"C": 1.0}, metrics={"auc": 0.62}, seed=42,
    )
    assert e["approval_status"] == "EXPERIMENTAL"
    assert e["automatic_promotion"] is False
    assert e["requires_human_approval"] is True
    assert e["model_id"].startswith("MODEL-")
    gate = registry.assess_challenger({"evaluation": {"out_of_sample": True}}, None)
    assert gate["automatic_promotion"] is False
    assert gate["requires_owner_approval"] is True
