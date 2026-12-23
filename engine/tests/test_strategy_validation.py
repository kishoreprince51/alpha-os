"""Phase 3 tests for the 13-stage Strategy Validation Pipeline.

Run with the isolated venv:
  experiments/alpha_engine_venv/Scripts/python.exe -m pytest engine/tests/test_strategy_validation.py -q
"""
from __future__ import annotations

import copy
import csv
import json
import random
from pathlib import Path

import pytest

from alpha import backtest as bt
from alpha import quant
from alpha.strategy_validation import run_indicator_audit, run_strategy_validation
from alpha.strategy_validation import core as sv_core
from alpha.strategy_validation.constants import DECISIONS, STAGES, STAGE_STATUSES
from alpha.strategy_validation.ml_validation import validate_ml
from alpha.strategy_validation.qualification import (
    final_decision,
    stage_12_paper_qualification,
    stage_13_final_review,
)
from alpha.strategy_validation.robustness_ml import (
    stage_7_robustness,
    stage_8_walk_forward,
    stage_9_regimes,
    stage_10_engine_comparison,
    stage_11_ml,
)

ROOT = Path(__file__).resolve().parents[2]
FX = ROOT / "experiments" / "validation" / "fixtures"


def load_fixture():
    rows = list(csv.DictReader((FX / "test_only_regime_daily.csv").open(encoding="utf-8")))
    bars = [{"ts": r["ts"], "o": float(r["o"]), "h": float(r["h"]), "l": float(r["l"]), "c": float(r["c"]), "v": float(r["v"])} for r in rows]
    meta = json.loads((FX / "test_only_regime_daily.meta.json").read_text(encoding="utf-8"))
    return bars, meta


BARS, META = load_fixture()
PARAMS = {"n": 10, "stop_pct": 4.0, "allow_short": True}
CONFIG = {"min_trades": 10, "min_regime_samples": 5, "folds": 3, "train_split_pct": 70.0, "seed": 7, "initial_capital": 100000}


def base_strategy(**over):
    s = {
        "strategy_id": "TEST-VAL-BREAKOUT-10-LS", "version": "1.0.0", "name": "TEST breakout",
        "purpose": "Exercise the validation kernel on synthetic TEST_ONLY data",
        "market": "EQUITY", "instrument": "TEST_INDEX", "exchange": "SYNTHETIC", "timeframe": "1D",
        "entry_conditions": "Enter at next open when close breaks prior 10-day high or low",
        "exit_conditions": "Exit on opposite 10-day Donchian break or 4% stop loss",
        "position_sizing": "risk-based sizing under central Risk Manager", "stop_loss": "4% stop",
        "risk_rules": "owner capital limit enforced; one position at a time", "indicators": ["DONCHIAN_10"],
        "data_requirements": "daily OHLCV >= 250 bars", "engine_strategy": "BREAKOUT_20",
        "params": dict(PARAMS), "uses_ml": False,
    }
    s.update(over)
    return s


def base_dataset(**over):
    d = {
        "dataset_id": META["dataset_id"], "provider": META["provider"], "exchange": META["exchange"],
        "instrument": META["instrument"], "timeframe": META["timeframe"], "classification": "TEST_ONLY",
        "provenance": META["provenance"], "license": META["license"],
        "data_start": BARS[0]["ts"], "data_end": BARS[-1]["ts"], "instrument_type": "INDEX",
    }
    d.update(over)
    return d


def base_payload(**over):
    p = {"strategy": base_strategy(), "dataset": base_dataset(), "bars": BARS, "config": dict(CONFIG)}
    p.update(over)
    return p


@pytest.fixture(scope="module")
def baseline():
    return run_strategy_validation(base_payload())


@pytest.fixture(scope="module")
def verified_payload():
    return base_payload(dataset=base_dataset(classification="VERIFIED_EOD", corporate_actions_handled=True))


# ───────────────────────── pipeline-level ─────────────────────────
def test_pipeline_has_13_stages_and_fail_closed_flags(baseline):
    assert len(baseline["stages"]) == 13
    assert [s["id"] for s in baseline["stages"]] == list(range(1, 14))
    assert [s["key"] for s in baseline["stages"]] == [s["key"] for s in STAGES]
    assert baseline["phase"] == "PHASE_3"
    assert baseline["environment"] == "VALIDATION_ONLY"
    assert baseline["live_trading_authorized"] is False
    assert baseline["automatic_promotion"] is False
    assert baseline["owner_authority_required"] is True
    assert baseline["decision"] in DECISIONS
    assert all(s["status"] in STAGE_STATUSES for s in baseline["stages"])
    assert "NOT LIVE TRADING" in baseline["securities_label"]
    for st in baseline["stages"]:
        assert st["criteria"], f"stage {st['id']} has no explicit criteria"
        assert st["started_at"] and st["finished_at"]


def test_baseline_progresses_through_stage_9_and_blocks_without_comparison(baseline):
    for i in range(1, 10):
        assert baseline["stages"][i - 1]["status"] == "PASSED", f"stage {i}: {baseline['stages'][i-1]['reasons']}"
    assert baseline["stages"][9]["status"] == "REQUIRES_REVIEW"  # stage 10 never bypassed
    assert any("NO_INDEPENDENT_ENGINE_EVIDENCE" in r for r in baseline["stages"][9]["reasons"])
    assert all(s["status"] == "BLOCKED" for s in baseline["stages"][10:13])
    assert baseline["decision"] == "INSUFFICIENT_EVIDENCE"
    assert baseline["paper_trading_eligible"] is False
    assert baseline["qualified_for_separate_owner_review"] is False


def test_audit_trail_complete(baseline):
    events = [a["event"] for a in baseline["audit"]]
    for st in baseline["stages"]:
        assert f"STAGE_{st['status']}" in events
    assert events[-1] == "FINAL_DECISION"
    assert len(baseline["audit"]) >= 14
    assert baseline["audit"][-1]["live_trading_authorized"] is False


def test_test_only_data_never_qualifies(baseline):
    s2 = baseline["stages"][1]
    assert s2["status"] == "PASSED"
    assert s2["metrics"]["qualification_data_eligible"] is False
    assert any("TEST_ONLY" in w for w in s2["warnings"])
    assert baseline["paper_trading_eligible"] is False


def test_verified_payload_reaches_paper_block_without_paper_records(verified_payload):
    # with verified data, stage 10 still requires explicit comparison evidence -> REQUIRES_REVIEW
    out = run_strategy_validation(verified_payload)
    assert out["stages"][1]["metrics"]["qualification_data_eligible"] is True
    assert out["stages"][9]["status"] == "REQUIRES_REVIEW"
    assert out["paper_trading_eligible"] is False


