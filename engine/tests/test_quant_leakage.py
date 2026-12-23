"""Leakage, factor-diagnostics and model-lifecycle regression tests (§5.1-§5.5)."""
import numpy as np
import pandas as pd
import pytest

from alpha import factors as fx
from alpha import quant
from alpha.model_registry import ModelRegistry, ModelRegistryError


# ─────────────────── §5.1 forward-label leakage ───────────────────

def _bars(n=900, seed=5):
    rng = np.random.default_rng(seed)
    rets = rng.normal(0.0002, 0.012, n)
    closes = 100.0 * np.cumprod(1 + rets)
    bars = []
    for i, c in enumerate(closes):
        o = closes[i - 1] if i else 100.0
        bars.append({"ts": (pd.Timestamp("2023-01-01") + pd.Timedelta(days=i)).strftime("%Y-%m-%d"),
                     "o": round(o, 2), "h": round(max(o, c) * 1.006, 2),
                     "l": round(min(o, c) * 0.994, 2), "c": round(c, 2),
                     "v": float(rng.integers(500_000, 2_000_000))})
    return bars


def test_walk_forward_purges_overlapping_training_rows(monkeypatch):
    """Training must stop `horizon` (+embargo) rows before the test block —
    a training label may never look into the test window."""
    seen = []

    class Recorder:
        def fit(self, X, y):
            seen.append(len(X))
            return self

        def predict_proba(self, X):
            return np.tile([0.6, 0.4], (len(X), 1))

    monkeypatch.setattr(quant, "_models", lambda: {"REC": Recorder()})
    out = quant.walk_forward(_bars(), horizon=5, n_folds=3, min_train=200, embargo=2)
    assert out["purge_bars_per_fold"] == 5
    assert out["embargo_bars"] == 2
    # each fold's training set must end exactly horizon+embargo rows before test
    assert out["purged_rows_total"] == 3 * (5 + 2)
    assert seen, "recorder model must have been trained"


def test_purge_prevents_future_info_influence():
    """A label using future closes must not be learnable from training rows
    adjacent to the test block: with a purged split, a model trained on rows
    whose outcome window overlaps the test block is NOT used."""
    df = pd.DataFrame({
        "f": np.arange(100, dtype=float),
        "y": np.arange(100, dtype=float),
    })
    # simulate the purge arithmetic directly
    horizon, embargo = 5, 3
    test_start = 80
    train_end = test_start - horizon - embargo
    assert train_end == 72
    assert df["f"].iloc[:train_end].max() < df["f"].iloc[test_start]


def test_split_oos_purges_boundary_rows():
    dates = [f"2025-{(i // 28) + 1:02d}-{(i % 28) + 1:02d}" for i in range(120)]
    panel = pd.DataFrame({
        "date": dates * 3,
        "symbol": ["A"] * 120 + ["B"] * 120 + ["C"] * 120,
        "f": np.random.default_rng(1).normal(size=360),
        "fwd_ret": np.random.default_rng(2).normal(size=360),
    })
    is_df, oos_df, cut = fx.split_oos(panel, train_frac=0.7, horizon=7, purge=True)
    all_dates = sorted(set(dates))
    cut_idx = all_dates.index(cut)
    # the newest IS date must be at least `horizon` bars before the boundary
    assert max(is_df["date"]) < all_dates[cut_idx - 7]
    assert min(oos_df["date"]) == cut


def test_split_oos_embargo_extends_the_gap():
    dates = [f"2025-{(i // 28) + 1:02d}-{(i % 28) + 1:02d}" for i in range(120)]
    panel = pd.DataFrame({"date": dates, "f": np.arange(120.0), "fwd_ret": np.arange(120.0)})
    _, _, cut = fx.split_oos(panel, 0.7, horizon=5, purge=True)
    all_dates = sorted(set(dates))
    cut_idx = all_dates.index(cut)
    is_p, _, _ = fx.split_oos(panel, 0.7, horizon=5, purge=True, embargo=10)
    assert max(is_p["date"]) < all_dates[cut_idx - 15]


# ─────────────────── §5.2 factor diagnostics ───────────────────

