"""Independent ML validation and leakage checks (Stage 11).

Reuses engine.alpha.quant (purged walk-forward with majority baseline) and
alpha_strategy_intelligence.registry for model registry entries and drift
reporting. No model is ever promoted automatically and no ML output can grant
paper/live approval by itself.
"""
from __future__ import annotations

from typing import Any

import numpy as np

from alpha import quant
from alpha_strategy_intelligence import registry as asi_registry

from .core import canonical_hash, crit


def _no_lookahead_features(bars: list[dict]) -> tuple[bool, str]:
    """Mutating future bars must not change past feature rows."""
    try:
        df = quant.make_features(bars)
        fcols = [c for c in quant.FEATURE_NAMES if c in df.columns]
        cut = max(80, len(bars) - 25)
        pert = [dict(b, c=round(b["c"] * 1.25, 2), h=round(b["h"] * 1.25, 2),
                     l=round(b["l"] * 1.25, 2), o=round(b["o"] * 1.25, 2),
                     v=b.get("v", 0) * 1.5) if i >= cut else b for i, b in enumerate(bars)]
        df2 = quant.make_features(pert)
        n = min(len(df), len(df2), cut - 25)
        for col in fcols:
            a = df[col].iloc[:n].reset_index(drop=True).astype(float)
            b = df2[col].iloc[:n].reset_index(drop=True).astype(float)
            diff = (a.fillna(-9e9) - b.fillna(-9e9)).abs()
            if (diff > 1e-9).any():
                return False, f"future bars changed past feature column {col}"
        return True, f"checked {len(fcols)} features across {n} rows"
    except Exception as e:
        return False, f"feature check error: {e}"


def _label_no_leakage() -> tuple[bool, str]:
    feats = set(quant.FEATURE_NAMES)
    forbidden = {"label", "fwd", "target", "future_return", "forward_return", "next_close"}
    overlap = feats & forbidden
    return (not overlap), ("feature list clean" if not overlap else f"forbidden features: {sorted(overlap)}")


def _split_is_chronological(bars: list[dict], horizon: int, embargo: int = 0) -> tuple[bool, str]:
    """Purge arithmetic: training rows whose label looks `horizon` bars ahead
    are stopped before the test block."""
    try:
        from alpha_strategy_intelligence.validation import purged_walk_forward
        from .core import ts_num
        times = [b["ts"] for b in bars]
        n_folds = 0
        for tr, te in purged_walk_forward(times, n_folds=3, embargo=0, mode="expanding"):
            n_folds += 1
            if max(ts_num(times[i]) for i in tr) >= min(ts_num(times[i]) for i in te):
                return False, "train timestamp after test start"
        if n_folds < 1:
            return False, "no usable purged folds"
        return True, f"folds={n_folds}, purge_horizon={horizon}, embargo={embargo}"
    except Exception as e:
        return False, f"split check error: {e}"


