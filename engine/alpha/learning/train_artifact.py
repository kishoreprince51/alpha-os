"""Reproducible model training with a persisted artifact and registry lineage.

This module turns the existing walk-forward *evaluation* into an actual
*training* pipeline that produces an inspectable model artifact, a dataset
fingerprint and a registry record — the evidence the A–Z audit found missing
(no model artifact, `/api/models` empty, no champion/challenger comparison).

Design rules (deliberate, matching the audit's constraints):

  * Chronological split only — never random. Training rows whose forward label
    overlaps the test window are PURGED and an EMBARGO gap is dropped, so no
    future information leaks into training.
  * The dataset fingerprint is a SHA-256 over the exact OHLCV rows plus the
    label parameters, so a training run is reproducible from its record.
  * Every version is registered EXPERIMENTAL. Promotion is an explicit,
    evidence-gated human workflow (see model_registry); nothing here auto-
    activates a model or touches live/risk policy.
  * A champion/challenger comparison is a *recommendation*. A challenger must
    beat the incumbent by a margin on out-of-sample accuracy AND have an
    adequate sample to be recommended; otherwise it is rejected and the
    incumbent is retained (rollback-safe by construction).
"""

from __future__ import annotations

import hashlib
import json
import os
import pickle
from datetime import datetime, timezone

import numpy as np

from ..quant import FEATURE_NAMES, _metrics, _models, make_features, make_labels
from ..model_registry import ModelRegistry

FEATURE_VERSION = "features-v1"
MIN_TRAIN_ROWS = 200
MIN_TEST_ROWS = 60
DEFAULT_HORIZON = 5
DEFAULT_DEADBAND = 0.002
DEFAULT_EMBARGO = 2
# A challenger must beat the champion by this much OOS accuracy to be recommended.
CHALLENGER_MARGIN = 0.02


def _utc() -> str:
    return datetime.now(timezone.utc).isoformat()


def dataset_fingerprint(bars: list[dict], horizon: int, deadband: float) -> str:
    """Stable SHA-256 of the exact dataset + label parameters."""
    payload = {
        "rows": [
            [
                str(b["ts"]),
                float(b["o"]),
                float(b["h"]),
                float(b["l"]),
                float(b["c"]),
                float(b["v"]),
            ]
            for b in sorted(bars, key=lambda x: str(x["ts"]))
        ],
        "horizon": horizon,
        "deadband": deadband,
        "feature_version": FEATURE_VERSION,
        "feature_names": FEATURE_NAMES,
    }
    blob = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(blob).hexdigest()


def build_dataset(bars: list[dict], horizon: int = DEFAULT_HORIZON,
                  deadband: float = DEFAULT_DEADBAND):
    """Return (usable_df, fingerprint, dropped_last_rows)."""
    feat = make_features(bars)
    df = make_labels(feat, horizon, deadband)
    usable = df.dropna(subset=["label"]).dropna(subset=FEATURE_NAMES).reset_index(drop=True)
    return usable, dataset_fingerprint(bars, horizon, deadband), horizon


def purged_chronological_split(n_rows: int, train_frac: float, horizon: int,
                               embargo: int = DEFAULT_EMBARGO):
    """Index ranges with purge + embargo between train and test.

    Returns (train_end_exclusive, test_start) so that
        train = [0, train_end)
        test  = [test_start, n_rows)
    and train_end + horizon + embargo <= test_start.
    """
    raw_train_end = int(n_rows * train_frac)
    test_start = min(n_rows, raw_train_end + horizon + embargo)
    return raw_train_end, test_start


def _artifact_bytes(model) -> bytes:
    return pickle.dumps(model, protocol=pickle.HIGHEST_PROTOCOL)


def train_one(usable, train_end: int, test_start: int, model_name: str,
              seed: int = 42) -> dict:
    """Train one named model on the purged split and measure OOS performance."""
    X = usable[FEATURE_NAMES].values.astype(float)
    y = usable["label"].astype(int).values
    Xtr, ytr = X[:train_end], y[:train_end]
    Xte, yte = X[test_start:], y[test_start:]
    if len(np.unique(ytr)) < 2:
        return {"model": model_name, "status": "FAILED",
                "error": "training window has a single class"}
    models = _models()
    if model_name not in models:
        return {"model": model_name, "status": "FAILED",
                "error": f"unknown model {model_name}; available: {sorted(models)}"}
    model = models[model_name]
    model.fit(Xtr, ytr)
    prob = model.predict_proba(Xte)[:, 1]
    pred = (prob >= 0.5).astype(int)
    m = _metrics(yte, pred, prob)
    baseline = max(float(np.mean(ytr)), 1.0 - float(np.mean(ytr)))
    return {
        "model": model_name,
        "status": "OK",
        "train_rows": int(len(ytr)),
        "test_rows": int(len(yte)),
        "metrics": m,
        "baseline_accuracy": round(baseline, 4),
        "oos_edge_vs_baseline": round(m["accuracy"] - baseline, 4),
        "label_balance_train": round(float(np.mean(ytr)), 4),
        "_fitted": model,
    }


