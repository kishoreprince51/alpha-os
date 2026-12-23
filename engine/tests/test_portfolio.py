"""Portfolio Construction Engine tests (addendum §B).

The weight contract (sum=1, long-only, no leverage) is the interface between
allocation and the deterministic risk engine — these tests enforce it, the
allocator behaviours, the risk-constraint overlay, and the rebalancing
simulation's cost accounting.
"""
import numpy as np
import pandas as pd
import pytest

from alpha import portfolio as pf


def _returns_frame(seed: int = 7) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    dates = pd.bdate_range("2026-01-01", periods=300)
    # three assets with distinct vol/mean profiles + one correlated pair
    a = rng.normal(0.0004, 0.010, 300)
    b = rng.normal(0.0002, 0.004, 300)
    c = a * 0.9 + rng.normal(0.0001, 0.004, 300)  # highly correlated with A
    return pd.DataFrame({"AAA": a, "BBB": b, "CCC": c}, index=dates)


def test_equal_weight_sums_to_one_and_is_uniform():
    w = pf.equal_weight(["A", "B", "C", "D"])
    assert len(w) == 4
    assert abs(sum(w.values()) - 1.0) < 1e-12
    assert len(set(w.values())) == 1
    with pytest.raises(ValueError):
        pf.equal_weight([])


def test_min_variance_beats_equal_weight_on_volatility():
    r = _returns_frame()
    w_min = pf.min_variance(r)
    w_eq = pf.equal_weight(list(r.columns))
    cov = r.cov()
    vol = lambda w: float(np.sqrt(np.array(list(w.values())) @ cov.to_numpy() @ np.array(list(w.values()))))
    assert vol(w_min) <= vol(w_eq) + 1e-9


def test_mean_variance_favors_the_higher_sharpe_asset():
    r = _returns_frame()
    w = pf.mean_variance(r)
    assert abs(sum(w.values()) - 1.0) < 1e-9
    assert min(w.values()) >= 0.0  # long-only, no leverage
    mu = r.mean()
    vol = r.std()
    best = max(r.columns, key=lambda c: mu[c] / vol[c])
    assert w[best] == max(w.values())


def test_risk_parity_equalises_risk_contributions():
    r = _returns_frame()
    w = pf.risk_parity(r)
    cols = list(r.columns)
    cov = r.cov().to_numpy()
    vec = np.array([w[c] for c in cols])
    rc = vec * (cov @ vec)
    shares = rc / rc.sum()
    assert float(np.std(shares)) < 0.03, f"risk contributions should be near-equal: {shares}"


def test_inverse_vol_sums_to_one():
    w = pf.inverse_vol(_returns_frame())
    assert abs(sum(w.values()) - 1.0) < 1e-9
    assert all(v >= 0 for v in w.values())


def test_risk_constraint_overlay_enforces_caps_and_contract():
    # feasible case: 5 assets, 25% cap — exact solution exists
    w = {"AAA": 0.6, "BBB": 0.1, "CCC": 0.1, "DDD": 0.1, "EEE": 0.1}
    res = pf.apply_risk_constraints(w, {"maxSingleStockPct": 25.0})
    assert res["within_limits"] is True
    assert res["sum"] == pytest.approx(1.0, abs=1e-9)
    assert res["cash_weight"] == pytest.approx(0.0, abs=1e-9)
    assert res["max_weight"] <= 0.25 + 1e-9
    assert all(v >= 0 for v in res["weights"].values())
    assert set(res["capped_symbols"]) == {"AAA"}
    # infeasible case: 25% cap with 3 assets cannot sum to 1 — the overlay must
    # say so HONESTLY (remainder = cash) instead of pretending it worked
    res2 = pf.apply_risk_constraints({"AAA": 0.9, "BBB": 0.06, "CCC": 0.04}, {"maxSingleStockPct": 25.0})
    assert res2["within_limits"] is True
    assert res2["cash_weight"] > 0.24
    assert res2["max_weight"] <= 0.25 + 1e-9
    assert "cash" in res2["note"]


def test_risk_constraint_overlay_respects_sector_caps():
    w = {"A1": 0.3, "A2": 0.3, "B1": 0.4}
    sector_map = {"A1": "IT", "A2": "IT", "B1": "BANK"}
    res = pf.apply_risk_constraints(w, {"maxSingleStockPct": 50.0, "maxSectorPct": 45.0}, sector_map=sector_map)
    it = res["weights"]["A1"] + res["weights"]["A2"]
    assert it <= 0.45 + 1e-9
    assert res["sector_cap_applied"] is True
    assert res["within_limits"] is True


def test_rebalance_simulation_pays_charges_and_tracks_weights():
    dates = [d.strftime("%Y-%m-%d") for d in pd.bdate_range("2026-01-01", periods=60)]
    px = 100.0
    prices = {"AAA": {d: px + 0.5 * i for i, d in enumerate(dates)},
              "BBB": {d: px - 0.2 * i for i, d in enumerate(dates)}}
    schedule = [
        {"date": dates[0], "weights": {"AAA": 0.5, "BBB": 0.5}},
        {"date": dates[40], "weights": {"AAA": 0.25, "BBB": 0.75}},
    ]
    res = pf.rebalance_simulation(schedule, prices, {"seed": 7, "spread_bps": 6.0})
    assert res["start_value"] == 100_000.0
    assert res["total_costs"] >= 0.0
    assert res["n_rebalances"] == 2
    # drifted holdings + cash: final weights need not sum to exactly 1 —
    # the contract is sum <= 1 with the remainder in cash
    assert 0.0 < sum(res["final_weights"].values()) <= 1.0 + 1e-6
    assert len(res["events"]) >= 2 and {e["side"] for e in res["events"]} == {"BUY", "SELL"}
    assert len(res["curve"]) == 60
    assert res["curve"][0]["date"] == dates[0] and res["curve"][-1]["date"] == dates[-1]
    assert res["labels"]["SIMULATED"] is True
    # determinism: identical inputs → identical outputs
    again = pf.rebalance_simulation(schedule, prices, {"seed": 7, "spread_bps": 6.0})
    assert again == res


def test_correlation_analysis_finds_the_planted_pair():
    r = _returns_frame()
    res = pf.correlation_analysis(r, high=0.7)
    pairs = {(p["a"], p["b"]) for p in res["high_correlation_pairs"]}
    assert ("AAA", "CCC") in pairs or ("CCC", "AAA") in pairs
    assert res["n_pairs"] == 3