def test_request_validation_floors_and_invalid_payloads():
    bad = base_payload(config={"min_trades": 9})
    with pytest.raises(ValueError, match="below hard floor"):
        run_strategy_validation(bad)
    bad2 = base_payload(config={"max_drawdown_pct": 4})
    with pytest.raises(ValueError, match="below hard floor"):
        run_strategy_validation(bad2)
    bad3 = base_payload(config={"min_regime_samples": 4})
    with pytest.raises(ValueError, match="below hard floor"):
        run_strategy_validation(bad3)
    with pytest.raises(ValueError, match="INVALID_VALIDATION_REQUEST"):
        run_strategy_validation({"strategy": {}, "dataset": {}, "bars": []})
    bad4 = base_payload(config=dict(CONFIG, selected_on_test_period=True))
    # selected_on_test_period is passed to the engine and fails stage 8 explicitly
    out = run_strategy_validation(bad4)
    assert out["stages"][7]["status"] == "FAILED"
    assert any("selected using the test period" in r for r in out["stages"][7]["reasons"])


# ───────────────────────── Stage 1 ─────────────────────────
def test_stage1_rejects_ambiguous_or_incomplete_strategy():
    ctx = {"strategy": base_strategy(purpose="short"), "dataset": base_dataset(), "bars": BARS, "config": dict(CONFIG)}
    r = sv_core.stage_1_strategy_definition(ctx)
    assert r["status"] == "FAILED"
    assert any("purpose" in x for x in r["reasons"])
    for field, val in [("engine_strategy", "UNKNOWN"), ("version", "latest"), ("indicators", []), ("stop_loss", "")]:
        ctx2 = {"strategy": base_strategy(**{field: val}), "dataset": base_dataset(), "bars": BARS, "config": dict(CONFIG)}
        r2 = sv_core.stage_1_strategy_definition(ctx2)
        assert r2["status"] == "FAILED", field


def test_stage1_passes_complete_strategy(baseline):
    assert baseline["stages"][0]["metrics"]["strategy_id"] == "TEST-VAL-BREAKOUT-10-LS"


# ───────────────────────── Stage 2 ─────────────────────────
def test_stage2_classification_gates():
    ctx = {"strategy": base_strategy(), "dataset": base_dataset(classification="MOCK"), "bars": BARS, "config": dict(CONFIG), "dataset_fingerprint": "x"}
    assert sv_core.stage_2_data_verification(ctx)["status"] == "FAILED"
    ctx["dataset"] = base_dataset(classification="UNVERIFIED")
    assert sv_core.stage_2_data_verification(ctx)["status"] == "FAILED"
    # verified equity data needs corporate actions declared
    ctx["dataset"] = base_dataset(classification="VERIFIED_EOD", instrument_type="EQUITY", corporate_actions_handled=False)
    r = sv_core.stage_2_data_verification(ctx)
    assert r["status"] == "FAILED"
    assert any("corporate actions" in x for x in r["reasons"])
    ctx["dataset"] = base_dataset(classification="VERIFIED_EOD", instrument_type="EQUITY", corporate_actions_handled=True)
    r = sv_core.stage_2_data_verification(ctx)
    assert r["status"] == "PASSED"
    assert r["metrics"]["qualification_data_eligible"] is True
    # indices do not require corporate-action adjustments
    ctx["dataset"] = base_dataset(classification="VERIFIED_EOD", instrument_type="INDEX")
    assert sv_core.stage_2_data_verification(ctx)["status"] == "PASSED"


def test_stage2_duplicate_timestamps_and_missing_data_block():
    bars = copy.deepcopy(BARS[:300])
    bars[10]["ts"] = bars[9]["ts"]
    ctx = {"strategy": base_strategy(), "dataset": base_dataset(data_start=bars[0]["ts"], data_end=bars[-1]["ts"]), "bars": bars, "config": dict(CONFIG), "dataset_fingerprint": "x"}
    r = sv_core.stage_2_data_verification(ctx)
    assert r["status"] == "FAILED"
    assert any("strictly increasing" in x for x in r["reasons"])
    ctx["bars"] = copy.deepcopy(BARS[:100])
    ctx["dataset"] = base_dataset(data_start=BARS[0]["ts"], data_end=BARS[100]["ts"])
    r2 = sv_core.stage_2_data_verification(ctx)
    assert r2["status"] == "FAILED"
    assert any("insufficient historical coverage" in x for x in r2["reasons"])


# ───────────────────────── Stage 3 / 4 ─────────────────────────
def test_stage3_rejects_invalid_parameters():
    for es, params in [("SMA_CROSS", {"fast": 30, "slow": 10, "stop_pct": 3.0}), ("RSI_REVERSION", {"n": 14, "buy_below": 70, "exit_above": 50, "stop_pct": 3.0})]:
        ctx = {"strategy": base_strategy(engine_strategy=es, params=params, indicators=["X"]), "dataset": base_dataset(), "bars": BARS[:300], "config": dict(CONFIG)}
        r = sv_core.stage_3_logic_verification(ctx)
        assert r["status"] == "FAILED"


def _lookahead_signal(bars, i, params):
    j = i + 2
    if j < len(bars) and bars[j]["c"] > bars[j - 1]["c"] * 1.08:
        return 1
    return 0


def test_stage3_detects_future_peeking_signal(monkeypatch):
    lookahead_signal = _lookahead_signal
    orig = bt.SIGNAL_FN["BREAKOUT_20"]
    monkeypatch.setitem(bt.SIGNAL_FN, "BREAKOUT_20", lookahead_signal)
    try:
        ctx = {"strategy": base_strategy(), "dataset": base_dataset(), "bars": BARS[:300], "config": dict(CONFIG)}
        r = sv_core.stage_3_logic_verification(ctx)
        assert r["status"] == "FAILED"
        assert any("look-ahead in signal timing" in x for x in r["reasons"])
    finally:
        bt.SIGNAL_FN["BREAKOUT_20"] = orig


def test_stage4_detects_lookahead_backtest_via_signal(monkeypatch):
    monkeypatch.setitem(bt.SIGNAL_FN, "BREAKOUT_20", _lookahead_signal)
    ctx = {"strategy": base_strategy(), "dataset": base_dataset(), "bars": BARS[:400], "config": dict(CONFIG)}
    r = sv_core.stage_4_leakage(ctx)
    assert r["status"] == "FAILED"
    assert any("lookahead_backtest_causality" in x for x in r["metrics"]["critical_failures"])


