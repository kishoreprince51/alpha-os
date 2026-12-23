"""Independent tests for the self-learning research kernel.

Covers: dataset construction, structural leakage rejection, chronological
splits/purged folds, insufficient-data honesty, deterministic training,
champion/challenger gates, single-variable experiments, drift and rollback.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import pytest

from alpha import EngineError
from alpha.learning import dataset as ds, experiments as ex, models as md, registry as reg


def _ts(days: int, hour: int = 4) -> str:
    base = datetime(2025, 1, 1, hour, tzinfo=timezone.utc)
    return (base + timedelta(days=days)).isoformat()


def synthetic_rows(n: int = 160, seed: int = 7) -> list[dict]:
    """Deterministic synthetic trade history with a real (known) signal.

    The signal: high ADX + trending regime → better expectancy. A model that
    cannot find it is not necessarily wrong, but the dataset/leakage tests are
    still exact because everything is generated here.
    """
    import random
    rng = random.Random(seed)
    rows = []
    for i in range(n):
        atr = round(rng.uniform(0.6, 5.0), 3)
        adx = round(rng.uniform(10, 45), 2)
        rsi = round(rng.uniform(25, 75), 2)
        regime = rng.choice(["BULL_TRENDING", "BEAR_TRENDING", "RANGE", "HIGH_VOL"])
        setup = rng.choice(["BREAKOUT", "PULLBACK", "REVERSAL"])
        strategy = rng.choice(["SMA_CROSS", "MOMENTUM", "MEAN_REVERSION"])
        direction = rng.choice(["LONG", "SHORT"])
        edge = (adx - 28) / 10 + (0.6 if regime == "BULL_TRENDING" else 0) - (0.4 if regime == "HIGH_VOL" else 0)
        r = round(rng.gauss(edge * 0.35, 1.0), 3)
        net = round(r * 1000, 2)
        mae = round(-abs(min(rng.gauss(0.6, 0.3), 0)) * 1000, 2)
        mfe = round(abs(max(rng.gauss(1.0, 0.5), 0)) * 1000, 2)
        exit_reason = ("TARGET" if r > 0.8 else "STOP" if r < -0.8 else
                       "TRAILING_STOP" if r > 0 else "TIME")
        entry = datetime(2025, 1, 1, 4, tzinfo=timezone.utc) + timedelta(days=i)
        exit_ = entry + timedelta(hours=rng.choice([2, 6, 24, 48]))
        rows.append({
            "trade_id": f"T{i:04d}",
            "account_key": "DEFAULT",
            "symbol": rng.choice(["RELIANCE", "TCS", "INFY", "HDFCBANK"]),
            "entry_at": entry.isoformat(),
            "exit_at": exit_.isoformat(),
            "pre_trade": {
                "snapshot_at": (entry - timedelta(minutes=5)).isoformat(),
                "features": {
                    "atr_pct": atr, "adx": adx, "rsi": rsi,
                    "macd_hist": round(rng.uniform(-2, 2), 3),
                    "vwap_distance_pct": round(rng.uniform(-3, 3), 3),
                    "volume_ratio": round(rng.uniform(0.4, 3.0), 3),
                    "breadth": round(rng.uniform(0.2, 0.9), 3),
                    "relative_strength": round(rng.uniform(-2, 2), 3),
                    "spread_bps": round(rng.uniform(2, 25), 2),
                    "adv_log": round(rng.uniform(10, 20), 2),
                    "volatility_pct": round(rng.uniform(8, 45), 2),
                    "iv": round(rng.uniform(10, 60), 2),
                    "oi_change": round(rng.uniform(-10, 10), 3),
                    "rr_planned": round(rng.uniform(1.2, 4.0), 2),
                    "risk_fraction_pct": rng.choice([0.25, 0.5, 0.75]),
                    "stop_distance_atr": round(rng.uniform(0.5, 3.0), 2),
                    "entry_vs_plan_pct": round(rng.uniform(-0.5, 1.0), 3),
                    "holding_plan_hours": rng.choice([8, 24, 48]),
                    "regime": regime, "setup": setup, "strategy": strategy, "direction": direction,
                },
            },
            "outcome": {
                "net_pnl": net, "r_multiple": r, "mae": mae, "mfe": mfe,
                "exit_reason": exit_reason,
            },
            "labels": {
                "net_pnl": net, "r_multiple": r, "mae": mae, "mfe": mfe,
                "mae_r": round(mae / 1000, 3), "mfe_r": round(mfe / 1000, 3),
                "holding_hours": round((exit_ - entry).total_seconds() / 3600, 2),
            },
        })
    return rows


# ─────────────────────────── dataset ───────────────────────────

def test_dataset_builds_with_chronological_splits_and_no_leakage():
    rows = synthetic_rows(120)
    d = ds.build(rows, {"min_rows": 30, "folds": 4})
    assert d["rows"] == 120
    assert d["leakage_checks"]["chronological_order_ok"] is True
    assert d["leakage_checks"]["splits_shuffled"] is False
    assert d["train_rows"] + d["validation_rows"] + d["test_rows"] == 120
    assert d["leakage_checks"]["snapshot_after_entry_rows"] == 0
    assert d["leakage_checks"]["labels_excluded_from_features"] == [
        "net_positive", "r_multiple", "mae", "mfe", "target_before_stop", "holding_hours"
    ]
    # fingerprint is stable across identical builds
    assert ds.build(rows, {"min_rows": 30, "folds": 4})["fingerprint"] == d["fingerprint"]


def test_dataset_rejects_outcome_fields_in_features():
    rows = synthetic_rows(5)
    rows[0]["pre_trade"]["features"]["net_pnl"] = 999
    d = ds.build(rows, {"min_rows": 1})
    assert d["rows"] == 4
    assert any(r["reason"] == "FEATURE_LEAKAGE" for r in d["rejected"])
    assert d["leakage_checks"]["leakage_rejections"][0]["keys"] == ["net_pnl"]


def test_dataset_rejects_snapshot_captured_after_entry():
    rows = synthetic_rows(10)
    rows[0]["pre_trade"]["snapshot_at"] = _ts(30)  # long after entry
    d = ds.build(rows, {"min_rows": 1})
    assert d["leakage_checks"]["snapshot_after_entry_rows"] == 1
    assert any("SNAPSHOT_AFTER_ENTRY" in w for w in d["warnings"])


def test_insufficient_data_is_reported_not_faked():
    d = ds.build(synthetic_rows(8), {"min_rows": 30})
    assert d["insufficient_data"] is True
    assert any("INSUFFICIENT_DATA" in w for w in d["warnings"])
    trained = md.train_all(d["rows_data"], d, {"min_rows": 30})
    assert trained["status"] == "INSUFFICIENT_DATA"
    assert trained["models"]["OUTCOME"]["net_positive"]["status"] == "INSUFFICIENT_DATA"


def test_exit_before_entry_is_rejected():
    rows = synthetic_rows(3)
    rows[1]["exit_at"] = _ts(0)
    d = ds.build(rows, {"min_rows": 1})
    assert any(r["reason"] == "EXIT_BEFORE_ENTRY" for r in d["rejected"])


# ─────────────────────────── training ───────────────────────────

def test_training_is_deterministic_and_out_of_sample():
    rows = synthetic_rows(150)
    d = ds.build(rows, {"min_rows": 30, "folds": 4})
    a = md.train_all(d["rows_data"], d, {"min_rows": 30, "seed": 42, "folds": 4})
    b = md.train_all(d["rows_data"], d, {"min_rows": 30, "seed": 42, "folds": 4})
    assert a["status"] == "OK"
    assert a["models"]["OUTCOME"]["net_positive"]["out_of_sample"] is True
    assert a["models"]["OUTCOME"]["net_positive"]["method"] in (
        "WALK_FORWARD_PURGED", "CHRONOLOGICAL_HOLDOUT", "CHRONOLOGICAL_HOLDOUT_LOW_SAMPLE")
    assert a["models"]["OUTCOME"]["net_positive"]["n_out_of_sample"] > 0
    # deterministic: identical metrics for identical inputs
    assert json.dumps(a["models"]["OUTCOME"]["net_positive"], sort_keys=True) == \
           json.dumps(b["models"]["OUTCOME"]["net_positive"], sort_keys=True)


def test_stop_research_never_claims_stop_authority():
    rows = synthetic_rows(120)
    d = ds.build(rows, {"min_rows": 30})
    t = md.train_all(d["rows_data"], d, {"min_rows": 30})
    stop = t["models"]["STOP_LOSS"]
    assert "note" in stop and "never widen" in stop["note"]
    assert "mae_quantiles" in stop


def test_predict_refuses_tiny_sample():
    p = md.predict_outcome(synthetic_rows(10), {"atr_pct": 2}, {"min_rows": 30})
    assert p["status"] == "INSUFFICIENT_DATA"


# ─────────────────────────── champion / challenger ───────────────────────────

def _metrics(**kw):
    base = {"out_of_sample": True, "auc": 0.60, "calibration_error": 0.08,
            "auc_std": 0.03, "n_out_of_sample": 120, "expected_shortfall_r": -1.2}
    base.update(kw)
    return base


def test_challenger_rejected_without_outperformance():
    r = reg.evaluate_challenger({"metrics": _metrics(auc=0.61)},
                                {"metrics": _metrics(auc=0.60)})
    assert r["decision"] == "REJECT"
    assert r["automatic_promotion"] is False
    assert any("beats_auc" in c["check"] and not c["passed"] for c in r["checks"])


def test_challenger_eligible_when_all_predeclared_criteria_pass():
    r = reg.evaluate_challenger({"metrics": _metrics(auc=0.70, calibration_error=0.07,
                                                     auc_std=0.02, expected_shortfall_r=-1.1)},
                                {"metrics": _metrics()})
    assert r["decision"] == "ELIGIBLE_FOR_REVIEW"
    assert r["requires_owner_approval"] is True


def test_challenger_rejected_when_sample_too_small():
    r = reg.evaluate_challenger({"metrics": _metrics(auc=0.75, n_out_of_sample=12)},
                                {"metrics": _metrics()})
    assert r["decision"] == "REJECT"
    assert any(c["check"] == "sample_size" and not c["passed"] for c in r["checks"])


def test_no_out_of_sample_evidence_blocks_promotion():
    r = reg.evaluate_challenger({"metrics": {"auc": 0.9, "out_of_sample": False}},
                                {"metrics": _metrics()})
    assert r["decision"] == "REJECT"
    assert any(c["check"] == "challenger_out_of_sample" and not c["passed"] for c in r["checks"])


def test_rollback_requires_a_prior_champion():
    assert reg.rollback_target([{"version": "1.0.0", "is_champion": True, "current": True}])["ok"] is False
    r = reg.rollback_target([
        {"version": "1.2.0", "is_champion": True, "current": True},
        {"version": "1.1.0", "is_champion": True},
    ])
    assert r["ok"] is True and r["version"] == "1.1.0"


def test_drift_detects_degradation_and_psi():
    ref = {"metrics": {"auc": 0.62}, "features": {"atr_pct": [1, 2, 3, 4, 5] * 20}}
    rec = {"metrics": {"auc": 0.50}, "features": {"atr_pct": [9, 10, 11, 12, 13] * 20}}
    d = reg.drift(ref, rec, {"metric_tolerance": 0.05, "primary_metric": "auc"})
    assert d["status"] == "DRIFT"
    assert d["max_psi"] > 0


# ─────────────────────────── experiments ───────────────────────────

def test_experiment_refuses_multiple_variables():
    with pytest.raises(EngineError):
        ex.run("STRATEGY_FILTER", synthetic_rows(40),
               {"feature": "adx", "op": ">=", "threshold": 30, "other": 1})


def test_filter_experiment_has_predeclared_decision_rule():
    rows = synthetic_rows(200)
    r = ex.run("STRATEGY_FILTER", rows, {"feature": "adx", "op": ">=", "threshold": 30},
               {"min_candidate_n": 20, "min_improvement_r": 0.05}, "fp-test")
    assert r["single_variable"] is True
    assert r["verdict"] in ("PASSED", "REJECTED", "INCONCLUSIVE")
    assert r["can_modify_strategy"] is False
    assert r["dataset_fingerprint"] == "fp-test"
    assert r["paired_bootstrap"]["n"] > 0


def test_weak_experiment_is_rejected():
    rows = synthetic_rows(40, seed=3)
    # a filter that selects a handful of trades cannot pass the min sample
    r = ex.run("STRATEGY_FILTER", rows, {"feature": "adx", "op": ">=", "threshold": 44.9},
               {"min_candidate_n": 50})
    assert r["verdict"] in ("REJECTED", "INCONCLUSIVE")


def test_stop_and_exit_experiments_are_labelled_approximate():
    rows = synthetic_rows(120)
    s = ex.run("STOP_METHOD", rows, {"atr_multiple": 2.0}, {"min_candidate_n": 10})
    e = ex.run("EXIT_RULE", rows, {"target_r": 2.0}, {"min_candidate_n": 10})
    assert s["simulation"] == "APPROXIMATE_SIMULATION"
    assert e["simulation"] == "APPROXIMATE_SIMULATION"
    assert "intrabar" in s["limitations"].lower() or "path" in s["limitations"].lower()
    assert s["verdict"] in ("PASSED", "REJECTED", "INCONCLUSIVE")


def test_sizing_experiment_bounds_risk_fraction():
    rows = synthetic_rows(80)
    with pytest.raises(EngineError):
        ex.run("SIZING", rows, {"risk_fraction_pct": 25})
    r = ex.run("SIZING", rows, {"risk_fraction_pct": 0.25}, {"min_candidate_n": 10})
    assert r["verdict"] in ("PASSED", "REJECTED", "INCONCLUSIVE")