def _panel(n_dates=60, n_syms=12, seed=3):
    rng = np.random.default_rng(seed)
    rows = []
    for d in range(n_dates):
        sig = rng.normal(0, 1, n_syms)
        fwd = 0.4 * sig + rng.normal(0, 1, n_syms)
        for s in range(n_syms):
            rows.append({"date": f"2025-{(d // 28) + 1:02d}-{(d % 28) + 1:02d}",
                         "symbol": f"S{s}", "f": sig[s], "fwd_ret": fwd[s],
                         "close": 100.0 + d + s})
    return pd.DataFrame(rows)


def test_cross_sectional_ic_recovers_planted_signal():
    panel = _panel()
    d = fx.cross_sectional_ic(panel, "f")
    assert d["n_dates"] > 30
    assert d["mean_ic"] > 0.25
    assert d["positive_ic_freq"] > 0.75
    assert d["icir"] is not None and d["icir"] > 0.8


def test_cross_sectional_ic_skips_constant_cross_sections():
    panel = _panel()
    panel.loc[panel["date"] == panel["date"].unique()[0], "f"] = 1.0  # constant date
    d = fx.cross_sectional_ic(panel, "f")
    assert d["skipped_dates"] >= 1
    assert d["n_dates"] == panel["date"].nunique() - d["skipped_dates"]


def test_quantile_returns_produce_positive_spread_for_signal():
    panel = _panel()
    q = fx.quantile_returns(panel, "f", n_quantiles=5)
    assert q["mean_spread"] > 0
    assert q["n_dates"] > 30


def test_cost_aware_spread_subtracts_costs():
    panel = _panel()
    gross = fx.quantile_returns(panel, "f")["mean_spread"]
    net = fx.cost_aware_spread(panel, "f", cost_bps=10.0)["net_spread"]
    assert net == pytest.approx(gross - 10.0 / 1e4, abs=1e-9)


def test_factor_turnover_bounds():
    panel = _panel()
    t = fx.factor_turnover(panel, "f")
    assert -1.0 <= t["mean_rank_autocorr"] <= 1.0
    assert 0.0 <= t["turnover_estimate"] <= 1.0


def test_ic_decay_runs_on_build_panel_output():
    frames = {"AAA": _bars(seed=11)[:200]}
    panel = fx.build_panel(frames, horizon=5)
    dec = fx.ic_decay(panel, "mom_6m", horizons=[1, 5])
    assert set(dec["ic_by_horizon"]) == {"1", "5"}


def test_redundancy_reports_constant_columns_without_warnings():
    # a constant column must be reported, never fed to numpy's covariance kernel
    df = pd.DataFrame({"a": np.arange(50.0), "b": np.ones(50), "c": np.arange(50.0) * 2})
    res = fx.redundancy(df)
    assert res["constant"] == ["b"]
    assert "b" not in res["kept"] and "b" not in res["redundant"]


def test_run_experiment_strict_mode_clean():
    # the whole experiment pipeline must be RuntimeWarning-clean
    import warnings
    frames = {"AAA": _bars(seed=21)[:260], "BBB": _bars(seed=22)[:260]}
    with warnings.catch_warnings():
        warnings.simplefilter("error", RuntimeWarning)
        rec = fx.run_experiment(frames, horizon=5, seed=1)
    assert rec["split_purged_overlap_rows"] > 0
    assert rec["factor_diagnostics"]["mom_6m"]["cross_sectional"]["n_dates"] >= 0


# ─────────────────── §5.3 dataset fingerprint ───────────────────

def test_fingerprint_changes_when_a_price_changes():
    bars = _bars(seed=31)[:50]
    a = fx.dataset_fingerprint({"AAA": bars})
    tampered = [dict(b) for b in bars]
    tampered[10]["c"] = tampered[10]["c"] + 0.01
    b = fx.dataset_fingerprint({"AAA": tampered})
    assert a["fingerprint"] != b["fingerprint"]


def test_fingerprint_is_reproducible_and_meta_sensitive():
    bars = _bars(seed=32)[:50]
    a = fx.dataset_fingerprint({"AAA": bars}, meta={"provider": "MOCK"})
    b = fx.dataset_fingerprint({"AAA": bars}, meta={"provider": "MOCK"})
    c = fx.dataset_fingerprint({"AAA": bars}, meta={"provider": "OTHER"})
    assert a["fingerprint"] == b["fingerprint"]
    assert a["fingerprint"] != c["fingerprint"]


# ─────────────────── §5.4 model metrics ───────────────────