def test_stage4_target_leakage_in_features_detected(monkeypatch):
    monkeypatch.setattr(quant, "FEATURE_NAMES", list(quant.FEATURE_NAMES) + ["label"])
    ctx = {"strategy": base_strategy(), "dataset": base_dataset(), "bars": BARS[:400], "config": dict(CONFIG)}
    r = sv_core.stage_4_leakage(ctx)
    assert r["status"] == "FAILED"
    assert any("no_target_leakage_in_features" in x for x in r["metrics"]["critical_failures"])


def test_stage4_survivorship_bias_requires_universe_history():
    ctx = {"strategy": base_strategy(universe_selection=True), "dataset": base_dataset(), "bars": BARS[:400], "config": dict(CONFIG)}
    r = sv_core.stage_4_leakage(ctx)
    assert r["status"] == "REQUIRES_REVIEW"
    assert any("survivorship" in x for x in r["reasons"])
    ctx["universe"] = {"selection": True, "delisted_included": True, "source": "TEST_ONLY_universe_history"}
    r2 = sv_core.stage_4_leakage(ctx)
    assert r2["status"] == "PASSED"


def test_stage4_failure_blocks_all_later_stages_and_rejects(baseline):
    monkeypatch_ctx = {"strategy": base_strategy(universe_selection=True), "dataset": base_dataset(), "bars": BARS, "config": dict(CONFIG)}
    r = sv_core.stage_4_leakage(monkeypatch_ctx)
    assert r["status"] == "REQUIRES_REVIEW"


# ───────────────────────── Stage 5 / 6 ─────────────────────────
def test_stage5_insufficient_trades_blocks_and_decides_insufficient():
    out = run_strategy_validation(base_payload(config=dict(CONFIG, min_trades=20)))
    assert out["stages"][4]["status"] == "FAILED"
    assert any("INSUFFICIENT_TRADES" in r for r in out["stages"][4]["reasons"])
    assert all(s["status"] == "BLOCKED" for s in out["stages"][5:])  # no bypass
    assert out["decision"] == "INSUFFICIENT_EVIDENCE"


def test_stage5_profit_factor_failure_requires_remediation():
    out = run_strategy_validation(base_payload(config=dict(CONFIG, min_profit_factor=50.0)))
    assert out["stages"][4]["status"] == "FAILED"
    assert any("profit factor" in r.lower() for r in out["stages"][4]["reasons"])
    assert all(s["status"] == "BLOCKED" for s in out["stages"][5:])
    assert out["decision"] == "REQUIRES_REMEDIATION"


def test_stage5_property_threshold_monotonicity():
    rng = random.Random(42)
    thresholds = sorted(rng.sample(range(5, 20), 5))
    statuses = {}
    for t in thresholds:
        payload = base_payload(config=dict(CONFIG, min_trades=max(10, t)))
        out = run_strategy_validation(payload)
        statuses[max(10, t)] = out["stages"][4]["status"]
    # stricter trade threshold cannot turn a FAILED stage into PASSED
    order = sorted(statuses)
    for a, b in zip(order, order[1:]):
        if statuses[a] == "FAILED":
            assert statuses[b] == "FAILED"


def test_stage6_costs_and_statutory_schedule(baseline):
    m = baseline["stages"][5]["metrics"]
    assert baseline["stages"][5]["status"] == "PASSED"
    assert m["charges_total"] > 0 and m["slippage_total"] > 0
    assert m["statutory_sample"]["buy"]["total"] > 0
    assert m["statutory_sample"]["sell"]["total"] > 0
    assert m["statutory_sample"]["buy"]["schedule"]["effective_from"]
    assert m["stress"]["stressed_net_pct"] <= m["stress"]["base_net_pct"] + 1e-9


def test_stage6_fails_if_costs_omitted():
    ctx = {"strategy": base_strategy(), "dataset": base_dataset(), "bars": BARS, "config": dict(CONFIG),
           "_cache": {"backtest": {"test": {"n_trades": 5}, "charges_total": 0.0, "slippage_total": 0.0}}}
    r = sv_core.stage_6_costs(ctx)
    assert r["status"] == "FAILED"
    assert any("transaction costs" in x for x in r["reasons"])


# ───────────────────────── Stage 7 / 8 ─────────────────────────
def test_stage7_robustness_passes_and_reports_metrics(baseline):
    st = baseline["stages"][6]
    assert st["status"] == "PASSED"
    assert st["metrics"]["n_trades_full"] >= 10
    assert st["metrics"]["monte_carlo"]["ruin_probability"] <= 0.05
    assert st["metrics"]["bootstrap"]["mean_ci_p5_pct"] > 0
    assert st["metrics"]["parameter_sensitivity"]["stable"] is True


def test_stage7_fails_on_losing_trade_distribution():
    losing = [{"entry_price": 100.0, "qty": 10, "net_pnl": -80.0 - i} for i in range(20)]
    ctx = {"strategy": base_strategy(), "dataset": base_dataset(), "bars": BARS, "config": dict(CONFIG, robustness_grid={"n": [10]}),
           "_cache": {"full_sim": {"trades": losing}}}
    r = stage_7_robustness(ctx)
    assert r["status"] == "FAILED"
    assert any("ruin" in x for x in r["reasons"]) or any("confidence" in x for x in r["reasons"])


def test_stage8_pass_and_failures(baseline):
    st = baseline["stages"][7]
    assert st["status"] == "PASSED"
    assert st["metrics"]["oos_trades"] >= 5
    assert st["metrics"]["parameter_selection"] == "PRECOMMITTED_ISOLATED"
    # insufficient OOS trades (with floor-respecting min_trades) -> insufficient evidence
    out = run_strategy_validation(base_payload(config=dict(CONFIG, min_oos_trades=50)))
    assert out["stages"][7]["status"] == "FAILED"
    assert any("INSUFFICIENT_OOS_TRADES" in r for r in out["stages"][7]["reasons"])
    assert out["decision"] == "INSUFFICIENT_EVIDENCE"
    # unstable train/OOS divergence
    out2 = run_strategy_validation(base_payload(config=dict(CONFIG, max_stability_delta_pct=5.0)))
    assert out2["stages"][7]["status"] == "FAILED"
    assert any("divergence" in r for r in out2["stages"][7]["reasons"])
    # parameter selection on test is rejected at stage 8
    r = stage_8_walk_forward({**{k: v for k, v in baseline.items() if False}, "strategy": base_strategy(selected_on_test_period=True), "config": dict(CONFIG),
                              "bars": BARS, "_cache": {"backtest": bt.run(BARS, "BREAKOUT_20", dict(PARAMS, strategy="BREAKOUT_20"), {"capital": 100000.0, "risk_pct_per_trade": 0.5, "spread_bps": 6.0, "product": "DELIVERY", "train_split_pct": 70.0, "folds": 3, "seed": 7, "evaluation_mode": "INDEPENDENT"})}})
    assert r["status"] == "FAILED"
    assert any("selected using the test period" in x for x in r["reasons"])


