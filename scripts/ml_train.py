"""Run a reproducible model training, registry lineage and champion/challenger test.

Usage:
    python scripts/ml_train.py                 # deterministic synthetic dataset
    python scripts/ml_train.py --symbol RELIANCE --db db/custom.db   # real bars
    python scripts/ml_train.py --json          # machine-readable output

The synthetic dataset is DETERMINISTIC (fixed seed) and is labelled SYNTHETIC
everywhere. It proves the training pipeline works end-to-end; it does NOT
demonstrate trading alpha and must never be presented as such.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import sqlite3
import sys
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "engine"))

from alpha.learning.train_artifact import (  # noqa: E402
    DEFAULT_HORIZON,
    compare_challenger,
    run_training,
)
from alpha.model_registry import ModelRegistry  # noqa: E402

ARTIFACTS = os.path.join(ROOT, "artifacts", "models")
REGISTRY = os.path.join(ARTIFACTS, "registry.json")


def synthetic_bars(n: int = 900, seed: int = 20261206, sigma: float = 0.014) -> list[dict]:
    """Deterministic OHLCV random walk with regime shifts (labelled SYNTHETIC)."""
    rng = random.Random(seed)
    price = 2500.0
    bars: list[dict] = []
    start = datetime(2023, 1, 2, tzinfo=timezone.utc)
    day = 0
    for i in range(n):
        # two slow regimes so the labels are not pure noise
        drift = 0.0006 if (i // 150) % 2 == 0 else -0.0004
        ret = rng.gauss(drift, sigma)
        o = price
        c = max(1.0, o * (1.0 + ret))
        hi = max(o, c) * (1.0 + abs(rng.gauss(0, 0.004)))
        lo = min(o, c) * (1.0 - abs(rng.gauss(0, 0.004)))
        vol = int(abs(rng.gauss(2_000_000, 400_000))) + 100_000
        bars.append({
            "ts": (start + timedelta(days=day)).strftime("%Y-%m-%dT00:00:00.000Z"),
            "o": round(o, 2), "h": round(hi, 2), "l": round(lo, 2),
            "c": round(c, 2), "v": vol,
        })
        price = c
        day += 1
        # skip weekends to mimic a trading calendar
        while (start + timedelta(days=day)).weekday() >= 5:
            day += 1
    return bars


def load_bars(db_path: str, symbol: str, limit: int = 2000) -> list[dict]:
    con = sqlite3.connect(db_path)
    try:
        cur = con.execute(
            "SELECT b.ts, b.open, b.high, b.low, b.close, b.volume "
            "FROM PriceBar b JOIN Instrument i ON i.id = b.instrumentId "
            "WHERE i.symbol = ? AND b.timeframe = '1d' ORDER BY b.ts ASC LIMIT ?",
            (symbol.upper(), limit),
        )
        rows = cur.fetchall()
    finally:
        con.close()
    out = []
    for ts, o, h, l, c, v in rows:
        if ts is None:
            continue
        s = ts if isinstance(ts, str) else str(ts)
        out.append({"ts": s, "o": float(o), "h": float(h), "l": float(l),
                    "c": float(c), "v": float(v or 0)})
    return out


def _approve_champion(result: dict) -> dict:
    """Take the top model through VALIDATED -> PAPER_SHADOW (explicit approval)."""
    if not result.get("models"):
        return {"ok": False, "error": "no trained models"}
    best = max(result["models"], key=lambda m: m["metrics"]["accuracy"])
    reg = ModelRegistry(REGISTRY)
    try:
        reg.validate(best["model_id"], best["version"],
                     {"out_of_sample": best["metrics"],
                      "dataset_fingerprint": result["dataset_fingerprint"]})
        reg.approve_for_paper_shadow(best["model_id"], best["version"],
                                     approver="OWNER",
                                     note="QA champion selection (synthetic dataset)")
    except Exception as e:
        return {"ok": False, "error": "APPROVAL_FAILED", "detail": str(e)}
    return {"ok": True, "champion": f"{best['model_id']}@{best['version']}",
            "oos_accuracy": best["metrics"]["accuracy"]}


def _rollback_test(model_id: str, to_version: str) -> dict:
    from alpha.learning.train_artifact import rollback
    try:
        return rollback(REGISTRY, ARTIFACTS, model_id, to_version,
                        reason="QA rollback drill")
    except Exception as e:
        return {"ok": False, "error": "ROLLBACK_FAILED", "detail": str(e)}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--symbol", default=None)
    ap.add_argument("--db", default=None)
    ap.add_argument("--horizon", type=int, default=DEFAULT_HORIZON)
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()
    # Windows consoles default to cp1252; avoid UnicodeEncodeError on separators.
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    if args.symbol and args.db:
        bars = load_bars(args.db, args.symbol)
        data_label = "REAL:" + args.symbol.upper()
        source = f"{args.db}:{args.symbol}"
        if len(bars) < 400:
            print(json.dumps({"ok": False, "error": "INSUFFICIENT_DATA",
                              "detail": f"{len(bars)} bars for {args.symbol}; need >=400",
                              "source": source}), file=sys.stderr)
            return 2
    else:
        bars = synthetic_bars()
        data_label = "SYNTHETIC"
        source = "deterministic seed=20261206"

    os.makedirs(ARTIFACTS, exist_ok=True)
    first = run_training(bars, model_names=("LOGREG", "GBM"), horizon=args.horizon,
                         data_label=data_label, artifacts_dir=ARTIFACTS,
                         registry_path=REGISTRY, registered_by="ml_train")
    if not first.get("ok"):
        print(json.dumps(first))
        return 1

    approval = _approve_champion(first)

    # Challenger: retrain the same architecture into new versions. The registry
    # now has a PAPER_SHADOW incumbent, so compare_challenger makes a real
    # recommendation (it may still reject if it cannot beat by the margin).
    second = run_training(bars, model_names=("LOGREG", "RF"), horizon=args.horizon,
                          data_label=data_label, artifacts_dir=ARTIFACTS,
                          registry_path=REGISTRY, registered_by="ml_challenger")

    rollback = {"ok": False, "skipped": True}
    if approval.get("ok"):
        mid, ver = approval["champion"].split("@")
        rollback = _rollback_test(mid, ver)

    summary = {
        "ok": True,
        "data_label": data_label,
        "source": source,
        "dataset_fingerprint": first["dataset_fingerprint"],
        "feature_version": first["feature_version"],
        "rows": first["rows"],
        "train_rows": first["train_rows"],
        "test_rows": first["test_rows"],
        "purged_rows": first["purged_rows"],
        "embargo_rows": first["embargo_rows"],
        "champion_run": [{k: m[k] for k in
                          ("model", "model_id", "version", "metrics",
                           "baseline_accuracy", "artifact_ref",
                           "dataset_fingerprint")} for m in first["models"]],
        "approval": approval,
        "challenger_run": [{"model": m["model"], "version": m["version"],
                            "metrics": m["metrics"],
                            "champion_comparison": m["champion_comparison"]}
                           for m in second.get("models", [])],
        "rollback": rollback,
        "note": first["note"],
    }
    with open(os.path.join(ARTIFACTS, "last_training.json"), "w", encoding="utf-8") as fh:
        json.dump(summary, fh, indent=2, sort_keys=True)

    if args.json:
        print(json.dumps(summary, indent=2))
    else:
        print("== ML TRAINING ==")
        print(f"  dataset      : {data_label} ({source})")
        print(f"  fingerprint  : {summary['dataset_fingerprint'][:16]}…")
        print(f"  rows         : {summary['rows']} "
              f"(train {summary['train_rows']} / test {summary['test_rows']}, "
              f"purge {summary['purged_rows']}, embargo {summary['embargo_rows']})")
        for m in summary["champion_run"]:
            print(f"  trained      : {m['model_id']}@{m['version']} "
                  f"OOS acc {m['metrics']['accuracy']} (baseline {m['baseline_accuracy']})")
            print(f"                 artifact {os.path.relpath(m['artifact_ref'], ROOT)}")
        print(f"  approval     : {approval}")
        for m in summary["challenger_run"]:
            print(f"  challenger   : {m['model']} -> "
                  f"{m['champion_comparison']['decision']} "
                  f"({m['champion_comparison']['reason']})")
        print(f"  rollback     : {rollback}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
