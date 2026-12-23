"""Tests for alpha_indicator_intelligence — catalog metadata, validation battery."""
import numpy as np
import pandas as pd

from alpha_indicator_intelligence.catalog import build_catalog, sma, rsi
from alpha_indicator_intelligence.validate import validate_indicator, validate_catalog


def _df(n=120):
    c = np.linspace(100.0, 180.0, n)
    return pd.DataFrame({"ts": np.arange(n), "o": c, "h": c * 1.01, "l": c * 0.99, "c": c,
                         "v": np.full(n, 1000.0)})


def test_catalog_has_required_metadata():
    cat = build_catalog()
    assert len(cat.all()) >= 8
    for s in cat.all():
        for f in ("indicator_id", "name", "source", "license", "category", "description",
                  "params", "outputs", "warmup", "timeframes", "dependencies",
                  "validation_status"):
            assert f in s
        assert callable(s["compute"])


def test_all_builtins_pass_validation():
    cat = build_catalog()
    res = validate_catalog(cat)
    assert res["status"] == "PASS", res["indicators"]
    for iid, r in res["indicators"].items():
        assert r["status"] == "PASS", (iid, r["failures"])
        assert r["total"] == 8


def test_sma_values_and_alignment():
    df = pd.DataFrame({"c": [1.0, 2, 3, 4, 5]})
    out = sma(df, {"window": 3})
    assert len(out) == len(df) and out.index.equals(df.index)
    assert np.isnan(out.iloc[0]) and np.isnan(out.iloc[1])
    assert list(out.iloc[2:]) == [2.0, 3.0, 4.0]


def test_rsi_bounded_and_flat_handled():
    df = _df()
    out = rsi(df, {"window": 14})
    vals = out.dropna()
    assert (vals >= 0).all() and (vals <= 100).all()
    flat = pd.DataFrame({"c": np.full(30, 100.0)})
    flat_rsi = rsi(flat, {"window": 14})
    assert len(flat_rsi) == 30  # no crash


def test_output_alignment_with_missing_values():
    df = _df()
    df.loc[10:14, "c"] = np.nan
    cat = build_catalog()
    for iid in ("SMA", "EMA", "RSI", "ATR"):
        out = cat.get(iid)["compute"](df, cat.get(iid)["params"])
        assert len(out) == len(df) and out.index.equals(df.index)


def test_short_history_and_extreme_values():
    cat = build_catalog()
    short = pd.DataFrame({"c": [100.0, 101.0], "h": [101.0, 102.0], "l": [99.0, 100.0], "v": [1.0, 1.0]})
    for iid in ("SMA", "EMA", "RSI", "ATR"):
        out = cat.get(iid)["compute"](short, cat.get(iid)["params"])
        assert len(out) == 2
    extreme = _df(60)
    extreme["c"] = np.linspace(1e6, 1e9, 60)
    out = cat.get("SMA")["compute"](extreme, {"window": 20})
    assert np.isfinite(out.dropna()).all()


def test_validation_reports_failure_honestly():
    bad = {"indicator_id": "BAD", "compute": lambda df, p: pd.Series([1.0] * (len(df) + 1)),
           "params": {}, "outputs": ["value"], "warmup": 1}
    res = validate_indicator(bad)
    assert res["status"] == "FAIL"
    assert any("alignment" in f.get("error", "") for f in res["failures"])
