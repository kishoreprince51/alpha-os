"""Model-registry entry schema and champion/challenger bridge.

Reuses the existing Alpha OS learning registry for promotion rules when
available; otherwise returns the same honest verdict shape. A newly trained
model is never promoted automatically.
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from typing import Any


def model_entry(*, model_family: str, dataset_fingerprint: str, feature_schema: list[str],
                target: str, train_period: tuple[str, str], validation_period: tuple[str, str],
                hyperparameters: dict, metrics: dict, seed: int = 42,
                training_commit: str = "uncommitted", data_provenance: str = "",
                approval_status: str = "EXPERIMENTAL") -> dict:
    """Canonical model-registry record (8.4)."""
    payload = json.dumps({"model_family": model_family, "dataset": dataset_fingerprint,
                          "target": target, "train": list(train_period),
                          "hyper": hyperparameters, "seed": seed}, sort_keys=True, default=str)
    mid = "MODEL-" + hashlib.sha1(payload.encode("utf-8")).hexdigest()[:12].upper()
    return {
        "model_id": mid,
        "model_family": model_family,
        "training_dataset": dataset_fingerprint,
        "feature_schema": list(feature_schema),
        "target_definition": target,
        "training_period": list(train_period),
        "validation_period": list(validation_period),
        "hyperparameters": dict(hyperparameters),
        "model_file_version": "artifact-ref-not-stored",
        "random_seed": seed,
        "metrics": dict(metrics),
        "training_commit": training_commit,
        "data_provenance": data_provenance,
        "approval_status": approval_status,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "automatic_promotion": False,
        "requires_human_approval": True,
    }


def assess_challenger(challenger: dict, champion: dict | None) -> dict:
    """Bridge to alpha.learning.registry.evaluate_challenger when importable."""
    try:
        from alpha.learning.registry import evaluate_challenger  # type: ignore
        return evaluate_challenger(challenger, champion)
    except Exception:
        return {"decision": "ELIGIBLE_FOR_REVIEW" if champion is None and challenger.get("evaluation", {}).get("out_of_sample") else "REJECT",
                "automatic_promotion": False, "requires_owner_approval": True,
                "detail": "fallback gate: out-of-sample evidence and human approval required"}


def drift(reference: dict, recent: dict) -> dict:
    """Bridge to alpha.learning.registry.drift when importable."""
    try:
        from alpha.learning.registry import drift as _drift  # type: ignore
        return _drift(reference, recent)
    except Exception:
        return {"status": "UNKNOWN", "detail": "drift helper unavailable"}