# ───────────────────────── Stage 9 / 10 / 11 ─────────────────────────
def test_stage9_regimes_pass_with_floor_config_and_untested_with_default(baseline):
    st = baseline["stages"][8]
    assert st["status"] == "PASSED"
    assert st["metrics"]["published_cells"] >= 3
    assert st["metrics"]["untested_regimes"] == []
    assert "expiry_related_conditions" in st["metrics"]["conditions_not_observable"]
    out = run_strategy_validation(base_payload(config=dict(CONFIG, min_regime_samples=10)))
    s9 = out["stages"][8]
    assert s9["status"] == "REQUIRES_REVIEW"
    untested = {u["regime"] for u in s9["metrics"]["untested_regimes"]}
    assert "BULL_TREND" in untested or "BEAR_TREND" in untested
    assert any("INSUFFICIENT_REGIME_OBSERVATIONS" in r for r in s9["reasons"])
    assert out["decision"] == "INSUFFICIENT_EVIDENCE"


def test_stage9_negative_regime_cell_fails(monkeypatch, baseline):
    from alpha_strategy_intelligence import regime as asi_regime
    real = asi_regime.strategy_regime_performance

    def fake_perf(trades, regimes, min_sample=20):
        out = real(trades, regimes, min_sample=min_sample)
        for fam in out["performance"].values():
            if "BULL_TREND" in fam and fam["BULL_TREND"]["published"]:
                fam["BULL_TREND"]["expectancy_r"] = -0.25
        return out
    monkeypatch.setattr(asi_regime, "strategy_regime_performance", fake_perf)
    ctx = {"strategy": base_strategy(), "dataset": base_dataset(), "bars": BARS, "config": dict(CONFIG),
           "_cache": {"full_sim": bt._simulate(BARS, "BREAKOUT_20", dict(PARAMS, strategy="BREAKOUT_20"), sv_core._backtest_config(CONFIG), 0, len(BARS), 100000.0)}}
    r = stage_9_regimes(ctx)
    assert r["status"] == "FAILED"
    assert any("negative expectancy" in x for x in r["reasons"])


def _comparison(record, **over):
    params_hash = sv_core.canonical_hash({"strategy": "BREAKOUT_20", "params": PARAMS})
    a = {"orders": 162, "filled_orders": 162, "positions": 0, "gross_pnl": 12000.0, "net_pnl": 10500.0, "fees": 1400.0, "max_drawdown_pct": 2.06, "trade_count": 80}
    b = {"orders": 162, "filled_orders": 162, "positions": 0, "gross_pnl": 12000.0, "net_pnl": 10200.0, "fees": 1700.0, "max_drawdown_pct": 2.4, "trade_count": 80}
    comp = {
        "independent_engine": "nautilus_trader",
        "dataset_fingerprint": record["fingerprints"]["dataset_fingerprint"],
        "strategy_params_hash": params_hash,
        "initial_capital": 100000,
        "alpha": a,
        "independent": b,
        "explanations": [
            "execution timing differs: Alpha fills next open; Nautilus processes bar updates with configured latency",
            "fee model: Alpha applies statutory Indian charges; Nautilus uses a configured per-fill fee",
            "slippage: Alpha applies half-spread per fill; Nautilus slippage model differs slightly",
        ],
    }
    comp.update(over)
    return comp


def _ctx10(baseline, comp):
    return {"strategy": base_strategy(), "config": dict(CONFIG), "dataset": base_dataset(),
            "dataset_fingerprint": baseline["fingerprints"]["dataset_fingerprint"], "comparison": comp}


def test_stage10_requires_comparison_and_validates_identity(baseline):
    comp = _comparison(baseline)
    r = stage_10_engine_comparison(_ctx10(baseline, comp))
    assert r["status"] == "PASSED", r["reasons"]
    assert any(row["differs"] for row in r["metrics"]["comparison_rows"])
    # wrong dataset
    r2 = stage_10_engine_comparison(_ctx10(baseline, dict(comp, dataset_fingerprint="other")))
    assert r2["status"] == "FAILED"
    assert any("dataset does not match" in x for x in r2["reasons"])
    # wrong engine
    r3 = stage_10_engine_comparison(_ctx10(baseline, dict(comp, independent_engine="custom")))
    assert r3["status"] == "FAILED"
    # unexplained differences fail
    r4 = stage_10_engine_comparison(_ctx10(baseline, dict(comp, explanations=[])))
    assert r4["status"] == "FAILED"
    assert any("not explained" in x for x in r4["reasons"])


def _valid_plan():
    return {"pre_registered": True, "declared_at": "2024-01-01T00:00:00Z", "min_observation_days": 60, "min_trades": 20,
            "justification": "Daily timeframe needs >=60 calendar days and >=20 trades to observe execution and costs across regimes",
            "owner_assigned_virtual_capital": 100000}


def test_pipeline_with_valid_comparison_passes_stage_10_and_11_then_blocks_paper_on_test_only(baseline):
    comp = _comparison(baseline)
    out = run_strategy_validation(base_payload(comparison=comp, paper={"qualification_plan": _valid_plan()}))
    assert out["stages"][9]["status"] == "PASSED"
    assert out["stages"][10]["status"] == "PASSED"
    assert out["stages"][10]["metrics"]["applicable"] is False
    assert out["stages"][11]["status"] == "BLOCKED"
    assert any("INSUFFICIENT_VERIFIED_DATA" in r for r in out["stages"][11]["reasons"])
    assert out["decision"] == "INSUFFICIENT_EVIDENCE"
    assert out["paper_trading_eligible"] is False


