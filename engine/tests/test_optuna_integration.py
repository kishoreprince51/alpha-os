"""Integration tests for the Optuna optimization wrapper (src/lib/optuna_integration.py).

Uses the deterministic TEST_ONLY validation fixture (never treated as market
data) for valid-dataset tests and deliberately broken datasets for invalid
input tests. Also verifies that failed trials are PRUNED/FAIL — never COMPLETE
with a fake score — and that optimization can never activate a strategy.
"""
from __future__ import annotations

import copy
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "engine") not in sys.path:
    sys.path.insert(0, str(ROOT / "engine"))

import optuna  # noqa: E402

from src.lib import optuna_integration as oi  # noqa: E402
from alpha.strategy_validation import run_strategy_validation as real_run_validation  # noqa: E402


FX = ROOT / "experiments" / "validation" / "fixtures" / "test_only_regime_daily.csv"


@pytest.fixture(scope="module")
def fixture():
    bars, meta = oi.load_bars_csv(FX)
    bars = oi.normalize_bars(bars)
    ds = oi.validate_dataset(meta, bars)[0]
    return bars, meta, ds


def _sub(bars, ds, n):
    sub = copy.deepcopy(bars[:n])
    d2 = dict(ds, data_start=sub[0]["ts"], data_end=sub[-1]["ts"])
    return sub, d2


def _config(**over):
    cfg = {"min_trades": 10, "min_regime_samples": 5, "folds": 3, "train_split_pct": 70.0,
           "seed": 7, "initial_capital": 100000}
    cfg.update(over)
    return cfg


def _fake_validation_result(*, statuses=None, metrics=None, decision="INSUFFICIENT_EVIDENCE"):
    statuses = statuses or {str(i): "PASSED" for i in range(1, 14)}
    stages = []
    for i in range(1, 14):
        m = metrics if i == 5 else {}
        stages.append({
            "id": i, "status": statuses.get(str(i), "BLOCKED"),
            "metrics": m or {}, "reasons": [] if statuses.get(str(i)) == "PASSED" else ["synthetic test reason"],
        })
    return {
        "stages": stages,
        "stage_summary": statuses,
        "decision": decision,
        "live_trading_authorized": False,
        "automatic_promotion": False,
    }


# ───────────────────────── parameter-space validation ─────────────────────────


def test_param_space_validation_rejects_bad_ranges():
    space = oi.validate_param_space("BREAKOUT_20")
    assert set(space) == {"n", "stop_pct"}
    assert space["n"]["type"] == "int"
    # unknown strategy / parameter
    with pytest.raises(oi.ParamSpaceError):
        oi.validate_param_space("NOT_A_STRATEGY")
    with pytest.raises(oi.ParamSpaceError):
        oi.validate_param_space("BREAKOUT_20", {"unknown": {"type": "int", "min": 1, "max": 2}})
    # min > max
    with pytest.raises(oi.ParamSpaceError):
        oi.validate_param_space("BREAKOUT_20", {"n": {"type": "int", "min": 30, "max": 10}})
    # wrong type
    with pytest.raises(oi.ParamSpaceError):
        oi.validate_param_space("BREAKOUT_20", {"n": {"type": "float", "min": 5, "max": 10}})
    with pytest.raises(oi.ParamSpaceError):
        oi.validate_param_space("BREAKOUT_20", {"n": {"type": "int", "min": 5.5, "max": 10}})
    # outside safety bounds
    with pytest.raises(oi.ParamSpaceError):
        oi.validate_param_space("BREAKOUT_20", {"n": {"type": "int", "min": 1, "max": 500}})
    # non-finite bounds
    with pytest.raises(oi.ParamSpaceError):
        oi.validate_param_space("BREAKOUT_20", {"stop_pct": {"type": "float", "min": 1.0, "max": float("inf")}})
    # SMA fast must stay below slow for every sampled pair
    with pytest.raises(oi.ParamSpaceError):
        oi.validate_param_space("SMA_CROSS", {"fast": {"type": "int", "min": 20, "max": 40},
                                              "slow": {"type": "int", "min": 30, "max": 50}})
    # RSI buy_below must stay below exit_above
    with pytest.raises(oi.ParamSpaceError):
        oi.validate_param_space("RSI_REVERSION", {
            "n": {"type": "int", "min": 5, "max": 20},
            "buy_below": {"type": "int", "min": 30, "max": 45},
            "exit_above": {"type": "int", "min": 40, "max": 70},
        })
    # fixed value (min == max) is allowed
    fixed = oi.validate_param_space("BREAKOUT_20", {"n": {"type": "int", "min": 10, "max": 10}})
    assert fixed["n"]["min"] == fixed["n"]["max"] == 10


