"""Model lifecycle registry (§5.5).

States (strict, one-directional except retirement):

    EXPERIMENTAL → VALIDATED → PAPER_SHADOW → PAPER_ACTIVE → RETIRED

Every model version records its artifact reference, dataset fingerprint,
feature version, training configuration, source-code commit, evaluation
report, approval record, creation timestamp and deployment history. A version
cannot advance without the required evidence:

  - VALIDATED    needs an evaluation report (out-of-sample metrics present);
  - PAPER_SHADOW needs an explicit human approval record;
  - PAPER_ACTIVE needs an approval record AND paper-trading evidence;
  - RETIRED      needs a reason (any state may retire).

The registry never claims a model is profitable: lifecycle advancement is an
evidence-and-approval workflow, not a performance verdict.
"""
from __future__ import annotations

import json
import os
import re
from datetime import datetime, timezone

STATES = ("EXPERIMENTAL", "VALIDATED", "PAPER_SHADOW", "PAPER_ACTIVE", "RETIRED")

_ALLOWED = {
    ("EXPERIMENTAL", "VALIDATED"),
    ("VALIDATED", "PAPER_SHADOW"),
    ("PAPER_SHADOW", "PAPER_ACTIVE"),
    ("EXPERIMENTAL", "RETIRED"),
    ("VALIDATED", "RETIRED"),
    ("PAPER_SHADOW", "RETIRED"),
    ("PAPER_ACTIVE", "RETIRED"),
}

_REQUIRED_FIELDS = ("model_id", "version", "artifact_ref", "dataset_fingerprint",
                    "feature_version", "training_config", "code_commit",
                    "created_at")

_VERSION_RE = re.compile(r"^\d+\.\d+\.\d+$")


class ModelRegistryError(ValueError):
    """Raised on illegal lifecycle transitions or incomplete records."""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class ModelRegistry:
    def __init__(self, path: str | None = None):
        self.path = path
        self._versions: dict[str, dict] = {}
        if path and os.path.exists(path):
            with open(path, "r", encoding="utf-8") as fh:
                self._versions = json.load(fh)

    # ── persistence ──
    def save(self) -> None:
        if not self.path:
            return
        os.makedirs(os.path.dirname(self.path) or ".", exist_ok=True)
        with open(self.path, "w", encoding="utf-8") as fh:
            json.dump(self._versions, fh, indent=2, sort_keys=True)

    def _key(self, model_id: str, version: str) -> str:
        return f"{model_id}@{version}"

    # ── registration ──
    def register(self, record: dict) -> dict:
        missing = [f for f in _REQUIRED_FIELDS if not record.get(f)]
        if missing:
            raise ModelRegistryError(f"missing required fields: {missing}")
        if not _VERSION_RE.match(str(record["version"])):
            raise ModelRegistryError(f"version must be semver (x.y.z), got {record['version']}")
        key = self._key(record["model_id"], record["version"])
        if key in self._versions:
            raise ModelRegistryError(f"version already registered: {key}")
        entry = {
            **record,
            "state": "EXPERIMENTAL",
            "state_history": [{"state": "EXPERIMENTAL", "at": _now(), "by": record.get("registered_by", "system")}],
            "deployment_history": [],
            "evaluation_report": record.get("evaluation_report"),
            "approval_record": record.get("approval_record"),
            "paper_evidence": record.get("paper_evidence"),
            "retirement_reason": None,
        }
        self._versions[key] = entry
        self.save()
        return entry

    def get(self, model_id: str, version: str) -> dict:
        key = self._key(model_id, version)
        if key not in self._versions:
            raise ModelRegistryError(f"unknown model version: {key}")
        return self._versions[key]

    def list(self, state: str | None = None) -> list[dict]:
        if state and state not in STATES:
            raise ModelRegistryError(f"unknown state {state}")
        return [v for v in self._versions.values() if state is None or v["state"] == state]

    # ── transitions ──
    def transition(self, model_id: str, version: str, to_state: str,
                   evidence: dict | None = None) -> dict:
        if to_state not in STATES:
            raise ModelRegistryError(f"unknown target state {to_state}")
        entry = self.get(model_id, version)
        from_state = entry["state"]
        if from_state == to_state:
            raise ModelRegistryError(f"already in state {to_state}")
        if (from_state, to_state) not in _ALLOWED:
            raise ModelRegistryError(
                f"illegal transition {from_state} → {to_state} for "
                f"{model_id}@{version}")
        ev = evidence or {}
        # evidence gates — advancement requires proof, never a bare request
        if to_state == "VALIDATED":
            rep = ev.get("evaluation_report") or entry.get("evaluation_report")
            if not rep or not rep.get("out_of_sample"):
                raise ModelRegistryError(
                    "VALIDATED requires an evaluation report with out_of_sample metrics")
            entry["evaluation_report"] = rep
        if to_state in ("PAPER_SHADOW", "PAPER_ACTIVE"):
            approval = ev.get("approval_record") or entry.get("approval_record")
            if not approval or not approval.get("approved_by"):
                raise ModelRegistryError(
                    f"{to_state} requires an approval record with an approver")
            entry["approval_record"] = approval
        if to_state == "PAPER_ACTIVE":
            paper = ev.get("paper_evidence") or entry.get("paper_evidence")
            if not paper or "net_pnl" not in paper:
                raise ModelRegistryError(
                    "PAPER_ACTIVE requires paper-trading evidence with net_pnl")
            entry["paper_evidence"] = paper
        if to_state == "RETIRED":
            reason = ev.get("reason")
            if not reason:
                raise ModelRegistryError("RETIRED requires a reason")
            entry["retirement_reason"] = reason
        entry["state"] = to_state
        entry["state_history"].append({
            "state": to_state, "at": _now(),
            "by": ev.get("by", "system"),
            "evidence": {k: v for k, v in ev.items() if k != "by"},
        })
        self.save()
        return entry

    # convenience wrappers
    def validate(self, model_id: str, version: str, evaluation_report: dict) -> dict:
        return self.transition(model_id, version, "VALIDATED",
                               {"evaluation_report": evaluation_report})

    def approve_for_paper_shadow(self, model_id: str, version: str,
                                 approver: str, note: str = "") -> dict:
        return self.transition(model_id, version, "PAPER_SHADOW",
                               {"approval_record": {"approved_by": approver, "note": note}})

    def activate_paper(self, model_id: str, version: str, approver: str,
                       paper_evidence: dict) -> dict:
        return self.transition(model_id, version, "PAPER_ACTIVE", {
            "approval_record": {"approved_by": approver},
            "paper_evidence": paper_evidence,
        })

    def retire(self, model_id: str, version: str, reason: str) -> dict:
        return self.transition(model_id, version, "RETIRED", {"reason": reason})

    # ── deployment history ──
    def record_deployment(self, model_id: str, version: str, environment: str,
                          detail: str = "") -> dict:
        if environment not in ("PAPER", "SHADOW", "LIVE_DISABLED"):
            raise ModelRegistryError(
                f"environment must be PAPER, SHADOW or LIVE_DISABLED, got {environment}")
        entry = self.get(model_id, version)
        if environment == "PAPER" and entry["state"] not in ("PAPER_SHADOW", "PAPER_ACTIVE"):
            raise ModelRegistryError(
                "paper deployment requires PAPER_SHADOW or PAPER_ACTIVE state")
        entry["deployment_history"].append({
            "environment": environment, "at": _now(), "detail": detail,
        })
        self.save()
        return entry