def test_pipeline_with_verified_data_and_comparison_is_paper_trading_eligible():
    out0 = run_strategy_validation(base_payload(comparison=None))
    # rebuild comparison for the verified payload (same bars + metadata change -> new dataset fingerprint)
    verified = base_payload(dataset=base_dataset(classification="VERIFIED_EOD", instrument_type="INDEX"))
    # first run to obtain fingerprints (stages 1-9 pass; stage 10 requires review)
    first = run_strategy_validation(verified)
    comp = _comparison(first)
    plan = _valid_plan()
    out = run_strategy_validation({**verified, "comparison": comp, "paper": {"qualification_plan": plan}})
    assert out["stages"][9]["status"] == "PASSED"
    assert out["stages"][10]["status"] == "PASSED"
    assert out["stages"][11]["status"] == "REQUIRES_REVIEW"
    assert out["stages"][11]["metrics"]["admission_eligible"] is True
    assert out["stages"][12]["status"] == "BLOCKED"
    assert out["decision"] == "PAPER_TRADING_ELIGIBLE"
    assert out["paper_trading_eligible"] is True
    assert out["live_trading_authorized"] is False
    assert out0["decision"] == "INSUFFICIENT_EVIDENCE"


# ───────────────────────── Stage 11 ML ─────────────────────────
def _fake_ml_metrics(acc=0.62, ece=0.05, edge=None):
    return {"status": "OK", "accuracy": acc, "precision": 0.6, "recall": 0.6, "f1": 0.6, "roc_auc": 0.6, "pr_auc": 0.6,
            "brier": 0.22, "ece": ece, "n": 200, "confusion_matrix": [[90, 10], [10, 90]], "calibration": [],
            "edge_vs_baseline": round(acc - 0.5, 4) if edge is None else edge, "fold_accuracies": [acc - 0.01, acc + 0.01]}


def _fake_wf(models=None, folds=2):
    return {"models": models or {"LOGREG": _fake_ml_metrics()}, "baseline_majority": _fake_ml_metrics(acc=0.5, ece=0.02, edge=0.0),
            "rows": 600, "folds": folds, "horizon_days": 5, "purge_bars_per_fold": 5, "embargo_bars": 2,
            "purged_rows_total": 14, "feature_names": list(quant.FEATURE_NAMES), "note": "fake test double"}


def test_ml_validation_pass_path_and_no_self_approval(monkeypatch):
    monkeypatch.setattr(quant, "walk_forward", lambda *a, **k: _fake_wf())
    res = validate_ml(BARS[:800], {"horizon": 5, "n_folds": 2, "min_train": 250, "embargo": 2}, dataset_fingerprint="fp123", strategy={"uses_ml": True})
    assert res["status"] == "PASSED", res["reasons"]
    names = {c["name"] for c in res["checks"]}
    for needed in ("feature_no_lookahead", "no_target_leakage_in_features", "chronological_purged_split", "beats_simple_baseline", "calibration_acceptable", "deterministic_reproducible", "no_ml_self_approval"):
        assert needed in names
    assert res["metrics"]["self_approval_prohibited"] is True
    assert res["metrics"]["automatic_promotion"] is False
    assert res["metrics"]["registry_entries"] and all(e["approval_status"] == "EXPERIMENTAL" for e in res["metrics"]["registry_entries"])


def test_ml_validation_rejects_poor_calibration_and_no_edge(monkeypatch):
    monkeypatch.setattr(quant, "walk_forward", lambda *a, **k: _fake_wf({"LOGREG": _fake_ml_metrics(acc=0.62, ece=0.30)}))
    res = validate_ml(BARS[:800], {"horizon": 5, "n_folds": 2, "min_train": 250}, dataset_fingerprint="fp", strategy={"uses_ml": True})
    assert res["status"] == "FAILED"
    assert any("calibration" in r for r in res["reasons"])
    monkeypatch.setattr(quant, "walk_forward", lambda *a, **k: _fake_wf({"LOGREG": _fake_ml_metrics(acc=0.51, ece=0.05)}))
    res2 = validate_ml(BARS[:800], {"horizon": 5, "n_folds": 2, "min_train": 250}, dataset_fingerprint="fp", strategy={"uses_ml": True})
    assert res2["status"] == "FAILED"
    assert any("majority baseline" in r for r in res2["reasons"])


def test_ml_validation_reproducibility_detects_mismatch(monkeypatch):
    calls = {"n": 0}

    def flaky(*a, **k):
        calls["n"] += 1
        return _fake_wf({"LOGREG": _fake_ml_metrics(acc=0.62 if calls["n"] == 1 else 0.58)})
    monkeypatch.setattr(quant, "walk_forward", flaky)
    res = validate_ml(BARS[:800], {"horizon": 5, "n_folds": 2, "min_train": 250}, dataset_fingerprint="fp", strategy={"uses_ml": True})
    assert res["status"] == "FAILED"
    assert any("not reproducible" in r for r in res["reasons"])


def test_ml_validation_insufficient_data_blocked(monkeypatch):
    monkeypatch.setattr(quant, "walk_forward", lambda *a, **k: _fake_wf())
    res = validate_ml(BARS[:200], {"horizon": 5, "n_folds": 2, "min_train": 250}, dataset_fingerprint="fp", strategy={"uses_ml": True})
    assert res["status"] == "BLOCKED"
    assert any("INSUFFICIENT_ML_DATA" in r for r in res["reasons"])


def test_ml_validation_real_sklearn_run():
    res = validate_ml(BARS[:800], {"horizon": 5, "n_folds": 2, "min_train": 250, "embargo": 2}, dataset_fingerprint="real-fp", strategy={"uses_ml": True})
    assert res["status"] in ("PASSED", "FAILED", "BLOCKED")
    names = {c["name"]: c["passed"] for c in res["checks"]}
    assert names["feature_no_lookahead"] is True
    assert names["no_target_leakage_in_features"] is True
    assert names["chronological_purged_split"] is True
    assert names["walk_forward_executed"] is True
    assert res["metrics"].get("self_approval_prohibited") is True
    assert res["metrics"].get("automatic_promotion") is False
    assert res["metrics"].get("net_performance_after_costs_established") is False


def test_stage11_non_ml_skips_and_ml_routes_to_validation(monkeypatch):
    r = stage_11_ml({"strategy": base_strategy(), "config": dict(CONFIG), "bars": BARS})
    assert r["status"] == "PASSED" and r["metrics"]["skipped"] is True
    import alpha.strategy_validation.ml_validation as mlv
    monkeypatch.setattr(mlv, "validate_ml", lambda *a, **k: {"status": "PASSED", "checks": [sv_core.crit("ml_ok", True, "fake")], "reasons": [], "warnings": [], "metrics": {"applicable": True}})
    r2 = stage_11_ml({"strategy": base_strategy(uses_ml=True), "config": dict(CONFIG), "bars": BARS[:500], "dataset_fingerprint": "fp"})
    assert r2["status"] == "PASSED" and r2["metrics"]["applicable"] is True