# ───────────────────────── dataset validation ─────────────────────────


def test_dataset_validation_rejects_invalid_datasets(fixture):
    bars, meta, ds = fixture
    # missing metadata
    with pytest.raises(oi.DatasetValidationError):
        oi.validate_dataset(None, bars)
    with pytest.raises(oi.DatasetValidationError):
        oi.validate_dataset({"provider": "X"}, bars)
    # MOCK / UNVERIFIED data is not allowed for optimization
    for cls in ("MOCK", "UNVERIFIED", "SOMETHING"):
        with pytest.raises(oi.DatasetValidationError):
            oi.validate_dataset(dict(ds, classification=cls), bars)
    # too short
    with pytest.raises(oi.DatasetValidationError):
        oi.validate_dataset(ds, bars[:50])
    # duplicate timestamp
    dup = copy.deepcopy(bars[:400])
    dup[10]["ts"] = dup[9]["ts"]
    with pytest.raises(oi.DatasetValidationError, match="strictly increasing"):
        oi.validate_dataset(dict(ds, data_end=dup[-1]["ts"]), dup)
    # out-of-order timestamp
    bad_order = copy.deepcopy(bars[:400])
    bad_order[5], bad_order[6] = bad_order[6], bad_order[5]
    with pytest.raises(oi.DatasetValidationError, match="strictly increasing"):
        oi.validate_dataset(dict(ds, data_end=bad_order[-1]["ts"]), bad_order)
    # invalid OHLCV invariants
    bad_ohlc = copy.deepcopy(bars[:400])
    bad_ohlc[20]["h"] = bad_ohlc[20]["l"] - 1.0
    with pytest.raises(oi.DatasetValidationError, match="OHLCV"):
        oi.validate_dataset(dict(ds, data_end=bad_ohlc[-1]["ts"]), bad_ohlc)
    # non-finite value
    bad_nan = copy.deepcopy(bars[:400])
    bad_nan[20]["c"] = float("nan")
    with pytest.raises(oi.DatasetValidationError):
        oi.validate_dataset(dict(ds, data_end=bad_nan[-1]["ts"]), bad_nan)
    # declared range mismatch
    with pytest.raises(oi.DatasetValidationError, match="data_start"):
        oi.validate_dataset(dict(ds, data_start="2030-01-01"), bars)
    # valid dataset is accepted and normalized
    clean_ds, nb = oi.validate_dataset(ds, bars)
    assert len(nb) == len(bars) and set(nb[0]) == {"ts", "o", "h", "l", "c", "v"}
    assert clean_ds["classification"] == "TEST_ONLY"


# ───────────────────────── chronological split ─────────────────────────


def test_chronological_split_is_ordered_with_embargo(fixture):
    bars, _, ds = fixture
    split = oi.chronological_split(bars[:1000], train_pct=0.6, val_pct=0.2, embargo_bars=5)
    n_train, n_val, n_test = len(split.train), len(split.validation), len(split.test)
    assert n_train == 600
    assert n_val == 200
    assert n_test == 1000 - 600 - 5 - 200 - 5
    # strict chronological ordering across segments with gaps
    tr_last = split.train[-1]["ts"]
    va_first = split.validation[0]["ts"]
    va_last = split.validation[-1]["ts"]
    te_first = split.test[0]["ts"]
    assert tr_last < va_first < va_last < te_first
    # embargo guarantees 5 bars dropped between segments
    assert split.validation[0] == bars[600 + 5]
    assert split.validation[-1] == bars[600 + 5 + 200 - 1]
    assert split.test[0] == bars[600 + 5 + 200 + 5]
    assert split.fit == split.train + split.validation
    assert all(b not in split.fit for b in split.test)
    with pytest.raises(oi.OptimizationError):
        oi.chronological_split(bars[:100], train_pct=0.6, val_pct=0.5)
    with pytest.raises(oi.OptimizationError):
        oi.chronological_split(bars[:10], train_pct=0.6, val_pct=0.2, embargo_bars=5)


