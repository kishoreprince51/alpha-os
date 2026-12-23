"""Numerical and alignment validation harness for indicators.

Test battery (per master spec section J):
flat price, increasing, decreasing, missing values, short history, zero volume,
extreme values, warm-up behavior, output alignment.
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

SERIES_CASES = ("flat", "increasing", "decreasing", "missing", "short",
                "zero_volume", "extreme", "warmup_short")


def _series(kind: str, n: int = 120) -> pd.DataFrame:
    ts = np.arange(n, dtype=float)
    if kind == "flat":
        c = np.full(n, 100.0)
    elif kind == "increasing":
        c = np.linspace(100.0, 220.0, n)
    elif kind == "decreasing":
        c = np.linspace(220.0, 100.0, n)
    elif kind == "short":
        c = np.linspace(100.0, 110.0, 5)
        n = 5; ts = np.arange(n, dtype=float)
    elif kind == "extreme":
        c = np.linspace(1e6, 1e9, n)
    elif kind == "missing":
        c = np.linspace(100.0, 150.0, n)
        c[10:15] = np.nan
    else:
        c = np.linspace(100.0, 180.0, n)
    h = c * 1.01 if not np.isnan(c).all() else c
    l = c * 0.99
    o = c
    v = np.full(n, 1000.0)
    if kind == "zero_volume":
        v = np.zeros(n)
    return pd.DataFrame({"ts": ts, "o": o, "h": h, "l": l, "c": c, "v": v}, index=range(n))


def _run(spec: dict, case: str, df: pd.DataFrame) -> dict:
    fn = spec["compute"]
    params = spec.get("params") or {}
    try:
        out = fn(df, params)
    except Exception as e:  # honest failure captured
        return {"case": case, "ok": False, "error": f"{type(e).__name__}: {e}"}
    if not isinstance(out, (pd.Series, pd.DataFrame)):
        return {"case": case, "ok": False, "error": "output is not Series/DataFrame"}
    if len(out) != len(df):
        return {"case": case, "ok": False, "error": f"alignment: {len(out)} != {len(df)}"}
    if not out.index.equals(df.index):
        return {"case": case, "ok": False, "error": "index misaligned"}
    if isinstance(out, pd.DataFrame):
        if out.shape[1] != len(spec.get("outputs") or []):
            return {"case": case, "ok": False, "error": "output columns mismatch schema"}
        finite = bool(np.isfinite(out.to_numpy(dtype=float)).any())
    else:
        finite = bool(np.isfinite(out.to_numpy(dtype=float)).any())
    return {"case": case, "ok": True, "finite_values": finite}


def validate_indicator(spec: dict) -> dict:
    """Run the full battery. A case passes if it completes and aligns; a
    too-short series may legitimately yield all-NaN (no crash)."""
    checks: list[dict] = []
    for case in SERIES_CASES:
        if case == "warmup_short":
            df = _series("increasing", max(2, int(spec.get("warmup", 1)) - 1))
        else:
            df = _series(case)
        r = _run(spec, case, df)
        if r["ok"] and case in ("flat", "increasing", "decreasing", "extreme"):
            # normal series with enough bars must produce at least one finite value
            if len(df) > int(spec.get("warmup", 0)) and not r.get("finite_values"):
                r = {"case": case, "ok": False, "error": "no finite output on a normal series"}
        if r["ok"] and case == "warmup_short":
            # too-short history must not crash; finite values are not required.
            r["note"] = "short history handled (all-NaN allowed)"
        checks.append(r)
    passed = sum(1 for c in checks if c["ok"])
    failed = [c for c in checks if not c["ok"]]
    return {"indicator_id": spec["indicator_id"], "status": "PASS" if not failed else "FAIL",
            "passed": passed, "total": len(checks), "checks": checks, "failures": failed}


def validate_catalog(catalog: Any) -> dict:
    results = {}
    for spec in catalog.all():
        res = validate_indicator(spec)
        results[spec["indicator_id"]] = res
        if hasattr(catalog, "set_validation"):
            catalog.set_validation(spec["indicator_id"], res["status"])
    return {"status": "PASS" if all(r["status"] == "PASS" for r in results.values()) else "FAIL",
            "indicators": results}