def save_artifact(model, model_id: str, version: str, artifacts_dir: str,
                  metadata: dict) -> str:
    os.makedirs(artifacts_dir, exist_ok=True)
    fname = f"{model_id}@{version}.pkl"
    fpath = os.path.join(artifacts_dir, fname)
    with open(fpath, "wb") as fh:
        fh.write(_artifact_bytes(model))
    with open(fpath + ".meta.json", "w", encoding="utf-8") as fh:
        json.dump(metadata, fh, indent=2, sort_keys=True)
    return fpath


def load_artifact(path: str):
    with open(path, "rb") as fh:
        return pickle.load(fh)


def _existing_champion(registry: ModelRegistry) -> dict | None:
    """The current incumbent: newest PAPER_ACTIVE model, else newest PAPER_SHADOW."""
    for state in ("PAPER_ACTIVE", "PAPER_SHADOW"):
        entries = registry.list(state=state)
        if entries:
            return sorted(entries, key=lambda e: e.get("created_at", ""))[-1]
    return None


def _champion_oos_accuracy(champion: dict) -> float | None:
    rep = champion.get("evaluation_report") or {}
    oos = rep.get("out_of_sample") or {}
    acc = oos.get("accuracy")
    return float(acc) if isinstance(acc, (int, float)) else None


def compare_challenger(challenger_metrics: dict, champion: dict | None,
                       n_test_rows: int) -> dict:
    """Recommend (never auto-promote) based on OOS accuracy and sample size."""
    acc = challenger_metrics.get("accuracy")
    if champion is None:
        return {
            "decision": "RECOMMEND_FIRST_CHAMPION",
            "reason": "no incumbent champion in PAPER_ACTIVE/PAPER_SHADOW",
            "champion": None,
        }
    champ_acc = _champion_oos_accuracy(champion)
    if champ_acc is None:
        return {
            "decision": "REJECT_CHALLENGER",
            "reason": "incumbent has no comparable out-of-sample accuracy",
            "champion": f"{champion['model_id']}@{champion['version']}",
        }
    if n_test_rows < MIN_TEST_ROWS:
        return {
            "decision": "REJECT_CHALLENGER",
            "reason": f"insufficient out-of-sample rows ({n_test_rows} < {MIN_TEST_ROWS})",
            "champion": f"{champion['model_id']}@{champion['version']}",
        }
    delta = float(acc) - champ_acc
    if delta >= CHALLENGER_MARGIN:
        decision, reason = "RECOMMEND_CHALLENGER", (
            f"OOS accuracy {acc:.4f} beats champion {champ_acc:.4f} by "
            f"{delta:+.4f} (>= {CHALLENGER_MARGIN})")
    else:
        decision, reason = "REJECT_CHALLENGER", (
            f"OOS accuracy {acc:.4f} does not beat champion {champ_acc:.4f} by "
            f"{CHALLENGER_MARGIN} (delta {delta:+.4f})")
    return {
        "decision": decision,
        "reason": reason,
        "champion": f"{champion['model_id']}@{champion['version']}",
        "champion_oos_accuracy": champ_acc,
        "challenger_oos_accuracy": acc,
        "delta": round(delta, 4),
    }


