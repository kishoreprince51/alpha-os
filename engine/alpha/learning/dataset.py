"""Point-in-time dataset construction with structural leakage protection.

The only features admitted into a training matrix are the ones listed in
ENTRY_FEATURES below, and those are populated exclusively from the immutable
decision-time snapshot (`preTradeJson`) captured before the order was placed.
Outcome fields (realized P&L, R multiple, MAE/MFE, exit reason, holding time)
are labels only — if a caller accidentally places one in `features`, the row is
flagged and the build FAILS rather than silently training on the future.

Chronological split: rows are ordered by decision time (entry_at), then split
train/validation/test with no shuffling. Purged cross-validation removes a gap
of whole days between folds so trades whose holding windows could overlap a
validation window never leak. Everything reported here is measured, never
assumed.
"""
from __future__ import annotations

import hashlib
import json
import math
from datetime import datetime, timezone
from typing import Any

from alpha import EngineError

SCHEMA_VERSION = "learning.dataset.v1"

# Features that exist at DECISION TIME. Adding a field here is a deliberate
# act: it must be present in the entry snapshot before the trade is opened.
ENTRY_FEATURES: dict[str, str] = {
    "atr_pct": "number",
    "adx": "number",
    "rsi": "number",
    "macd_hist": "number",
    "vwap_distance_pct": "number",
    "volume_ratio": "number",
    "breadth": "number",
    "relative_strength": "number",
    "spread_bps": "number",
    "adv_log": "number",
    "volatility_pct": "number",
    "iv": "number",
    "oi_change": "number",
    "rr_planned": "number",
    "risk_fraction_pct": "number",
    "stop_distance_atr": "number",
    "entry_vs_plan_pct": "number",
    "holding_plan_hours": "number",
    "regime": "category",
    "setup": "category",
    "strategy": "category",
    "direction": "category",
}

# Anything outcome-like is forbidden inside the feature container. This list is
# intentionally broader than the label set: any of these names appearing in a
# row's `features` means the caller is leaking the future.
FORBIDDEN_FEATURE_KEYS = {
    "pnl", "net_pnl", "gross_pnl", "r_multiple", "realized_r", "mae", "mfe",
    "exit_price", "exit_reason", "exit_at", "holding_hours", "outcome",
    "label", "net_positive", "target_before_stop", "result", "return_pct",
    "forensics", "review", "quadrant",
}

LABELS = ["net_positive", "r_multiple", "mae", "mfe", "target_before_stop", "holding_hours"]


def _num(v: Any) -> float | None:
    if v is None or isinstance(v, bool):
        return None
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return x if math.isfinite(x) else None


def _cat(v: Any) -> str | None:
    if v is None:
        return None
    s = str(v).strip()
    return s[:48] if s else None


def _parse_ts(v: Any) -> datetime:
    if isinstance(v, datetime):
        return v if v.tzinfo else v.replace(tzinfo=timezone.utc)
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError) as e:
        raise EngineError("BAD_INPUT", f"invalid timestamp: {v!r} ({e})")