# ───────────────────────── objective state handling ─────────────────────────


def test_failed_validation_gate_marks_trial_pruned_not_complete(fixture, tmp_path):
    bars, _, ds = fixture
    sub, d2 = _sub(bars, ds, 900)
    # min_trades=200 is above the floor but impossible on this data -> stage 5 fails
    summary = oi.run_optimization(
        "BREAKOUT_20", sub, _config(min_trades=200), n_trials=1,
        dataset=d2, param_space={"n": {"type": "int", "min": 10, "max": 10}, "stop_pct": {"type": "float", "min": 3.9, "max": 4.1}},
        storage_path=tmp_path / "studies.db", study_name="pruned_study", seed=1,
        fixed_params={"allow_short": True}, run_holdout_validation=False,
    )
    assert summary["total_trials"] == 1
    assert summary["complete_trials"] == 0
    assert summary["pruned_trials"] == 1
    assert summary["failed_trials"] == 0
    assert summary["best_trial_number"] is None
    assert summary["best_trial_value"] is None  # never a fake -100
    t = summary["trials"][0]
    assert t["state"] == "PRUNED"
    assert t["value"] is None
    assert "validation gates not passed" in (t["prune_reason"] or "")


def test_objective_exception_marks_trial_failed_with_error_record(fixture, tmp_path, monkeypatch):
    bars, _, ds = fixture
    sub, d2 = _sub(bars, ds, 900)

    def boom(payload):
        raise RuntimeError("simulated validation crash")

    monkeypatch.setattr("alpha.strategy_validation.run_strategy_validation", boom)
    summary = oi.run_optimization(
        "BREAKOUT_20", sub, _config(), n_trials=1, dataset=d2,
        param_space={"n": {"type": "int", "min": 10, "max": 10}},
        storage_path=tmp_path / "studies.db", study_name="failed_study", seed=1,
        fixed_params={"allow_short": True}, run_holdout_validation=False,
    )
    assert summary["complete_trials"] == 0
    assert summary["failed_trials"] == 1
    assert summary["passed_validation_trials"] == 0
    assert summary["best_trial_value"] is None
    t = summary["trials"][0]
    assert t["state"] == "FAIL"
    assert t["error_type"] == "RuntimeError"
    assert "simulated validation crash" in (t["error"] or "")
    assert t["value"] is None


def test_non_finite_metric_is_pruned(fixture, tmp_path, monkeypatch):
    bars, _, ds = fixture
    sub, d2 = _sub(bars, ds, 900)
    for bad in (float("nan"), float("inf"), None, "not-a-number"):
        monkeypatch.setattr(
            "alpha.strategy_validation.run_strategy_validation",
            lambda payload, bad=bad: _fake_validation_result(metrics={"net_return_pct": bad, "n_trades": 25}),
        )
        summary = oi.run_optimization(
            "BREAKOUT_20", sub, _config(), n_trials=1, dataset=d2,
            param_space={"n": {"type": "int", "min": 10, "max": 10}},
            storage_path=tmp_path / f"nf_{type(bad).__name__}_{bad}.db", study_name="nf_study",
            seed=1, fixed_params={"allow_short": True}, run_holdout_validation=False,
        )
        assert summary["complete_trials"] == 0, bad
        assert summary["pruned_trials"] == 1, bad
        t = summary["trials"][0]
        assert t["state"] == "PRUNED"
        assert "non-finite" in (t["prune_reason"] or "")