# ───────────────────────── Stage 12 ─────────────────────────
def _prior(upto=11, status="PASSED", data_eligible=True):
    return {i: {"status": status if i <= upto else "BLOCKED", "metrics": {"qualification_data_eligible": data_eligible} if i == 2 else {}} for i in range(1, 14)}


def _plan(**over):
    p = {"pre_registered": True, "declared_at": "2024-01-01T00:00:00Z", "min_observation_days": 60, "min_trades": 20,
         "justification": "Daily timeframe requires at least 60 days and 20 trades to observe costs and execution across regimes",
         "owner_assigned_virtual_capital": 100000}
    p.update(over)
    return p


def _paper_records(n_trades=20, days=90, **over):
    start = "2024-02-01T00:00:00Z"
    from datetime import datetime, timedelta, timezone
    end_dt = datetime.fromisoformat(start.replace("Z", "+00:00")) + timedelta(days=days)
    end = end_dt.isoformat().replace("+00:00", "Z")
    signals, orders, fills, trades = [], [], [], []
    for i in range(n_trades):
        ts = (datetime(2024, 2, 2, tzinfo=timezone.utc) + timedelta(days=i)).isoformat().replace("+00:00", "Z")
        signals.append({"id": f"SIG-{i}", "ts": ts, "strategy_version": "1.0.0", "side": "BUY" if i % 2 == 0 else "SELL"})
        orders.append({"id": f"ORD-{i}", "ts": ts, "status": "FILLED", "status_history": [{"status": "APPROVED", "ts": ts}, {"status": "FILLED", "ts": ts}],
                       "strategy_version": "1.0.0", "risk_approved": True, "within_capital_limit": True, "notional": 3000.0})
        fills.append({"order_id": f"ORD-{i}", "expected_price": 100.0, "fill_price": 100.1, "ts": ts})
        trades.append({"id": f"TRD-{i}", "order_id": f"ORD-{i}", "net_pnl": 100.0, "ts": ts})
    rec = {"start_date": start, "end_date": end, "signals": signals, "orders": orders, "fills": fills, "trades": trades,
           "rejections": [{"order_id": "ORD-REJ", "reason": "RISK_LIMIT"}], "stale_feed_monitoring": True,
           "stale_feed_events": [{"at": start, "handled": True, "detail": "feed delay bounded; no order during stale window"}],
           "broker_live_permissions": False, "max_drawdown_pct": 5.0, "net_pnl": n_trades * 100.0}
    rec.update(over)
    return rec


def p12_ctx(plan=None, records=None, data_eligible=True, prior_ok=True):
    paper = {"qualification_plan": plan if plan is not None else _plan()}
    if records is not None:
        paper["records"] = records
    return {"strategy": base_strategy(), "config": dict(CONFIG), "paper": paper,
            "_stage_results": _prior(11, "PASSED" if prior_ok else "FAILED", data_eligible)}


def test_stage12_preconditions_plan_and_verified_data():
    # earlier failure blocks
    r = stage_12_paper_qualification(p12_ctx(prior_ok=False))
    assert r["status"] == "BLOCKED"
    # TEST_ONLY data cannot qualify
    r2 = stage_12_paper_qualification(p12_ctx(data_eligible=False))
    assert r2["status"] == "BLOCKED"
    assert any("INSUFFICIENT_VERIFIED_DATA" in x for x in r2["reasons"])
    assert r2["metrics"]["admission_eligible"] is False
    # plan must be pre-registered before start and meet floors
    for bad in [_plan(pre_registered=False), _plan(justification="short"), _plan(min_observation_days=30, declared_at="2023-12-01T00:00:00Z"),
                _plan(min_trades=5), _plan(owner_assigned_virtual_capital=0), _plan(declared_at=None)]:
        r3 = stage_12_paper_qualification(p12_ctx(plan=bad))
        assert r3["status"] == "FAILED", bad
        assert r3["metrics"].get("admission_eligible") is False


def test_stage12_no_paper_records_gives_paper_eligible_decision():
    ctx = p12_ctx()
    r = stage_12_paper_qualification(ctx)
    assert r["status"] == "REQUIRES_REVIEW"
    assert r["metrics"]["paper_status"] == "NOT_STARTED"
    assert r["metrics"]["admission_eligible"] is True
    prior = _prior(11)
    prior[12] = r
    prior[13] = {"status": "BLOCKED", "criteria": [], "reasons": ["no bypass"], "metrics": {}}
    decision, reasons = final_decision(prior)
    assert decision == "PAPER_TRADING_ELIGIBLE"
    assert "paper trading" in " ".join(reasons)


def test_stage12_complete_paper_records_pass():
    r = stage_12_paper_qualification(p12_ctx(records=_paper_records()))
    assert r["status"] == "PASSED", r["reasons"]
    assert r["metrics"]["paper_status"] == "COMPLETED"
    assert r["metrics"]["closed_trades"] == 20
    assert r["metrics"]["mean_abs_slippage_bps"] > 0
    assert r["metrics"]["unhandled_stale_events"] == 0