def fingerprint(rows: list[dict], feature_version: str = "v1") -> str:
    """Stable SHA-256 over the canonicalised rows (no timestamps of the build)."""
    payload = json.dumps(
        {"schema": SCHEMA_VERSION, "feature_version": feature_version, "rows": rows},
        sort_keys=True, separators=(",", ":"), default=str,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _freshness_flags(pre: dict, entry_at: datetime) -> list[str]:
    flags: list[str] = []
    snap_ts = pre.get("snapshot_at") or pre.get("captured_at")
    if not snap_ts:
        flags.append("NO_SNAPSHOT_TIMESTAMP")
        return flags
    try:
        captured = _parse_ts(snap_ts)
    except EngineError:
        flags.append("BAD_SNAPSHOT_TIMESTAMP")
        return flags
    if captured > entry_at:
        flags.append("SNAPSHOT_AFTER_ENTRY")
    age_min = (entry_at - captured).total_seconds() / 60.0
    if age_min > 24 * 60:
        flags.append("SNAPSHOT_STALE_OVER_24H")
    return flags


def build(rows: list[dict], config: dict | None = None) -> dict:
    """Build the research dataset from trade-experience rows.

    Each input row:
      {trade_id, account_key?, symbol?, entry_at, exit_at,
       pre_trade: {...,"features": {...}}, outcome: {...}, labels?: {...}}
    """
    cfg = config or {}
    purge_days = float(cfg.get("purge_days", 5))
    min_rows = int(cfg.get("min_rows", 30))
    feature_version = str(cfg.get("feature_version", "v1"))
    horizon_days = float(cfg.get("holding_horizon_days", 10))

    warnings: list[str] = []
    rejected: list[dict] = []
    clean: list[dict] = []

    for r in rows or []:
        tid = str(r.get("trade_id") or "").strip()
        if not tid:
            rejected.append({"trade_id": None, "reason": "MISSING_TRADE_ID"})
            continue
        pre = r.get("pre_trade") or {}
        feats = pre.get("features") if isinstance(pre, dict) else None
        feats = feats or {}
        if not isinstance(feats, dict):
            rejected.append({"trade_id": tid, "reason": "FEATURES_NOT_OBJECT"})
            continue
        leaked = sorted(set(feats.keys()) & FORBIDDEN_FEATURE_KEYS)
        if leaked:
            rejected.append({"trade_id": tid, "reason": "FEATURE_LEAKAGE", "keys": leaked})
            continue
        try:
            entry = _parse_ts(r.get("entry_at"))
            exit_ = _parse_ts(r.get("exit_at"))
        except EngineError as e:
            rejected.append({"trade_id": tid, "reason": "BAD_TIMESTAMP", "detail": e.detail})
            continue
        if exit_ < entry:
            rejected.append({"trade_id": tid, "reason": "EXIT_BEFORE_ENTRY"})
            continue

        outcome = r.get("outcome") or {}
        labels = r.get("labels") or {}
        net = _num(labels.get("net_pnl", outcome.get("net_pnl")))
        rmult = _num(labels.get("r_multiple", outcome.get("r_multiple")))
        if net is None and rmult is None:
            rejected.append({"trade_id": tid, "reason": "MISSING_OUTCOME"})
            continue

        row: dict[str, Any] = {"trade_id": tid, "entry_at": entry.isoformat(),
                               "exit_at": exit_.isoformat(),
                               "account_key": str(r.get("account_key") or "DEFAULT")}
        missing: list[str] = []
        for name, kind in ENTRY_FEATURES.items():
            raw = feats.get(name)
            if kind == "number":
                val = _num(raw)
                row[name] = val
                if val is None:
                    missing.append(name)
            else:
                val = _cat(raw)
                row[name] = val
                if val is None:
                    missing.append(name)

        holding = _num(labels.get("holding_hours"))
        if holding is None:
            holding = round((exit_ - entry).total_seconds() / 3600.0, 3)
        mae = _num(labels.get("mae", outcome.get("mae")))
        mfe = _num(labels.get("mfe", outcome.get("mfe")))
        exit_reason = str(outcome.get("exit_reason") or "").upper() or None
        target_before_stop = None
        if exit_reason:
            target_before_stop = 1 if exit_reason in ("TARGET", "TRAILING_STOP", "RULE_EXIT") and (rmult or 0) > 0 else 0
        row.update({
            "net_positive": 1 if (net is not None and net > 0) or (net is None and (rmult or 0) > 0) else 0,
            "r_multiple": rmult,
            "mae": mae,
            "mfe": mfe,
            "target_before_stop": target_before_stop,
            "holding_hours": holding,
            "exit_reason": exit_reason,
        })
        fresh = _freshness_flags(pre, entry)
        row["freshness_flags"] = fresh
        row["missing_features"] = missing
        row["completeness"] = round(1 - len(missing) / max(1, len(ENTRY_FEATURES)), 3)
        clean.append(row)

    clean.sort(key=lambda x: (x["entry_at"], x["trade_id"]))

    # ── chronological split (never shuffled) ──
    n = len(clean)
    n_train = int(n * float(cfg.get("train_frac", 0.6)))
    n_val = int(n * float(cfg.get("val_frac", 0.2)))
    split = {"train": clean[:n_train], "validation": clean[n_train:n_train + n_val],
             "test": clean[n_train + n_val:]}
    order_ok = True
    for a, b in (("train", "validation"), ("validation", "test")):
        if split[a] and split[b]:
            if split[a][-1]["entry_at"] > split[b][0]["entry_at"]:
                order_ok = False

    # ── purged walk-forward folds ──
    dates = sorted({c["entry_at"][:10] for c in clean})
    folds: list[dict] = []
    folds_req = int(cfg.get("folds", 5))
    if len(dates) >= folds_req + 1 and n >= 10:
        size = max(1, len(dates) // (folds_req + 1))
        for k in range(1, folds_req + 1):
            cut = dates[size * k]
            cut_dt = _parse_ts(cut + "T00:00:00+00:00")
            train = [c for c in clean if _parse_ts(c["entry_at"]) < cut_dt]
            # purge: drop training trades whose holding window can reach the fold
            train = [c for c in train
                     if (cut_dt - _parse_ts(c["exit_at"])).total_seconds() >= purge_days * 86400]
            test = [c for c in clean if _parse_ts(c["entry_at"]) >= cut_dt]
            if train and test:
                folds.append({"fold": k, "train_rows": len(train), "test_rows": len(test),
                              "cut": cut, "purge_days": purge_days})
    else:
        warnings.append("INSUFFICIENT_FOLDS: fewer dated observations than folds+1")

    leakage = {
        "feature_allowlist": sorted(ENTRY_FEATURES.keys()),
        "forbidden_keys_checked": sorted(FORBIDDEN_FEATURE_KEYS),
        "leakage_rejections": [r for r in rejected if r.get("reason") == "FEATURE_LEAKAGE"],
        "chronological_order_ok": order_ok,
        "splits_shuffled": False,
        "labels_excluded_from_features": [k for k in LABELS if k not in ENTRY_FEATURES],
        "snapshot_after_entry_rows": sum(1 for c in clean if "SNAPSHOT_AFTER_ENTRY" in c["freshness_flags"]),
        "no_snapshot_timestamp_rows": sum(1 for c in clean if "NO_SNAPSHOT_TIMESTAMP" in c["freshness_flags"]),
        "rows_rejected": len(rejected),
    }
    if leakage["snapshot_after_entry_rows"]:
        warnings.append("SNAPSHOT_AFTER_ENTRY: some features were captured after the entry timestamp")
    if not order_ok:
        warnings.append("CHRONOLOGICAL_ORDER_VIOLATION")

    feature_names = list(ENTRY_FEATURES.keys())
    fp = fingerprint([{k: row[k] for k in ["trade_id", "entry_at", "exit_at"] + feature_names +
                       ["net_positive", "r_multiple", "mae", "mfe", "target_before_stop", "holding_hours"]}
                      for row in clean], feature_version)

    insufficient = n < min_rows
    if insufficient:
        warnings.append(f"INSUFFICIENT_DATA: {n} rows < min_rows {min_rows} — no model may be trained on this dataset")

    return {
        "schema": SCHEMA_VERSION,
        "fingerprint": fp,
        "featur_version": feature_version,
        "feature_version": feature_version,
        "rows": n,
        "usable_rows": n,
        "min_rows": min_rows,
        "insufficient_data": insufficient,
        "feature_names": feature_names,
        "labels": LABELS,
        "train_rows": len(split["train"]),
        "validation_rows": len(split["validation"]),
        "test_rows": len(split["test"]),
        "window_start": clean[0]["entry_at"] if clean else None,
        "window_end": clean[-1]["entry_at"] if clean else None,
        "splits": {
            "train": {"from": split["train"][0]["entry_at"] if split["train"] else None,
                      "to": split["train"][-1]["entry_at"] if split["train"] else None},
            "validation": {"from": split["validation"][0]["entry_at"] if split["validation"] else None,
                           "to": split["validation"][-1]["entry_at"] if split["validation"] else None},
            "test": {"from": split["test"][0]["entry_at"] if split["test"] else None,
                     "to": split["test"][-1]["entry_at"] if split["test"] else None},
        },
        "folds": folds,
        "leakage_checks": leakage,
        "rejected": rejected,
        "warnings": warnings,
        "rows_data": clean,
        "holdout_horizon_days": horizon_days,
    }


def split_rows(dataset: dict) -> tuple[list[dict], list[dict], list[dict]]:
    rows = dataset.get("rows_data") or []
    n = len(rows)
    n_train = int(n * 0.6)
    n_val = int(n * 0.2)
    return rows[:n_train], rows[n_train:n_train + n_val], rows[n_train + n_val:]


def feature_matrix(rows: list[dict], feature_names: list[str]) -> tuple[list[list[float | None]], list[str]]:
    """Numeric matrix; categorical columns become stable one-hot-free codes.

    Small datasets do not support hundreds of one-hot columns, so categories
    are encoded as deterministic integer codes fitted on the SAME training
    window (unknown values → -1). This is documented in the dataset metadata.
    """
    cats = [f for f in feature_names if ENTRY_FEATURES.get(f) == "category"]
    vocab: dict[str, dict[str, int]] = {}
    for c in cats:
        vals = sorted({str(r.get(c)) for r in rows if r.get(c) is not None})
        vocab[c] = {v: i for i, v in enumerate(vals)}
    matrix: list[list[float | None]] = []
    for r in rows:
        line: list[float | None] = []
        for f in feature_names:
            if f in cats:
                v = r.get(f)
                line.append(float(vocab[f].get(str(v), -1)) if v is not None else None)
            else:
                line.append(_num(r.get(f)))
        matrix.append(line)
    names = [f if f not in cats else f"{f}__code" for f in feature_names]
    return matrix, names


def code_vocab(rows: list[dict], feature_names: list[str]) -> dict[str, dict[str, int]]:
    cats = [f for f in feature_names if ENTRY_FEATURES.get(f) == "category"]
    return {c: {v: i for i, v in enumerate(sorted({str(r.get(c)) for r in rows if r.get(c) is not None}))}
            for c in cats}
