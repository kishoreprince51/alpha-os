"""Historical market data ingestion and validation.

Supports tick trades, bid/ask updates, L2/L3 order book events, candles.
No fabrication. Provenance tracked. Timezone preserved (Asia/Kolkata for UI).
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone, timedelta
from typing import Any, Optional

IST = timezone(timedelta(hours=5, minutes=30))


def _parse_ts(ts: str) -> Optional[datetime]:
    if not ts:
        return None
    try:
        s = str(ts).replace("Z", "+00:00")
        return datetime.fromisoformat(s)
    except (ValueError, TypeError):
        return None


def validate_event_record(record: dict) -> tuple[bool, list[str]]:
    """Validate a single event record. Returns (valid, errors)."""
    errors = []
    if not record.get("event_type"):
        errors.append("missing event_type")
    if not record.get("timestamp"):
        errors.append("missing timestamp")
    else:
        dt = _parse_ts(record["timestamp"])
        if dt is None:
            errors.append(f"invalid timestamp: {record['timestamp']}")
    if "sequence" not in record:
        errors.append("missing sequence")
    else:
        try:
            int(record["sequence"])
        except (ValueError, TypeError):
            errors.append(f"invalid sequence: {record['sequence']}")
    if not record.get("symbol"):
        errors.append("missing symbol")
    return len(errors) == 0, errors


def detect_duplicates(records: list[dict]) -> list[dict]:
    """Detect duplicate records by content hash."""
    seen = set()
    dupes = []
    for r in records:
        h = hashlib.sha256(json.dumps(r, sort_keys=True, default=str).encode()).hexdigest()[:16]
        if h in seen:
            dupes.append(r)
        seen.add(h)
    return dupes


def normalize_timestamps(records: list[dict], source_tz: str = "UTC") -> list[dict]:
    """Normalize timestamps to ISO-8601 with timezone, preserving original."""
    out = []
    for r in records:
        r = dict(r)
        ts = r.get("timestamp")
        dt = _parse_ts(ts)
        if dt is not None:
            if dt.tzinfo is None:
                # assume source tz
                if source_tz.upper() == "IST":
                    dt = dt.replace(tzinfo=IST)
                else:
                    dt = dt.replace(tzinfo=timezone.utc)
            r["timestamp"] = dt.isoformat()
            r["_original_timestamp"] = ts
            r["_source_tz"] = source_tz
        out.append(r)
    return out


def ingest_events(records: list[dict], source: str = "UNKNOWN",
                  source_tz: str = "UTC") -> dict:
    """Ingest and validate a list of event records."""
    validated = []
    errors = []
    for i, r in enumerate(records):
        ok, errs = validate_event_record(r)
        if ok:
            validated.append(r)
        else:
            errors.append({"index": i, "record": r, "errors": errs})
    # normalize timestamps
    validated = normalize_timestamps(validated, source_tz)
    # detect duplicates
    dupes = detect_duplicates(validated)
    # detect missing sequences
    by_sym: dict[str, list[int]] = {}
    for r in validated:
        by_sym.setdefault(r.get("symbol", ""), []).append(int(r.get("sequence", 0)))
    missing = []
    for sym, seqs in by_sym.items():
        seqs_sorted = sorted(set(seqs))
        for i in range(len(seqs_sorted) - 1):
            if seqs_sorted[i + 1] - seqs_sorted[i] > 1:
                for s in range(seqs_sorted[i] + 1, seqs_sorted[i + 1]):
                    missing.append({"symbol": sym, "missing_sequence": s})
    # provenance
    provenance = {
        "source": source,
        "source_tz": source_tz,
        "ingested_at": datetime.now(timezone.utc).isoformat(),
        "record_count": len(records),
        "valid_count": len(validated),
        "error_count": len(errors),
        "duplicate_count": len(dupes),
        "missing_sequence_count": len(missing),
    }
    return {
        "events": validated,
        "errors": errors,
        "duplicates": dupes,
        "missing_sequences": missing,
        "provenance": provenance,
    }


def validate_dataset(dataset: dict) -> dict:
    """Validate a dataset descriptor."""
    checks = []
    # required fields
    for field in ("dataset_id", "source", "fidelity"):
        if field not in dataset:
            checks.append({"check": f"required_field_{field}", "passed": False, "detail": f"missing {field}"})
        else:
            checks.append({"check": f"required_field_{field}", "passed": True})
    # fidelity validation
    fidelity = dataset.get("fidelity", "UNKNOWN")
    valid_fidelities = {"TRADE_ONLY", "LEVEL_1", "LEVEL_2", "LEVEL_3", "UNKNOWN"}
    checks.append({
        "check": "fidelity_valid",
        "passed": fidelity in valid_fidelities,
        "detail": f"fidelity={fidelity}",
    })
    # level-3 claim check
    if fidelity == "LEVEL_3":
        has_order_ids = dataset.get("has_order_ids", False)
        checks.append({
            "check": "level3_requires_order_ids",
            "passed": bool(has_order_ids),
            "detail": "Level-3 requires genuine order-level data",
        })
    all_passed = all(c["passed"] for c in checks)
    return {
        "valid": all_passed,
        "checks": checks,
        "fidelity": fidelity,
    }


def to_ui_timestamp(ts: str) -> str:
    """Convert a source timestamp to Asia/Kolkata for user-facing display."""
    dt = _parse_ts(ts)
    if dt is None:
        return ts
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(IST).isoformat()


def detect_fidelity_from_records(records: list[dict]) -> str:
    """Detect data fidelity from a list of records."""
    if not records:
        return "UNKNOWN"
    has_order_id = any("order_id" in r or (r.get("payload") or {}).get("order_id") for r in records)
    if has_order_id:
        return "LEVEL_3"
    # check for multiple levels
    has_book = any("bids" in r or "asks" in r for r in records)
    if has_book:
        # check if multiple levels
        for r in records:
            bids = r.get("bids") or (r.get("payload") or {}).get("bids") or []
            if isinstance(bids, list) and len(bids) > 1:
                return "LEVEL_2"
        return "LEVEL_1"
    # trade-only
    has_trade = any(r.get("event_type") == "TRADE" or "price" in r for r in records)
    if has_trade:
        return "TRADE_ONLY"
    return "UNKNOWN"
