"""Kronos forecasting service tests — contract, honesty labels, math sanity."""
import numpy as np
import pytest

from alpha import kronos


def _bars(n=180, seed=3):
    rng = np.random.default_rng(seed)
    px, out, ts = 100.0, [], 1_700_000_000
    for i in range(n):
        o = px
        drift = 0.0004 if i % 3 else -0.0002
        c = o * np.exp(drift + rng.normal(0, 0.012))
        h = max(o, c) * (1 + abs(rng.normal(0, 0.004)))
        l = min(o, c) * (1 - abs(rng.normal(0, 0.004)))
        out.append({"ts": ts + i * 86400, "o": round(o, 2), "h": round(h, 2),
                    "l": round(l, 2), "c": round(c, 2), "v": float(rng.integers(1e5, 5e6))})
        px = c
    return out


def test_forecast_contract_and_labels():
    out = kronos.forecast("TEST", _bars(), horizon=5, source="MOCK")
    assert out["symbol"] == "TEST"
    assert out["backend"] in {"KRONOS_MINI", "STATISTICAL"}
    assert out["model_version"]
    assert out["input"]["bars"] == 180
    assert out["input"]["source"] == "MOCK"
    assert len(out["forecast_steps"]) == 5
    assert "guarantee" not in out["disclaimer"].lower().replace("not guaranteed", "")
    # honesty label present for fallback
    if out["backend"] == "STATISTICAL":
        assert "did NOT run" in out["backend_honesty"]


def test_quantiles_monotonic_and_widening():
    out = kronos.forecast("TEST", _bars(), horizon=8)
    for s in out["forecast_steps"]:
        assert s["p5"] <= s["p25"] <= s["p50"] <= s["p75"] <= s["p95"]
    first = out["forecast_steps"][0]
    last = out["forecast_steps"][-1]
    assert (last["p95"] - last["p5"]) >= (first["p95"] - first["p5"]) * 0.9


def test_deterministic_with_seed():
    bars = _bars()
    a = kronos.forecast("T", bars, horizon=3)
    b = kronos.forecast("T", bars, horizon=3)
    assert a["forecast_steps"] == b["forecast_steps"]


def test_validation_reported():
    out = kronos.forecast("TEST", _bars(240), horizon=5)
    v = out["validation"]
    assert v["status"] == "OK"
    assert 0.0 <= v["directional_hit_rate"] <= 1.0
    assert 0.0 <= v["persistence_baseline_hit_rate"] <= 1.0
    assert v["verdict"] in {"NO_EDGE", "WEAK_EDGE"}


def test_insufficient_bars_rejected():
    with pytest.raises(ValueError):
        kronos.forecast("TEST", _bars(20), horizon=5)


def test_horizon_clamped():
    out = kronos.forecast("TEST", _bars(), horizon=99)
    assert len(out["forecast_steps"]) == 20
    out2 = kronos.forecast("TEST", _bars(), horizon=0)
    assert len(out2["forecast_steps"]) == 1
