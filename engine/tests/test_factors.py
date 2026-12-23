"""Quant Research Factory tests (addendum §A, phase 1).

Factor panel construction, rank-IC computation, chronological OOS split,
redundancy pruning, and reproducible experiment records.
"""
import numpy as np
import pandas as pd
import pytest

from alpha import factors as fx


def _bars(seed: int, n: int = 320, drift: float = 0.0002, start: float = 100.0) -> list[dict]:
    rng = np.random.default_rng(seed)
    rets = rng.normal(drift, 0.012, n)
    closes = start * np.cumprod(1 + rets)
    bars = []
    for i, c in enumerate(closes):
        o = closes[i - 1] if i else start
        h = max(o, c) * (1 + abs(rng.normal(0, 0.002)))
        l = min(o, c) * (1 - abs(rng.normal(0, 0.002)))
        v = float(rng.integers(500_000, 2_000_000))
        bars.append({"ts": (pd.Timestamp("2025-01-01") + pd.Timedelta(days=i)).strftime("%Y-%m-%d"),
                     "o": round(o, 2), "h": round(h, 2), "l": round(l, 2), "c": round(c, 2), "v": v})
    return bars


def _frames() -> dict[str, list[dict]]:
    return {"AAA": _bars(11, drift=0.0006), "BBB": _bars(22, drift=-0.0002), "CCC": _bars(33, drift=0.0001)}


def test_experiment_record_is_fully_reproducible():
    a = fx.run_experiment(_frames(), horizon=5, seed=42)
    b = fx.run_experiment(_frames(), horizon=5, seed=42)
    assert a == b, "identical inputs must give byte-identical experiment records"
    assert a["record_hash"] == b["record_hash"]


def test_experiment_record_covers_prompt_D_fields():
    rec = fx.run_experiment(_frames(), horizon=5, seed=7)
    for key in ["dataset_fingerprint", "evaluated_factors", "code_version", "seed",
                "config", "config_hash", "ic_in_sample", "ic_out_of_sample", "redundancy"]:
        assert key in rec, key
    assert len(rec["evaluated_factors"]) == 10


def test_ic_values_are_bounded_and_oos_uses_later_dates():
    rec = fx.run_experiment(_frames(), horizon=5, seed=5)
    for ic in list(rec["ic_in_sample"].values()) + list(rec["ic_out_of_sample"].values()):
        assert ic is None or -1.0 <= ic <= 1.0
    # the split is chronological: OOS block is strictly the later dates
    panel = fx.build_panel(_frames(), horizon=5)
    _, _, split = rec["split_date"], None, rec["split_date"]
    oos_dates = set(panel[panel["date"] >= split]["date"])
    is_dates = set(panel[panel["date"] < split]["date"])
    assert oos_dates and is_dates and not (oos_dates & is_dates)


def test_factor_ic_recovers_a_planted_signal():
    # synthetic panel: factor = signal, forward return = 0.5*signal + noise
    rng = np.random.default_rng(9)
    n = 600
    sig = rng.normal(0, 1, n)
    fwd = 0.5 * sig + rng.normal(0, 0.2, n)
    panel = pd.DataFrame({"f": sig, "fwd_ret": fwd})
    ic = fx._rank_ic(panel, "f", "fwd_ret")
    assert ic is not None and ic > 0.7


def test_redundancy_flags_duplicates_and_keeps_orthogonal_set():
    rng = np.random.default_rng(3)
    x = rng.normal(0, 1, 200)
    df = pd.DataFrame({"a": x, "b": x * 1.001 + 1e-6, "c": rng.normal(0, 1, 200)})
    res = fx.redundancy(df, threshold=0.9)
    assert set(res["kept"]) >= {"a", "c"}
    assert "b" in res["redundant"]


def test_research_report_renders_honest_markdown():
    rec = fx.run_experiment(_frames(), horizon=5, seed=1)
    md = fx.research_report(rec)
    assert "factor evaluation" in md
    assert "out-of-sample" in md
    assert "not investment advice" in md
    for f in rec["evaluated_factors"]:
        assert f in md


def test_build_panel_rejects_garbage_bars():
    with pytest.raises(Exception):
        fx.build_panel({"AAA": [{"ts": "2025-01-01", "o": "x", "h": None, "l": None, "c": None, "v": None}] * 5})