def test_insufficient_trades_metric_is_pruned(fixture, tmp_path, monkeypatch):
    bars, _, ds = fixture
    sub, d2 = _sub(bars, ds, 900)
    monkeypatch.setattr(
        "alpha.strategy_validation.run_strategy_validation",
        lambda payload: _fake_validation_result(metrics={"net_return_pct": 5.0, "n_trades": 3}),
    )
    summary = oi.run_optimization(
        "BREAKOUT_20", sub, _config(min_trades=10), n_trials=1, dataset=d2,
        param_space={"n": {"type": "int", "min": 10, "max": 10}},
        storage_path=tmp_path / "few_trades.db", study_name="few_trades", seed=1,
        fixed_params={"allow_short": True}, run_holdout_validation=False,
    )
    assert summary["complete_trials"] == 0 and summary["pruned_trials"] == 1
    assert "insufficient trades" in summary["trials"][0]["prune_reason"]


# ───────────────────────── genuine end-to-end optimization ─────────────────────────


def test_valid_optimization_has_provenance_and_never_auto_activates(fixture, tmp_path):
    bars, _, ds = fixture
    sub, d2 = _sub(bars, ds, 1600)
    space = {"n": {"type": "int", "min": 10, "max": 10}, "stop_pct": {"type": "float", "min": 3.9, "max": 4.1}}
    summary = oi.run_optimization(
        "BREAKOUT_20", sub, _config(), n_trials=2, dataset=d2, param_space=space,
        storage_path=tmp_path / "valid.db", study_name="valid_study", seed=42,
        fixed_params={"allow_short": True}, run_holdout_validation=True,
    )
    assert summary["total_trials"] == 2
    assert summary["complete_trials"] >= 1, [t.get("prune_reason") for t in summary["trials"]]
    best_params = summary["best_trial_params"]
    assert best_params["n"] == 10
    assert 3.9 <= best_params["stop_pct"] <= 4.1
    assert best_params["allow_short"] is True
    assert summary["best_trial_value"] is not None and summary["best_trial_value"] == summary["best_trial_value"]
    # safety invariants — optimization never promotes or trades
    assert summary["automatic_promotion"] is False
    assert summary["live_trading_authorized"] is False
    assert summary["risk_limits_changed"] is False
    assert summary["orders_placed"] is False
    assert summary["requires_owner_review"] is True
    # provenance
    prov = summary["provenance"]
    assert prov["dataset_fingerprint"] and len(prov["dataset_fingerprint"]) == 64
    assert prov["seed"] == 42
    assert prov["optuna_version"] == oi.OPTUNA_VERSION
    assert prov["engine_version"]
    assert prov["config"]["spread_bps"] >= 0
    assert prov["split"]["chronological"] is True
    assert prov["split"]["holdout_used_in_objective"] is False
    assert prov["split"]["test_bars"] >= 250
    assert Path(prov["storage_path"]).exists()
    # every COMPLETE trial passed stages 1-8 of the independent pipeline
    for t in summary["trials"]:
        if t["state"] == "COMPLETE":
            for i in range(1, 9):
                assert t["stage_summary"][str(i)] == "PASSED"
            assert t["value"] == t["value"]  # finite
    # holdout validation is independent and never authorizes live trading
    holdout = summary["holdout_validation"]
    assert "stage_summary" in holdout
    assert holdout["live_trading_authorized"] is False
    assert holdout["used_in_objective"] is False


