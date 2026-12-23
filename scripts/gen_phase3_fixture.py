"""Generate the deterministic TEST_ONLY multi-regime daily fixture for Phase 3.

This dataset is SYNTHETIC and labelled TEST_ONLY. It exists only to exercise
the validation engine. It is never genuine market data and can never grant
paper-trading eligibility.

Construction: deterministic alternating trend legs (up / down / high-vol
sideways) so that long/short trend systems see repeated entries, bull episodes,
bear episodes, sideways chop and high-volatility clusters.
"""
from __future__ import annotations

import csv
import json
import math
from datetime import date, timedelta
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parents[1] / "experiments" / "validation" / "fixtures"
OUT.mkdir(parents=True, exist_ok=True)

# (leg_name, days, daily_drift, daily_vol, chop_amp)
LEGS = [
    ("up", 34, 0.0075, 0.007, 0.0),
    ("pullback", 16, -0.0060, 0.010, 0.0),
    ("up", 30, 0.0085, 0.008, 0.0),
    ("chop", 42, 0.0002, 0.011, 0.030),
    ("down", 26, -0.0070, 0.010, 0.0),
    ("volatile", 30, 0.0005, 0.034, 0.060),
    ("up", 32, 0.0078, 0.007, 0.0),
    ("down", 24, -0.0075, 0.011, 0.0),
    ("chop", 40, 0.0000, 0.012, 0.035),
    ("up", 36, 0.0070, 0.008, 0.0),
    ("pullback", 18, -0.0065, 0.010, 0.0),
    ("volatile", 26, -0.0005, 0.033, 0.050),
    ("up", 30, 0.0080, 0.008, 0.0),
    ("down", 26, -0.0072, 0.011, 0.0),
    ("chop", 38, 0.0002, 0.011, 0.030),
    ("up", 34, 0.0076, 0.007, 0.0),
    ("down", 24, -0.0078, 0.010, 0.0),
    ("volatile", 28, 0.0000, 0.035, 0.055),
    ("up", 32, 0.0074, 0.008, 0.0),
    ("pullback", 16, -0.0062, 0.010, 0.0),
    ("chop", 40, 0.0000, 0.012, 0.030),
    ("up", 30, 0.0082, 0.008, 0.0),
    ("down", 26, -0.0070, 0.011, 0.0),
    ("up", 36, 0.0076, 0.008, 0.0),
    ("volatile", 28, 0.0002, 0.036, 0.060),
    ("chop", 40, 0.0000, 0.011, 0.032),
    ("up", 32, 0.0080, 0.008, 0.0),
    ("down", 24, -0.0074, 0.010, 0.0),
    ("up", 34, 0.0077, 0.007, 0.0),
    ("pullback", 18, -0.0060, 0.010, 0.0),
    ("chop", 40, 0.0001, 0.012, 0.035),
    ("up", 32, 0.0079, 0.008, 0.0),
    ("down", 26, -0.0072, 0.011, 0.0),
    ("volatile", 26, 0.0003, 0.034, 0.050),
    ("up", 34, 0.0078, 0.008, 0.0),
    ("chop", 36, 0.0000, 0.011, 0.030),
]
# ~ 1128 bars; repeat the leg cycle once with a different RNG stream for ~2256 bars
REPEAT = 1


def main() -> None:
    rng = np.random.default_rng(20260303)
    rows = []
    price = 1000.0
    d = date(2015, 1, 1)

    def next_bd(x: date) -> date:
        x = x + timedelta(days=1)
        while x.weekday() >= 5:
            x += timedelta(days=1)
        return x

    for _rep in range(1 + REPEAT):
        for _name, n, drift, vol, chop in LEGS:
            for k in range(n):
                d = next_bd(d)
                prev = price
                shock = rng.normal(drift, vol)
                if chop > 0:
                    shock += chop * math.sin(2.0 * math.pi * k / 9.0) * 0.35
                # mild dip inside each up/down leg so crossovers are testable
                if chop == 0:
                    shock += 0.0045 * math.sin(2.0 * math.pi * k / 7.0)
                price = max(50.0, price * (1.0 + shock))
                o = prev * (1.0 + rng.normal(0, vol * 0.18))
                c = price
                h = max(o, c) * (1.0 + abs(rng.normal(0, vol * 0.35)))
                l = min(o, c) * (1.0 - abs(rng.normal(0, vol * 0.35)))
                v = float(rng.integers(400_000, 2_500_000))
                rows.append({"ts": d.isoformat(), "o": round(o, 2), "h": round(h, 2), "l": round(l, 2), "c": round(c, 2), "v": int(v)})
    path = OUT / "test_only_regime_daily.csv"
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["ts", "o", "h", "l", "c", "v"])
        w.writeheader()
        w.writerows(rows)
    meta = {
        "dataset_id": "TEST_ONLY_REGIME_DAILY_V1",
        "classification": "TEST_ONLY",
        "securities_label": "SYNTHETIC TEST FIXTURE — NOT MARKET DATA",
        "rows": len(rows),
        "first_ts": rows[0]["ts"],
        "last_ts": rows[-1]["ts"],
        "provider": "ALPHA_OS_SYNTHETIC_FIXTURE",
        "exchange": "SYNTHETIC",
        "instrument": "TEST_INDEX",
        "timeframe": "1D",
        "provenance": "deterministic generator scripts/gen_phase3_fixture.py seed=20260303; alternating up/down/chop/high-vol legs repeated twice",
        "license": "INTERNAL_TEST_ONLY_NOT_FOR_REDISTRIBUTION",
        "generator": "scripts/gen_phase3_fixture.py",
        "seed": 20260303,
    }
    (OUT / "test_only_regime_daily.meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print("wrote", path, len(rows), rows[0]["ts"], rows[-1]["ts"])


if __name__ == "__main__":
    main()