def run_training(
    bars: list[dict],
    model_names: tuple[str, ...] = ("LOGREG", "GBM"),
    horizon: int = DEFAULT_HORIZON,
    data_label: str = "SYNTHETIC",
    train_frac: float = 0.7,
    artifacts_dir: str = "artifacts/models",
    registry_path: str = "artifacts/models/registry.json",
    registered_by: str = "ml_train",
    code_commit: str | None = None,
) -> dict:
    usable, fingerprint, _ = build_dataset(bars, horizon)
    n = len(usable)
    if n < MIN_TRAIN_ROWS + MIN_TEST_ROWS:
        return {"ok": False, "error": "INSUFFICIENT_DATA",
                "detail": f"need >= {MIN_TRAIN_ROWS + MIN_TEST_ROWS} usable rows, got {n}"}

    train_end, test_start = purged_chronological_split(n, train_frac, horizon)
    n_test = n - test_start
    registry = ModelRegistry(registry_path)
    champion = _existing_champion(registry)
    ts = _utc()
    # registry requires semver (three numeric segments); DD*1e6+HH*1e4+MM*100+SS
    # keeps every run unique while staying a single numeric patch segment.
    patch = (int(ts[8:10]) * 1_000_000 + int(ts[11:13]) * 10_000
             + int(ts[14:16]) * 100 + int(ts[17:19]))
    version = f"{int(ts[0:4])}.{int(ts[5:7])}.{patch}"

    trained, failed = [], []
    for name in model_names:
        res = train_one(usable, train_end, test_start, name)
        if res.get("status") != "OK":
            failed.append(res)
            continue
        fitted = res.pop("_fitted")
        model_id = f"alpha-{name.lower()}-{horizon}d"
        meta = {
            "model_id": model_id,
            "model_name": name,
            "horizon_days": horizon,
            "feature_version": FEATURE_VERSION,
            "dataset_fingerprint": fingerprint,
            "data_label": data_label,
            "metrics": res["metrics"],
            "rows": n,
            "trained_at": ts,
        }
        artifact_path = save_artifact(fitted, model_id, version, artifacts_dir, meta)
        record = {
            "model_id": model_id,
            "version": version,
            "artifact_ref": artifact_path,
            "dataset_fingerprint": fingerprint,
            "feature_version": FEATURE_VERSION,
            "training_config": {
                "horizon_days": horizon,
                "train_frac": train_frac,
                "purge_rows": horizon,
                "embargo_rows": DEFAULT_EMBARGO,
                "feature_names": FEATURE_NAMES,
                "data_label": data_label,
            },
            "code_commit": code_commit or os.environ.get("GIT_COMMIT") or "uncommitted",
            "created_at": ts,
            "registered_by": registered_by,
            "evaluation_report": {
                "out_of_sample": {
                    "accuracy": res["metrics"].get("accuracy"),
                    "precision": res["metrics"].get("precision"),
                    "recall": res["metrics"].get("recall"),
                    "f1": res["metrics"].get("f1"),
                    "n": res["test_rows"],
                },
                "in_sample_rows": res["train_rows"],
                "baseline_accuracy": res["baseline_accuracy"],
            },
        }
        try:
            registry.register(record)
        except Exception as e:  # duplicate version on same-minute reruns
            failed.append({"model": name, "status": "REGISTER_FAILED", "error": str(e)})
            continue
        winner = compare_challenger(res["metrics"], champion, n_test)
        trained.append({
            **res,
            "model_id": model_id,
            "version": version,
            "artifact_ref": artifact_path,
            "dataset_fingerprint": fingerprint,
            "champion_comparison": winner,
        })

    return {
        "ok": bool(trained),
        "trained_at": ts,
        "data_label": data_label,
        "dataset_fingerprint": fingerprint,
        "feature_version": FEATURE_VERSION,
        "rows": n,
        "train_rows": train_end,
        "test_rows": n_test,
        "purged_rows": horizon,
        "embargo_rows": DEFAULT_EMBARGO,
        "horizon_days": horizon,
        "models": trained,
        "failed": failed,
        "note": ("Out-of-sample metrics on a purged chronological split. "
                 + ("SYNTHETIC data: shows the pipeline works, NOT trading alpha. "
                    if data_label == "SYNTHETIC" else "")
                 + "A training run never proves improved trading performance."),
    }


def rollback(registry_path: str, artifacts_dir: str, model_id: str,
             to_version: str, reason: str) -> dict:
    """Retire the current version and confirm the target artifact still loads.

    Registry state is the source of truth, so 'rollback' = retire the bad
    version + re-activate the prior one through the normal evidence gates.
    """
    registry = ModelRegistry(registry_path)
    target = registry.get(model_id, to_version)
    art = target.get("artifact_ref")
    if not art or not os.path.exists(art):
        return {"ok": False, "error": "ARTIFACT_MISSING", "artifact_ref": art}
    load_artifact(art)  # proves the rollback target is usable
    current = [e for e in registry.list(state="PAPER_ACTIVE")
               if e["model_id"] == model_id and e["version"] != to_version]
    retired = []
    for entry in current:
        try:
            registry.retire(model_id, entry["version"], reason)
            retired.append(entry["version"])
        except Exception:
            pass
    return {"ok": True, "rolled_back_to": to_version, "retired": retired,
            "artifact_ref": art, "reason": reason}