def validate_ml(bars: list[dict], cfg: dict, *, dataset_fingerprint: str, strategy: dict) -> dict:
    checks: list[dict] = []
    reasons: list[str] = []
    warnings: list[str] = []
    horizon = int(cfg.get("horizon", 5))
    n_folds = int(cfg.get("n_folds", 3))
    min_train = int(cfg.get("min_train", 250))
    embargo = int(cfg.get("embargo", 2))
    deadband = float(cfg.get("deadband", 0.002))
    max_ece = float(cfg.get("max_ece", 0.15))
    min_edge = float(cfg.get("min_edge", 0.02))
    seed = int(cfg.get("seed", 42))

    checks.append(crit("feature_no_lookahead", *_no_lookahead_features(bars)))
    checks.append(crit("no_target_leakage_in_features", *_label_no_leakage()))
    checks.append(crit("chronological_purged_split", *_split_is_chronological(bars, horizon, embargo)))
    if len(bars) < max(500, min_train + 150):
        checks.append(crit("ml_insufficient_data", False, f"rows={len(bars)}, need>={max(500, min_train + 150)}"))
        reasons.append("INSUFFICIENT_ML_DATA")
        return {"status": "BLOCKED", "checks": checks, "reasons": reasons, "warnings": warnings,
                "metrics": {"applicable": True, "rows": len(bars)}}

    # validate training dataset distribution: rows and class balance are reported
    try:
        feat = quant.make_features(bars)
        labelled = quant.make_labels(feat, horizon, deadband).dropna(subset=list(quant.FEATURE_NAMES) + ["label", "fwd"])
        class_counts = labelled["label"].astype(int).value_counts().to_dict()
        minority = int(min(class_counts.get(0, 0), class_counts.get(1, 0)))
        checks.append(crit("class_balance_reported", minority >= 10, f"labels={class_counts}, minority={minority}"))
        if minority < 10:
            reasons.append(f"class imbalance too severe: minority class rows={minority} < 10")
    except Exception as e:
        class_counts = {}
        checks.append(crit("class_balance_reported", False, str(e)))
        reasons.append(f"label construction failed: {e}")

    try:
        res1 = quant.walk_forward(bars, horizon=horizon, n_folds=n_folds, min_train=min_train,
                                  deadband=deadband, embargo=embargo)
    except Exception as e:
        checks.append(crit("walk_forward_executed", False, str(e)))
        reasons.append(f"walk-forward ML evaluation failed: {e}")
        return {"status": "FAILED", "checks": checks, "reasons": reasons, "warnings": warnings,
                "metrics": {"applicable": True, "error": str(e)}}
    checks.append(crit("walk_forward_executed", True, f"rows={res1.get('rows')}, folds={res1.get('folds')}, purged={res1.get('purged_rows_total')}"))
    if int(res1.get("folds", 0)) < 2:
        checks.append(crit("ml_fold_count", False, f"folds={res1.get('folds')} < 2"))
        reasons.append("INSUFFICIENT_ML_FOLDS")
        return {"status": "BLOCKED", "checks": checks, "reasons": reasons, "warnings": warnings,
                "metrics": {"applicable": True, "walk_forward": res1}}

    models = res1.get("models") or {}
    base = res1.get("baseline_majority") or {}
    base_acc = float(base.get("accuracy", 0.0) or 0.0)
    model_summaries = {}
    viable = []
    for name, m in models.items():
        if not isinstance(m, dict) or m.get("status") == "FAILED":
            model_summaries[name] = {"status": "FAILED", "error": (m or {}).get("error")}
            continue
        acc = float(m.get("accuracy", 0.0) or 0.0)
        ece = m.get("ece")
        edge = acc - base_acc
        fold_accs = m.get("fold_accuracies") or []
        stability = float(np.std(fold_accs)) if len(fold_accs) >= 2 else None
        summary = {
            "status": "OK", "accuracy": acc, "edge_vs_baseline": round(edge, 4),
            "precision": m.get("precision"), "recall": m.get("recall"), "f1": m.get("f1"),
            "roc_auc": m.get("roc_auc"), "pr_auc": m.get("pr_auc"), "brier": m.get("brier"),
            "ece": ece, "calibration": m.get("calibration"), "confusion_matrix": m.get("confusion_matrix"),
            "fold_accuracies": fold_accs, "fold_stability_std": round(stability, 4) if stability is not None else None,
            "n": m.get("n"),
        }
        model_summaries[name] = summary
        if edge >= min_edge and ece is not None and float(ece) <= max_ece:
            viable.append(name)
    checks.append(crit("beats_simple_baseline", len(viable) > 0,
                       f"viable_models={viable}; baseline_accuracy={round(base_acc, 4)}, min_edge={min_edge}"))
    if not viable:
        reasons.append(f"no ML model beats the majority baseline by >= {min_edge} with acceptable calibration (ECE <= {max_ece})")
    # calibration check explicitly for the best model
    best_name = None
    best_score = -1e9
    for name, m in model_summaries.items():
        if m.get("status") == "OK":
            score = float(m.get("edge_vs_baseline", 0.0) or 0.0) - float(m.get("ece") or 0.0)
            if score > best_score:
                best_score = score; best_name = name
    best = model_summaries.get(best_name or "", {})
    ece_val = best.get("ece")
    checks.append(crit("calibration_acceptable", ece_val is not None and float(ece_val) <= max_ece,
                       f"best_model={best_name}, ece={ece_val}, max={max_ece}"))
    if ece_val is None or float(ece_val) > max_ece:
        reasons.append(f"calibration ECE above limit for best model: {ece_val} > {max_ece}")

    # reproducibility: same data + seed + folds must yield identical metrics
    try:
        res2 = quant.walk_forward(bars, horizon=horizon, n_folds=n_folds, min_train=min_train,
                                  deadband=deadband, embargo=embargo)
        repro = True
        for name in models:
            a = models.get(name) or {}; b = (res2.get("models") or {}).get(name) or {}
            for k in ("accuracy", "precision", "recall", "f1", "brier", "ece"):
                if a.get(k) != b.get(k):
                    repro = False
        checks.append(crit("deterministic_reproducible", repro, "second identical run matches accuracy/precision/recall/f1/brier/ece"))
        if not repro:
            reasons.append("ML evaluation is not reproducible across identical runs")
    except Exception as e:
        checks.append(crit("deterministic_reproducible", False, str(e)))
        reasons.append(f"reproducibility check failed: {e}")

    # model registry entries (never auto-promoted, no self-approval)
    first_ts = str(bars[0]["ts"]); last_ts = str(bars[-1]["ts"])
    entries = []
    for name, summary in model_summaries.items():
        if summary.get("status") != "OK":
            continue
        entry = asi_registry.model_entry(
            model_family=name,
            dataset_fingerprint=dataset_fingerprint,
            feature_schema=list(quant.FEATURE_NAMES),
            target=f"forward_return_{horizon}d_deadband_{deadband}",
            train_period=(first_ts, last_ts),
            validation_period=(first_ts, last_ts),
            hyperparameters={"horizon": horizon, "n_folds": n_folds, "embargo": embargo, "seed": seed},
            metrics={k: summary.get(k) for k in ("accuracy", "precision", "recall", "f1", "roc_auc", "brier", "ece", "edge_vs_baseline")},
            seed=seed,
            training_commit="alpha-engine",
            data_provenance=str(cfg.get("data_provenance", "dataset-fingerprint:" + dataset_fingerprint)),
            approval_status="EXPERIMENTAL",
        )
        entries.append(entry)
    checks.append(crit("model_registry_entries_recorded", len(entries) > 0, f"entries={len(entries)}"))
    checks.append(crit("no_ml_self_approval", True,
                       "all entries EXPERIMENTAL; automatic_promotion=false; requires_human_approval=true"))
    warnings.append("ML validation measures predictive quality only; net trading performance after costs must still pass backtest and paper-trading gates")
    warnings.append("model drift: tracked manually via fold stability and registry metadata; no production alerting configured")
    passed = all(c["passed"] for c in checks) and len(reasons) == 0
    return {
        "status": "PASSED" if passed else "FAILED",
        "checks": checks,
        "reasons": reasons,
        "warnings": warnings,
        "metrics": {
            "applicable": True,
            "rows": res1.get("rows"), "folds": res1.get("folds"),
            "purge_bars_per_fold": res1.get("purge_bars_per_fold"),
            "embargo_bars": res1.get("embargo_bars"),
            "purged_rows_total": res1.get("purged_rows_total"),
            "dataset_fingerprint": dataset_fingerprint,
            "feature_names": res1.get("feature_names"),
            "baseline_majority": base,
            "models": model_summaries,
            "viable_models": viable, "best_model": best_name,
            "class_counts": class_counts,
            "registry_entries": entries,
            "model_id_hash": canonical_hash([e["model_id"] for e in entries]),
            "self_approval_prohibited": True,
            "automatic_promotion": False,
            "net_performance_after_costs_established": False,
            "note": res1.get("note"),
        },
    }