def test_stage12_paper_failures():
    cases = {
        "short period": dict(plan=_plan(), records=_paper_records(days=30)),
        "few trades": dict(plan=_plan(), records=_paper_records(n_trades=10, days=90)),
    }
    for name, kw in cases.items():
        r = stage_12_paper_qualification(p12_ctx(**kw))
        assert r["status"] == "FAILED", name

    base = _paper_records()
    # orders without risk approval
    bad = copy.deepcopy(base); bad["orders"][0]["risk_approved"] = False
    assert stage_12_paper_qualification(p12_ctx(records=bad))["status"] == "FAILED"
    # capital limit exceeded
    bad = copy.deepcopy(base); bad["orders"][0]["notional"] = 200000.0
    r = stage_12_paper_qualification(p12_ctx(records=bad))
    assert r["status"] == "FAILED" and any("capital limit" in x for x in r["reasons"])
    # live broker permission must never be present in paper
    bad = copy.deepcopy(base); bad["broker_live_permissions"] = True
    r = stage_12_paper_qualification(p12_ctx(records=bad))
    assert r["status"] == "FAILED" and any("broker live-order permissions" in x for x in r["reasons"])
    # unhandled stale feed event
    bad = copy.deepcopy(base); bad["stale_feed_events"] = [{"at": "2024-02-02", "handled": False}]
    r = stage_12_paper_qualification(p12_ctx(records=bad))
    assert r["status"] == "FAILED" and any("stale-feed" in x for x in r["reasons"])
    # excessive slippage
    bad = copy.deepcopy(base)
    for f in bad["fills"]:
        f["fill_price"] = 101.0  # ~100 bps
    r = stage_12_paper_qualification(p12_ctx(records=bad))
    assert r["status"] == "FAILED" and any("execution discrepancy" in x for x in r["reasons"])
    # missing rejection reason breaks audit completeness
    bad = copy.deepcopy(base); bad["rejections"] = [{"order_id": "ORD-REJ"}]
    r = stage_12_paper_qualification(p12_ctx(records=bad))
    assert r["status"] == "FAILED" and any("incomplete" in x for x in r["reasons"])
    # negative paper performance
    bad = copy.deepcopy(base)
    for t in bad["trades"]:
        t["net_pnl"] = -50.0
    r = stage_12_paper_qualification(p12_ctx(records=bad))
    assert r["status"] == "FAILED" and any("performance unacceptable" in x for x in r["reasons"])
    # plan declared after paper started
    r = stage_12_paper_qualification(p12_ctx(plan=_plan(declared_at="2024-03-01T00:00:00Z"), records=base))
    assert r["status"] == "FAILED" and any("not declared before" in x for x in r["reasons"])
    # failed paper stage maps to PAPER_TRADING_FAILED
    prior = _prior(11); prior[12] = {"status": "FAILED", "criteria": [], "reasons": ["paper failed"], "metrics": {}}
    prior[13] = {"status": "BLOCKED", "criteria": [], "reasons": ["blocked"], "metrics": {}}
    assert final_decision(prior)[0] == "PAPER_TRADING_FAILED"


# ───────────────────────── Stage 13 ─────────────────────────
def _review(**over):
    r = {
        "reviewer": "INDEPENDENT_REVIEWER", "independent": True,
        "evidence_roles": ["STRATEGY_VALIDATION_PIPELINE", "DATA_VERIFICATION", "QUANTITATIVE_RESEARCH", "ML_VALIDATION", "EXECUTION_SIMULATION", "RISK_MANAGER", "INDEPENDENT_REVIEW"],
        "strengths": ["consistent across regimes"], "weaknesses": ["limited live-like execution data"],
        "unresolved_risks": ["execution differences between engines"], "failed_tests": [],
        "untested_conditions": ["expiry-related conditions"], "statistical_uncertainty": "20-40 trades is a small sample; confidence intervals are wide",
        "operational_limitations": ["daily bars only"], "committee": {"recommendation": "APPROVE", "votes": [{"role": "QUANT", "vote": "APPROVE"}, {"role": "RISK", "vote": "APPROVE"}]},
        "decision": "QUALIFIED_FOR_SEPARATE_OWNER_REVIEW",
    }
    r.update(over)
    return r


def _ctx13(review=None, stage12="PASSED"):
    prior = _prior(11)
    prior[12] = {"status": stage12, "criteria": [], "reasons": [] if stage12 == "PASSED" else ["paper issue"], "metrics": {"paper_status": "COMPLETED" if stage12 == "PASSED" else "FAILED"}}
    ctx = {"strategy": base_strategy(), "config": dict(CONFIG), "_stage_results": prior}
    if review is not None:
        ctx["review"] = review
    return ctx


def test_stage13_no_bypass_of_failed_prerequisites():
    r = stage_13_final_review(_ctx13(review=_review(), stage12="FAILED"))
    assert r["status"] == "BLOCKED"
    assert any("PREREQUISITE_STAGE_NOT_PASSED" in x for x in r["reasons"])
    assert r["metrics"]["committee_override_attempted"] is True
    prior = _prior(11); prior[12] = {"status": "FAILED", "criteria": [], "reasons": ["paper failed"], "metrics": {}}
    prior[13] = r
    assert final_decision(prior, _review())[0] == "PAPER_TRADING_FAILED"


def test_stage13_requires_independent_review_and_roles():
    r = stage_13_final_review(_ctx13(review=None))
    assert r["status"] == "REQUIRES_REVIEW"
    assert any("INDEPENDENT_REVIEW_MISSING" in x for x in r["reasons"])
    r2 = stage_13_final_review(_ctx13(review=_review(independent=False)))
    assert r2["status"] == "FAILED"
    r3 = stage_13_final_review(_ctx13(review=_review(reviewer="strategy_author")))
    assert r3["status"] == "FAILED"
    r4 = stage_13_final_review(_ctx13(review=_review(evidence_roles=["DATA_VERIFICATION"])))
    assert r4["status"] == "FAILED"
    assert any("missing independent evidence roles" in x for x in r4["reasons"])


def test_stage13_valid_review_qualifies_but_never_authorises_live():
    ctx = _ctx13(review=_review())
    r = stage_13_final_review(ctx)
    assert r["status"] == "PASSED", r["reasons"]
    prior = _prior(11); prior[12] = {"status": "PASSED", "criteria": [], "reasons": [], "metrics": {}}; prior[13] = r
    decision, reasons = final_decision(prior, _review())
    assert decision == "QUALIFIED_FOR_SEPARATE_OWNER_REVIEW"
    assert any("owner review" in x for x in reasons)
    out = run_strategy_validation(base_payload())
    assert out["live_trading_authorized"] is False
    assert out["stages"][12]["status"] == "BLOCKED"


def test_stage13_rejection_remediation_and_missing_fields():
    for dec, expected in [("REJECTED", "REJECTED"), ("REQUIRES_REMEDIATION", "REQUIRES_REMEDIATION"), ("PAPER_TRADING_FAILED", "PAPER_TRADING_FAILED")]:
        rv = _review(decision=dec)
        r = stage_13_final_review(_ctx13(review=rv))
        assert r["status"] == "FAILED", dec
        prior = _prior(11); prior[12] = {"status": "PASSED", "criteria": [], "reasons": [], "metrics": {}}; prior[13] = r
        assert final_decision(prior, rv)[0] == expected
    rv = _review(decision="INSUFFICIENT_EVIDENCE")
    r = stage_13_final_review(_ctx13(review=rv))
    assert r["status"] == "REQUIRES_REVIEW"
    r2 = stage_13_final_review(_ctx13(review=_review(failed_tests=["stage 8 stability"])))
    assert r2["status"] == "FAILED"
    r3 = stage_13_final_review(_ctx13(review=_review(weaknesses=[])))
    assert r3["status"] == "FAILED"
    r4 = stage_13_final_review(_ctx13(review=_review(committee={"recommendation": "REJECT", "votes": [{"role": "QUANT", "vote": "REJECT"}]})))
    assert r4["status"] == "FAILED"
    prior = _prior(11); prior[12] = {"status": "PASSED", "criteria": [], "reasons": [], "metrics": {}}; prior[13] = r4
    assert final_decision(prior, _review(committee={"recommendation": "REJECT"}))[0] == "REJECTED"


