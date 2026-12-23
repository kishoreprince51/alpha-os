"""Unified Alpha OS Strategy Registry.

Central catalogue for every candidate strategy from any source (QuantDinger
catalog, Market Lab, PyneCore, Options Strategy Radar, QLib, TradingAgents, or
native Alpha OS). One record per strategy, with:

  * full provenance metadata (source repo, URL, author, commit, license,
    attribution) so original source is never overwritten;
  * immutable original-source snapshot separated from the adapted version;
  * a strict lifecycle (DISCOVERED -> ... -> APPROVED_FOR_REVIEW);
  * duplicate / near-duplicate detection over a normalised signal signature;
  * filtering over market, category, timeframe, risk, validation and source.

Live eligibility is deliberately NOT a lifecycle state. A strategy can reach
APPROVED_FOR_REVIEW, but live execution needs a separate broker/exchange/
regulatory approval record and stays disabled by default.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
from datetime import datetime, timezone
from typing import Any

from alpha import EngineError

SCHEMA_VERSION = "strategy.registry.v1"

# ── Lifecycle ────────────────────────────────────────────────────────────────
LIFECYCLE_STATES = (
    "DISCOVERED",
    "LICENSE_VERIFIED",
    "IMPORTED",
    "NORMALIZED",
    "COMPILED",
    "BACKTESTED",
    "WALK_FORWARD_VALIDATED",
    "ML_EVALUATED",
    "PAPER_TESTED",
    "APPROVED_FOR_REVIEW",
)

_ALLOWED_NEXT = {
    "DISCOVERED": {"LICENSE_VERIFIED", "REJECTED"},
    "LICENSE_VERIFIED": {"IMPORTED", "REJECTED"},
    "IMPORTED": {"NORMALIZED", "REJECTED"},
    "NORMALIZED": {"COMPILED", "REJECTED"},
    "COMPILED": {"BACKTESTED", "REJECTED"},
    "BACKTESTED": {"WALK_FORWARD_VALIDATED", "REJECTED"},
    "WALK_FORWARD_VALIDATED": {"ML_EVALUATED", "REJECTED"},
    "ML_EVALUATED": {"PAPER_TESTED", "REJECTED"},
    "PAPER_TESTED": {"APPROVED_FOR_REVIEW", "REJECTED"},
    "APPROVED_FOR_REVIEW": set(),
    "REJECTED": set(),
}

# ── Taxonomy ─────────────────────────────────────────────────────────────────
STRATEGY_FAMILIES = (
    "TREND_FOLLOWING",
    "MOMENTUM",
    "MEAN_REVERSION",
    "BREAKOUT",
    "REVERSAL",
    "VOLUME",
    "SMART_MONEY_CONCEPTS",
    "VOLATILITY",
    "STATISTICAL_ARBITRAGE",
    "FACTOR_PORTFOLIO",
    "INTRADAY",
    "SWING",
    "FUTURES",
    "OPTIONS_BUYING",
    "OPTIONS_SELLING",
    "MULTI_LEG_OPTIONS",
    "MARKET_NEUTRAL",
    "ML_BASED",
)

ASSET_CLASSES = ("EQUITY", "INDEX", "FUTURES", "OPTIONS", "CRYPTO", "MULTI")
MARKETS = ("NSE", "BSE", "NSE_FNO", "CRYPTO_PERP", "OTHER")

# Required metadata fields per the master spec (4.13).
REQUIRED_FIELDS = (
    "strategy_id",
    "name",
    "family",
    "source_repository",
    "source_url",
    "author",
    "commit_sha",
    "license",
    "target_market",
    "asset_class",
    "timeframe",
    "source_code_location",
    "compiler_status",
    "backtest_status",
    "walk_forward_status",
    "ml_status",
    "paper_status",
    "live_approval_status",
)

# Fields that must be non-empty before a strategy can leave DISCOVERED.
DISCOVERY_EVIDENCE_FIELDS = ("strategy_id", "name", "source_url", "license")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _tokens(*parts: Any) -> set[str]:
    out: set[str] = set()
    for p in parts:
        if p is None:
            continue
        if isinstance(p, (list, tuple, set)):
            out |= _tokens(*p)
            continue
        s = str(p).lower()
        out |= set(re.findall(r"[a-z0-9_]+", s))
    return out


def signal_signature(entry: dict) -> str:
    """Stable hash of the normalised rule signature (family + indicators +
    entry + exit) used for exact duplicate detection."""
    payload = {
        "family": str(entry.get("family") or "").upper(),
        "indicators": sorted(str(i).lower() for i in (entry.get("indicator_dependencies") or [])),
        "entry": str(entry.get("entry_conditions") or "").strip().lower(),
        "exit": str(entry.get("exit_conditions") or "").strip().lower(),
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode("utf-8")).hexdigest()


def similarity(a: dict, b: dict) -> float:
    """Jaccard similarity of the combined rule/indicator tokens (0..1)."""
    ta = _tokens(a.get("indicator_dependencies"), a.get("entry_conditions"),
                 a.get("exit_conditions"), a.get("stop_loss_rules"))
    tb = _tokens(b.get("indicator_dependencies"), b.get("entry_conditions"),
                 b.get("exit_conditions"), b.get("stop_loss_rules"))
    if not ta and not tb:
        return 1.0
    if not ta or not tb:
        return 0.0
    return round(len(ta & tb) / len(ta | tb), 4)


def validate_metadata(entry: dict) -> list[str]:
    """Return list of missing/invalid required fields (empty == valid)."""
    problems: list[str] = []
    for f in REQUIRED_FIELDS:
        if f not in entry or entry.get(f) in (None, ""):
            problems.append(f"missing:{f}")
    fam = str(entry.get("family") or "").upper()
    if fam and fam not in STRATEGY_FAMILIES:
        problems.append(f"unknown_family:{fam}")
    ac = str(entry.get("asset_class") or "").upper()
    if ac and ac not in ASSET_CLASSES:
        problems.append(f"unknown_asset_class:{ac}")
    tm = str(entry.get("target_market") or "").upper()
    if tm and tm not in MARKETS:
        problems.append(f"unknown_target_market:{tm}")
    return problems


def _normalise(entry: dict) -> dict:
    e = dict(entry)
    for k in ("family", "asset_class", "target_market"):
        if e.get(k):
            e[k] = str(e[k]).upper()
    if not e.get("strategy_id"):
        e["strategy_id"] = "STRAT-" + hashlib.sha1(
            f"{e.get('name')}|{e.get('source_url')}".encode("utf-8")
        ).hexdigest()[:10].upper()
    e.setdefault("lifecycle_state", "DISCOVERED")
    e.setdefault("strategy_version", "1")
    e.setdefault("attribution_requirements", "")
    e.setdefault("supported_timeframes", [e.get("timeframe")] if e.get("timeframe") else [])
    if not isinstance(e.get("supported_timeframes"), list):
        e["supported_timeframes"] = [e["supported_timeframes"]]
    e.setdefault("indicator_dependencies", [])
    e.setdefault("strategy_parameters", {})
    e.setdefault("version_history", [])
    e.setdefault("target_market_adaptations", [])
    e["signal_signature"] = signal_signature(e)
    e["updated_at"] = _now()
    return e


class StrategyRegistry:
    """In-process registry backed by a JSON-serialisable dict.

    Persistence is the caller's choice (DB/JSON); this class owns the rules.
    """

    def __init__(self, entries: list[dict] | None = None):
        self._by_id: dict[str, dict] = {}
        for e in entries or []:
            self.add(e, validate=False)

    def add(self, entry: dict, validate: bool = True) -> dict:
        e = _normalise(entry)
        if validate:
            problems = validate_metadata(e)
            if problems:
                raise EngineError("BAD_INPUT", f"strategy metadata invalid: {problems}")
        if e["strategy_id"] in self._by_id:
            raise EngineError("DUPLICATE_ID", f"strategy_id {e['strategy_id']} already exists")
        self._by_id[e["strategy_id"]] = e
        return e

    def get(self, strategy_id: str) -> dict:
        if strategy_id not in self._by_id:
            raise EngineError("NOT_FOUND", f"unknown strategy {strategy_id}")
        return dict(self._by_id[strategy_id])

    def all(self) -> list[dict]:
        return [dict(v) for v in self._by_id.values()]

    def transition(self, strategy_id: str, target: str, reason: str = "",
                   evidence: dict | None = None) -> dict:
        e = self._by_id.get(strategy_id)
        if not e:
            raise EngineError("NOT_FOUND", f"unknown strategy {strategy_id}")
        current = e.get("lifecycle_state", "DISCOVERED")
        target = str(target).upper()
        if target not in LIFECYCLE_STATES and target != "REJECTED":
            raise EngineError("BAD_INPUT", f"unknown lifecycle state {target}")
        if target not in _ALLOWED_NEXT.get(current, set()):
            raise EngineError("ILLEGAL_TRANSITION", f"{current} -> {target} is not allowed")
        if target == "LICENSE_VERIFIED" and not e.get("license"):
            raise EngineError("LICENSE_REQUIRED", "cannot verify license without a license field")
        e["lifecycle_state"] = target
        e["version_history"].append({
            "at": _now(), "from": current, "to": target,
            "reason": reason, "evidence": evidence or {},
        })
        e["updated_at"] = _now()
        return dict(e)

    def adapt(self, parent_id: str, changes: dict, hypothesis: str = "") -> dict:
        """Create a separate adapted version. Original source is never overwritten."""
        parent = self.get(parent_id)
        adapted = _normalise({**parent, **changes})
        adapted["strategy_id"] = changes.get("strategy_id") or (
            parent["strategy_id"] + "-ADAPT-" + hashlib.sha1(
                json.dumps(changes, sort_keys=True, default=str).encode("utf-8")
            ).hexdigest()[:6].upper()
        )
        adapted["parent_strategy_id"] = parent_id
        adapted["original_source_snapshot"] = parent.get("original_source_snapshot") or {
            "source_url": parent.get("source_url"),
            "source_code_location": parent.get("source_code_location"),
            "commit_sha": parent.get("commit_sha"),
            "license": parent.get("license"),
            "author": parent.get("author"),
            "note": "immutable original source reference preserved on adaptation",
        }
        adapted["research_hypothesis"] = hypothesis
        adapted["lifecycle_state"] = "DISCOVERED"
        adapted["version_history"] = [{
            "at": _now(), "from": None, "to": "DISCOVERED",
            "reason": f"adapted from {parent_id}", "evidence": {"hypothesis": hypothesis},
        }]
        adapted["signal_signature"] = signal_signature(adapted)
        if adapted["strategy_id"] in self._by_id:
            raise EngineError("DUPLICATE_ID", f"adapted id {adapted['strategy_id']} exists")
        self._by_id[adapted["strategy_id"]] = adapted
        return dict(adapted)

    def find_duplicates(self, threshold: float = 0.85) -> list[dict]:
        """Exact (same signature) and near-duplicate (token Jaccard >= threshold)."""
        items = list(self._by_id.values())
        found: list[dict] = []
        for i in range(len(items)):
            for j in range(i + 1, len(items)):
                a, b = items[i], items[j]
                if a["signal_signature"] == b["signal_signature"]:
                    found.append({"a": a["strategy_id"], "b": b["strategy_id"],
                                  "kind": "EXACT", "similarity": 1.0})
                    continue
                sim = similarity(a, b)
                if sim >= threshold:
                    found.append({"a": a["strategy_id"], "b": b["strategy_id"],
                                  "kind": "NEAR", "similarity": sim})
        return found

    def filter(self, **criteria: Any) -> list[dict]:
        """Filter on market, category, timeframe, risk, validation, source, ML."""
        out: list[dict] = []
        for e in self._by_id.values():
            ok = True
            for k, v in criteria.items():
                if v is None:
                    continue
                if k in ("market", "target_market"):
                    ok = ok and str(e.get("target_market", "")).upper() == str(v).upper()
                elif k in ("category", "family"):
                    ok = ok and str(e.get("family", "")).upper() == str(v).upper()
                elif k == "timeframe":
                    tfs = [str(t).lower() for t in e.get("supported_timeframes", [])]
                    ok = ok and str(v).lower() in tfs
                elif k == "source":
                    ok = ok and str(v).lower() in str(e.get("source_repository", "")).lower()
                elif k == "lifecycle_state":
                    ok = ok and e.get("lifecycle_state") == str(v).upper()
                elif k == "risk_level":
                    ok = ok and str(e.get("risk_level", "")).upper() == str(v).upper()
                elif k == "backtest_status":
                    ok = ok and e.get("backtest_status") == v
                elif k == "validation_status":
                    ok = ok and e.get("walk_forward_status") == v
                elif k == "ml_performance":
                    ok = ok and e.get("ml_status") == v
                else:
                    ok = ok and e.get(k) == v
            if ok:
                out.append(dict(e))
        return out

    def live_eligible(self, strategy_id: str, live_execution_enabled: bool = False) -> dict:
        """Live is a separate controlled process and disabled by default."""
        e = self.get(strategy_id)
        reasons: list[str] = []
        if e.get("lifecycle_state") != "APPROVED_FOR_REVIEW":
            reasons.append("not APPROVED_FOR_REVIEW")
        if not live_execution_enabled:
            reasons.append("live execution disabled by configuration")
        if not e.get("live_approval_record"):
            reasons.append("no explicit broker/exchange/regulatory approval record")
        return {"eligible": not reasons, "reasons": reasons, "strategy_id": strategy_id}