def test_validate_best_trial_runs_full_pipeline_and_rejects_bad_params(fixture):
    bars, _, ds = fixture
    sub, d2 = _sub(bars, ds, 900)
    result = oi.validate_best_trial(
        "BREAKOUT_20", sub, None, best_params={"n": 10, "stop_pct": 4.0, "allow_short": True},
        dataset=d2, config=_config(),
    )
    assert result["live_trading_authorized"] is False
    assert result["automatic_promotion"] is False
    assert result["owner_authority_required"] is True
    assert result["stages"][0]["status"] == "PASSED"
    assert result["stages"][4]["status"] == "PASSED"
    assert result["stages"][4]["metrics"]["n_trades"] >= 10
    assert result["decision"] in (
        "REJECTED", "REQUIRES_REMEDIATION", "INSUFFICIENT_EVIDENCE",
        "PAPER_TRADING_ELIGIBLE", "PAPER_TRADING_FAILED", "QUALIFIED_FOR_SEPARATE_OWNER_REVIEW",
    )
    # out-of-bounds / unknown params are refused before validation
    with pytest.raises(oi.ParamSpaceError):
        oi.validate_best_trial("BREAKOUT_20", sub, None, best_params={"n": 9999}, dataset=d2, config=_config())
    with pytest.raises(oi.ParamSpaceError):
        oi.validate_best_trial("BREAKOUT_20", sub, None, best_params={"bogus": 1}, dataset=d2, config=_config())
    with pytest.raises(oi.OptimizationError):
        oi.validate_best_trial("BREAKOUT_20", sub, None, best_params=None, dataset=d2, config=_config())
    # missing dataset metadata is rejected
    with pytest.raises(oi.DatasetValidationError):
        oi.validate_best_trial("BREAKOUT_20", sub, None, best_params={"n": 10}, dataset=None)


def test_study_is_persisted_and_resumed(fixture, tmp_path):
    bars, _, ds = fixture
    sub, d2 = _sub(bars, ds, 900)
    storage = tmp_path / "resume.db"
    kw = dict(dataset=d2, param_space={"n": {"type": "int", "min": 10, "max": 10}},
              storage_path=storage, study_name="resume_study", seed=3,
              fixed_params={"allow_short": True}, run_holdout_validation=False)
    first = oi.run_optimization("BREAKOUT_20", sub, _config(min_trades=200), n_trials=1, **kw)
    assert first["total_trials"] == 1
    second = oi.run_optimization("BREAKOUT_20", sub, _config(min_trades=200), n_trials=1, **kw)
    assert second["total_trials"] == 2
    assert [t["number"] for t in second["trials"]] == [0, 1]
    assert storage.exists()


# ───────────────────────── resource limits & CLI ─────────────────────────


def test_resource_limits_are_enforced(fixture, tmp_path):
    bars, _, ds = fixture
    sub, d2 = _sub(bars, ds, 900)
    with pytest.raises(oi.OptimizationError):
        oi.run_optimization("BREAKOUT_20", sub, _config(), n_trials=0, dataset=d2)
    with pytest.raises(oi.OptimizationError):
        oi.run_optimization("BREAKOUT_20", sub, _config(), n_trials=oi.MAX_TRIALS_HARD_LIMIT + 1, dataset=d2)
    with pytest.raises(oi.OptimizationError):
        oi.run_optimization("BREAKOUT_20", sub, _config(), n_trials=1, dataset=d2, max_minutes=-5)
    with pytest.raises(oi.OptimizationError):
        oi.run_optimization("BREAKOUT_20", sub, _config(), n_trials=1, dataset=d2, max_minutes=100000)
    with pytest.raises(oi.OptimizationError):
        oi.run_optimization("BREAKOUT_20", sub, _config(), n_trials=1, dataset=d2, seed="abc")
    # cost model validation
    with pytest.raises(oi.OptimizationError):
        oi.run_optimization("BREAKOUT_20", sub, _config(), n_trials=1, dataset=d2,
                            cost_model={"spread_bps": -1})


def test_cli_refuses_to_generate_synthetic_data(tmp_path, capsys):
    # No CSV and no symbol -> argparse error exit (2); irrelevant db/CSV paths fail non-zero.
    with pytest.raises(SystemExit) as exc:
        oi.main(["BREAKOUT_20"])
    assert exc.value.code == 2
    rc = oi.main(["BREAKOUT_20", "--csv", str(tmp_path / "missing.csv")])
    assert rc == 2
    out = capsys.readouterr().out
    assert "CSV not found" in out
    # Loading a real CSV through the dedicated loader works (no random generation).
    bars, meta = oi.load_bars_csv(FX)
    assert len(bars) == 2168 and meta["classification"] == "TEST_ONLY"