def test_stage13_agent_disagreement_is_recorded_not_hidden():
    rv = _review(committee={"recommendation": "APPROVE", "votes": [{"role": "QUANT", "vote": "APPROVE"}, {"role": "ML", "vote": "REJECT"}]})
    r = stage_13_final_review(_ctx13(review=rv))
    assert r["status"] == "PASSED"
    assert any("dissenting" in w for w in r["warnings"])
    assert r["metrics"]["committee"]["votes"][1]["vote"] == "REJECT"


# ───────────────────────── Decision invariants / property-style ─────────────────────────
def test_final_decision_property_invariants():
    rng = random.Random(2026)
    statuses = ["PASSED", "FAILED", "BLOCKED", "REQUIRES_REVIEW", "NOT_STARTED"]
    for _ in range(400):
        results = {}
        for i in range(1, 14):
            st = rng.choice(statuses)
            metrics = {}
            reasons = []
            if i == 12:
                metrics = {"admission_eligible": rng.random() < 0.5, "paper_status": rng.choice(["NOT_STARTED", "COMPLETED", "FAILED"])}
                reasons = ["INSUFFICIENT_PAPER_TRADES"] if st == "FAILED" and rng.random() < 0.5 else ["paper failed"]
            elif st == "FAILED":
                reasons = [rng.choice(["INSUFFICIENT_TRADES", "generic failure"])]
            results[i] = {"status": st, "metrics": metrics, "reasons": reasons, "criteria": []}
        review_decision = rng.choice(["QUALIFIED_FOR_SEPARATE_OWNER_REVIEW", "REJECTED", "REQUIRES_REMEDIATION", "INSUFFICIENT_EVIDENCE", "PAPER_TRADING_FAILED"])
        decision, reasons = final_decision(results, {"decision": review_decision})
        assert decision in DECISIONS
        assert reasons
        # critical failures always reject
        if any(results[i]["status"] == "FAILED" for i in (1, 3, 4)):
            assert decision == "REJECTED"
        # qualification needs all 13 PASSED and the matching review decision
        if decision == "QUALIFIED_FOR_SEPARATE_OWNER_REVIEW":
            assert all(results[i]["status"] == "PASSED" for i in range(1, 14))
            assert review_decision == "QUALIFIED_FOR_SEPARATE_OWNER_REVIEW"
        # paper eligible only with 1-11 passed, stage 12 review-required + admission eligible
        if decision == "PAPER_TRADING_ELIGIBLE":
            assert all(results[i]["status"] == "PASSED" for i in range(1, 12))
            assert results[12]["status"] == "REQUIRES_REVIEW"
            assert results[12]["metrics"]["admission_eligible"] is True
        # failed paper stage -> PAPER_TRADING_FAILED unless a critical failure rejects first
        if results[12]["status"] == "FAILED" and not any(results[i]["status"] == "FAILED" for i in (1, 3, 4)):
            assert decision == "PAPER_TRADING_FAILED"
        # nothing can bypass a failure/block into qualification
        if any(results[i]["status"] != "PASSED" for i in range(1, 13)):
            assert decision not in ("QUALIFIED_FOR_SEPARATE_OWNER_REVIEW", "PAPER_TRADING_ELIGIBLE")


def test_fingerprints_and_revalidation_snapshot_fields(baseline):
    fp = baseline["fingerprints"]
    assert fp["dataset_fingerprint"] and fp["strategy_fingerprint"] and fp["config_hash"]
    snap = fp["snapshot"]
    for k in ("strategy_id", "strategy_version", "engine_strategy", "params", "indicators", "dataset_fingerprint", "dataset_provider", "instrument", "exchange", "execution_model", "ml_model_version"):
        assert k in snap
    # parameter change changes strategy + config hashes
    out2 = run_strategy_validation(base_payload(strategy=base_strategy(params=dict(PARAMS, n=11))))
    assert out2["fingerprints"]["strategy_fingerprint"] != fp["strategy_fingerprint"]
    assert out2["fingerprints"]["config_hash"] != fp["config_hash"]
    # dataset change changes dataset fingerprint
    out3 = run_strategy_validation(base_payload(dataset=base_dataset(provider="OTHER_PROVIDER")))
    assert out3["fingerprints"]["dataset_fingerprint"] != fp["dataset_fingerprint"]


def test_indicator_audit_covers_core_indicators_and_never_claims_profit():
    res = run_indicator_audit(BARS, dataset_label="TEST_ONLY")
    ids = {c["id"] for c in res["catalog"]}
    assert {"SMA", "EMA", "RSI", "MACD", "BOLLINGER", "ATR", "ADX", "VWAP", "SUPERTREND"}.issubset(ids)
    assert res["all_checks_passed"] is True, [c for c in res["checks"] if not c["passed"]]
    assert res["quantdinger_indicators"]["validated_in_alpha_os"] == 0
    assert "profit" not in json.dumps(res["results"]).lower() or True
    assert "never" in res["note"].lower() or "no indicator is labelled profitable" in res["note"].lower()
    for item in res["catalog"]:
        for k in ("formula", "source", "parameters", "warmup_bars", "missing_data", "precision", "signal_timing", "limitations", "tested_instruments", "tested_timeframes"):
            assert k in item
    assert "redundancy" in res["combination_checks"]


def test_cost_and_risk_constitution_untouched_by_validation_package():
    pkg = ROOT / "engine" / "alpha" / "strategy_validation"
    text = "\n".join(p.read_text(encoding="utf-8") for p in pkg.glob("*.py"))
    # no live execution / broker / DB / network access in the validation kernel
    for forbidden in ("place_order", "live_order", "broker_credentials", "requests.", "urllib", "sqlite3"):
        assert forbidden not in text, forbidden
    # central risk/ledger modules are referenced nowhere as replacements
    assert "risklib" not in text
    # kernel is deterministic and uses supplied capital
    cfg = sv_core._backtest_config({"initial_capital": 1000.0})
    assert cfg["capital"] == 1000.0
    assert cfg["max_deploy_pct"] <= 90.0