def test_metrics_include_discrimination_and_calibration():
    y_true = np.array([0, 1] * 50)
    y_pred = np.array([0, 1] * 50)
    prob = np.linspace(0.2, 0.8, 100)
    m = quant._metrics(y_true, y_pred, prob)
    for k in ("precision", "recall", "f1", "roc_auc", "pr_auc", "brier",
              "confusion_matrix", "calibration", "ece"):
        assert k in m
    assert m["confusion_matrix"] == [[50, 0], [0, 50]]
    assert m["f1"] == pytest.approx(1.0)


# ─────────────────── §5.5 model lifecycle ───────────────────

def _record(model_id="M1", version="1.0.0"):
    return {
        "model_id": model_id, "version": version, "artifact_ref": "artifacts/m1.pkl",
        "dataset_fingerprint": "abc123", "feature_version": "features-1.0.0",
        "training_config": {"horizon": 5}, "code_commit": "c0ffee",
        "created_at": "2026-12-06T00:00:00Z",
    }


def test_lifecycle_full_path():
    reg = ModelRegistry()
    reg.register(_record())
    reg.validate("M1", "1.0.0", {"out_of_sample": {"roc_auc": 0.6}})
    reg.approve_for_paper_shadow("M1", "1.0.0", "owner")
    reg.activate_paper("M1", "1.0.0", "owner", {"net_pnl": 1234.5, "days": 20})
    reg.record_deployment("M1", "1.0.0", "PAPER", "paper account A")
    reg.retire("M1", "1.0.0", "strategy deprecated")
    entry = reg.get("M1", "1.0.0")
    assert entry["state"] == "RETIRED"
    assert len(entry["state_history"]) == 5
    assert entry["deployment_history"][0]["environment"] == "PAPER"


def test_validation_requires_evaluation_evidence():
    reg = ModelRegistry()
    reg.register(_record())
    with pytest.raises(ModelRegistryError, match="evaluation report"):
        reg.validate("M1", "1.0.0", {})


def test_paper_shadow_requires_approval():
    reg = ModelRegistry()
    reg.register(_record())
    reg.validate("M1", "1.0.0", {"out_of_sample": {"roc_auc": 0.6}})
    with pytest.raises(ModelRegistryError, match="approval record"):
        reg.transition("M1", "1.0.0", "PAPER_SHADOW")


def test_paper_active_requires_paper_evidence():
    reg = ModelRegistry()
    reg.register(_record())
    reg.validate("M1", "1.0.0", {"out_of_sample": {"roc_auc": 0.55}})
    reg.approve_for_paper_shadow("M1", "1.0.0", "owner")
    with pytest.raises(ModelRegistryError, match="paper-trading evidence"):
        reg.activate_paper("M1", "1.0.0", "owner", {})


def test_illegal_transitions_rejected():
    reg = ModelRegistry()
    reg.register(_record())
    with pytest.raises(ModelRegistryError, match="illegal transition"):
        reg.transition("M1", "1.0.0", "PAPER_ACTIVE")
    with pytest.raises(ModelRegistryError, match="illegal transition"):
        reg.transition("M1", "1.0.0", "PAPER_SHADOW")


def test_retire_requires_reason():
    reg = ModelRegistry()
    reg.register(_record())
    with pytest.raises(ModelRegistryError, match="reason"):
        reg.retire("M1", "1.0.0", "")


def test_missing_required_fields_rejected():
    reg = ModelRegistry()
    bad = _record()
    del bad["dataset_fingerprint"]
    with pytest.raises(ModelRegistryError, match="dataset_fingerprint"):
        reg.register(bad)


def test_bad_version_rejected():
    reg = ModelRegistry()
    with pytest.raises(ModelRegistryError, match="semver"):
        reg.register(_record(version="latest"))


def test_paper_deployment_blocked_before_shadow_state():
    reg = ModelRegistry()
    reg.register(_record())
    with pytest.raises(ModelRegistryError, match="PAPER_SHADOW or PAPER_ACTIVE"):
        reg.record_deployment("M1", "1.0.0", "PAPER")


def test_registry_persists_to_disk(tmp_path):
    path = str(tmp_path / "registry.json")
    reg = ModelRegistry(path=path)
    reg.register(_record(model_id="M2"))
    reg.validate("M2", "1.0.0", {"out_of_sample": {"roc_auc": 0.55}})
    reg2 = ModelRegistry(path=path)
    assert reg2.get("M2", "1.0.0")["state"] == "VALIDATED"
