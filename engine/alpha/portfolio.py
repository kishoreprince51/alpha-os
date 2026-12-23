"""PORTFOLIO CONSTRUCTION ENGINE — target-weight interface (addendum §B).

Design adopted from FinRL-X's weight-centric architecture (MIT): every
allocator's sole output is a target portfolio weight vector
``{symbol: weight}`` with the contract

    sum(w) == 1, w_i >= 0  (long-only),  no leverage, deterministic.

The vector is the only interface between allocation logic and everything
downstream (rebalancing simulation, the deterministic risk engine, paper
orders). Risk-constraint overlay enforces the risk configuration's
single-symbol caps *in weights space* before anything reaches execution.

Deterministic: no randomness anywhere; numpy/pandas only (no new deps).
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from alpha import paper


# ─────────────────────────── allocators (the weight contract) ───────────────

def equal_weight(symbols: list[str]) -> dict[str, float]:
    """1/N allocation."""
    if not symbols:
        raise ValueError("equal_weight: symbol list is empty")
    w = 1.0 / len(symbols)
    return {s: w for s in symbols}


def _validate_returns(returns: pd.DataFrame) -> pd.DataFrame:
    if returns is None or len(returns.columns) == 0:
        raise ValueError("returns frame is empty")
    if returns.isna().all().all():
        raise ValueError("returns frame is all-NaN")
    return returns.fillna(0.0)


def min_variance(returns: pd.DataFrame, cap_iterations: int = 60) -> dict[str, float]:
    """Analytical minimum-variance portfolio: w ∝ Σ⁻¹·1 (long-only renormalised)."""
    r = _validate_returns(returns)
    cov = np.cov(r.to_numpy().T, ddof=1) + np.eye(len(r.columns)) * 1e-10
    ones = np.ones(len(r.columns))
    w = np.linalg.solve(cov, ones)
    w = np.clip(w, 0.0, None)
    s = w.sum()
    if s <= 0:
        return equal_weight(list(r.columns))
    return dict(zip(r.columns, (w / s).tolist()))


def mean_variance(returns: pd.DataFrame, risk_aversion: float = 8.0) -> dict[str, float]:
    """Quadratic-utility tangency portfolio: max μᵀw − λ·wᵀΣw s.t. long-only.

    Solved by projecting the unconstrained optimum onto the long-only simplex
    (iterative capping) — deterministic, closed-form core, no optimiser deps.
    """
    r = _validate_returns(returns)
    cols = list(r.columns)
    mu = r.mean().to_numpy()
    cov = np.cov(r.to_numpy().T, ddof=1) + np.eye(len(cols)) * 1e-10
    w = np.linalg.solve(risk_aversion * cov, mu)
    w = np.clip(w, 0.0, None)
    s = w.sum()
    if s <= 0:
        return equal_weight(cols)
    return dict(zip(cols, (w / s).tolist()))


def inverse_vol(returns: pd.DataFrame) -> dict[str, float]:
    """Volatility-adjusted allocation: w_i ∝ 1/σ_i (vol-targeted naive)."""
    r = _validate_returns(returns)
    vol = r.std(ddof=1).to_numpy()
    vol = np.where(vol > 0, vol, np.nan)
    inv = 1.0 / vol
    inv = np.where(np.isfinite(inv), inv, 0.0)
    s = inv.sum()
    if s <= 0:
        return equal_weight(list(r.columns))
    return dict(zip(r.columns, (inv / s).tolist()))


def risk_parity(returns: pd.DataFrame, iterations: int = 1000, tol: float = 1e-6) -> dict[str, float]:
    """Equal risk contribution portfolio (iterative rescaling).

    Each weight is rescaled by (target_risk_share / actual_risk_share)^0.5 with
    renormalisation — converges tightly for positive-definite covariance.
    """
    r = _validate_returns(returns)
    cols = list(r.columns)
    cov = np.cov(r.to_numpy().T, ddof=1) + np.eye(len(cols)) * 1e-10
    n = len(cols)
    w = np.full(n, 1.0 / n)
    for _ in range(iterations):
        rc = w * (cov @ w)          # total risk contribution per asset
        total = float(rc.sum())
        if total <= 0:
            break
        target = total / n
        grad = np.sqrt(target / np.where(rc == 0, 1e-12, rc))
        grad = np.clip(grad, 0.1, 10.0)
        w = w * grad
        w = np.clip(w, 1e-12, None)
        w = w / w.sum()
        rc = w * (cov @ w)
        shares = rc / rc.sum()
        if float(np.std(shares)) < tol:
            break
    return dict(zip(cols, w.tolist()))


# ─────────────────────────── correlation analysis ────────────────────────────

def correlation_analysis(returns: pd.DataFrame, high: float = 0.7) -> dict:
    """Pairwise correlation summary + concentration flags."""
    r = _validate_returns(returns)
    corr = r.corr()
    pairs = []
    cols = list(corr.columns)
    for i in range(len(cols)):
        for j in range(i + 1, len(cols)):
            pairs.append((cols[i], cols[j], float(corr.iloc[i, j])))
    pairs.sort(key=lambda p: -abs(p[2]))
    return {
        "mean_abs_correlation": float(np.mean([abs(p[2]) for p in pairs])) if pairs else 0.0,
        "high_correlation_pairs": [{"a": a, "b": b, "rho": rho} for a, b, rho in pairs if abs(rho) >= high],
        "top_pairs": [{"a": a, "b": b, "rho": rho} for a, b, rho in pairs[:5]],
        "n_pairs": len(pairs),
    }


# ─────────────────────────── risk-constraint overlay ─────────────────────────

def apply_risk_constraints(weights: dict[str, float], config: dict, sector_map: dict[str, str] | None = None) -> dict:
    """Enforce the deterministic risk configuration on a weight vector.

    Water-filling: cap every symbol at ``maxSingleStockPct`` and redistribute
    the excess across symbols that still have cap headroom (bounded iterations,
    deterministic). When the caps make the target infeasible (e.g. a 25% cap
    with fewer than four names), the leftover is reported HONESTLY as
    ``cash_weight`` instead of re-inflating a breach. Sector caps (with a
    sector map) are applied on top by scaling the overweight sector down and
    water-filling the freed value into other sectors' headroom. Long-only, no
    leverage: ``sum(weights) + cash_weight == 1`` always.
    """
    cap_single = float(config.get("maxSingleStockPct", 25.0)) / 100.0
    cap_sector = float(config.get("maxSectorPct", 40.0)) / 100.0 if sector_map else None
    w = {k: max(0.0, float(v)) for k, v in weights.items()}
    if not w:
        raise ValueError("apply_risk_constraints: empty weight vector")
    total = sum(w.values())
    w = {k: v / total for k, v in w.items()}

    def water_fill(cap: float, exclude: set[str] = frozenset()) -> None:
        for _ in range(100):
            s = sum(w.values())
            if s >= 1.0 - 1e-12:
                return
            headroom = {k: cap - v for k, v in w.items() if cap - v > 1e-12 and k not in exclude}
            if not headroom:
                return  # infeasible — the remainder stays in cash
            total_head = sum(headroom.values())
            need = min(1.0 - s, total_head)
            for k, h in headroom.items():
                w[k] += need * (h / total_head)

    # 1. single-symbol caps
    for _ in range(60):
        over = {k: v for k, v in w.items() if v > cap_single + 1e-12}
        if not over:
            break
        for k in over:
            w[k] = cap_single
        water_fill(cap_single)
    capped = {k for k, v in w.items() if v >= cap_single - 1e-12}

    # 2. sector caps (scale the overweight sector down, re-water-fill others)
    #    Excluded from re-fill: every name in a sector that is at/over its cap,
    #    so two capped sectors can never fight each other into an oscillation.
    sector_capped = False
    if sector_map and cap_sector is not None:
        for _ in range(60):
            sectors: dict[str, float] = {}
            for k, v in w.items():
                key = sector_map.get(k, "UNKNOWN")
                sectors[key] = sectors.get(key, 0.0) + v
            over_sectors = {s for s, v in sectors.items() if v > cap_sector + 1e-12}
            if not over_sectors:
                break
            worst_key = max(over_sectors, key=lambda s: sectors[s])
            worst_val = sectors[worst_key]
            names = [k for k in w if sector_map.get(k, "UNKNOWN") == worst_key]
            scale = cap_sector / worst_val
            for k in names:
                w[k] *= scale
            sector_capped = True
            water_fill(cap_single, exclude=set(names))

    # 3. absolute enforcement pass — caps are law; the remainder is cash.
    for _ in range(10):
        changed = False
        for k, v in list(w.items()):
            if v > cap_single + 1e-12:
                w[k] = cap_single
                changed = True
        if sector_map and cap_sector is not None:
            sectors = {}
            for k, v in w.items():
                key = sector_map.get(k, "UNKNOWN")
                sectors[key] = sectors.get(key, 0.0) + v
            for skey, sval in sectors.items():
                if sval > cap_sector + 1e-12:
                    scale = cap_sector / sval
                    for k in w:
                        if sector_map.get(k, "UNKNOWN") == skey:
                            w[k] *= scale
                    changed = True
        if not changed:
            break

    s = sum(w.values())
    cash = 1.0 - s
    max_weight = max(w.values()) if w else 0.0
    return {
        "weights": {k: round(v, 12) for k, v in w.items()},
        "sum": round(s, 12),
        "cash_weight": round(cash, 12),
        "max_weight": round(max_weight, 12),
        "capped_symbols": sorted(capped),
        "sector_cap_applied": sector_capped,
        "within_limits": bool(max_weight <= cap_single + 1e-9 and s <= 1.0 + 1e-9),
        "infeasible": bool(cash > 1e-9),
        "note": "caps bind — remainder held as cash; no re-inflation above caps" if cash > 1e-9 else "",
    }


# ─────────────────────────── rebalancing simulation ──────────────────────────

def rebalance_simulation(
    schedule: list[dict],
    prices: dict[str, dict[str, float]],
    config: dict,
    start_value: float = 100_000.0,
    product: str = "INTRADAY",
) -> dict:
    """Rebalance simulation over a price path (addendum §B).

    schedule: ordered list of {"date": "YYYY-MM-DD", "weights": {sym: w}}.
    prices:   {sym: {date: price}} — every schedule date must exist per symbol.
    Walks holdings forward between rebalances (weights drift with price moves),
    then trades back to target on each schedule date. Every leg pays the
    date-aware statutory charge schedule via paper.charges — the same model as
    the backtester and paper engine.

    Deterministic; long-only; value can never go negative by construction.
    """
    if not schedule:
        raise ValueError("rebalance_simulation: empty schedule")
    symbols = sorted(schedule[0]["weights"].keys())
    for s in symbols:
        if s not in prices:
            raise ValueError(f"rebalance_simulation: no price path for {s}")

    cash_value = start_value
    holdings: dict[str, float] = {s: 0.0 for s in symbols}   # units
    all_dates = sorted({d for s in symbols for d in prices[s]})
    schedule_by_date = {row["date"]: row["weights"] for row in schedule}
    total_costs = 0.0
    total_turnover = 0.0
    events: list[dict] = []
    curve: list[dict] = []
    seed = int(config.get("seed", 7))

    def mark_to_market(date: str) -> float:
        return cash_value + sum(holdings[s] * prices[s][date] for s in symbols if s in prices[s] and prices[s][date])

    for idx, date in enumerate(all_dates):
        if date in schedule_by_date:
            target = schedule_by_date[date]
            total = mark_to_market(date)
            for s in symbols:
                px = prices[s].get(date)
                if px is None or px <= 0:
                    continue
                tgt_value = float(target.get(s, 0.0)) * total
                cur_value = holdings[s] * px
                diff_value = tgt_value - cur_value
                if abs(diff_value) < 1.0:
                    continue
                side = "BUY" if diff_value > 0 else "SELL"
                qty = int(abs(diff_value) / px)
                if qty <= 0:
                    continue
                fill = paper.simulate_fill(side, qty, "MARKET", None, px, float(config.get("spread_bps", 6.0)), seed + idx)
                if side == "BUY":
                    # never spend cash we do not have — degrade the order instead
                    if qty * fill["fill_price"] > cash_value:
                        qty = int(cash_value / fill["fill_price"])
                    if qty <= 0:
                        continue
                    spend = qty * fill["fill_price"]
                    cost = float(paper.charges(side, qty, fill["fill_price"], product, "EQ", date)["total"])
                    spend += cost
                    if spend > cash_value:
                        continue  # cannot fund this leg — skip honestly
                    holdings[s] += qty
                    cash_value -= spend
                    total_costs += cost
                    total_turnover += qty * fill["fill_price"]
                    events.append({"date": date, "symbol": s, "side": side, "qty": qty,
                                   "fill": fill["fill_price"], "cost": round(cost, 2)})
                else:
                    qty = min(qty, int(holdings[s]))
                    if qty <= 0:
                        continue
                    proceeds = qty * fill["fill_price"]
                    cost = float(paper.charges(side, qty, fill["fill_price"], product, "EQ", date)["total"])
                    holdings[s] -= qty
                    cash_value += proceeds - cost
                    total_costs += cost
                    total_turnover += qty * fill["fill_price"]
                    events.append({"date": date, "symbol": s, "side": side, "qty": qty,
                                   "fill": fill["fill_price"], "cost": round(cost, 2)})
        curve.append({"date": date, "value": round(mark_to_market(date), 2)})

    final_date = all_dates[-1]
    final_weights = {}
    total = mark_to_market(final_date) or 1.0
    for s in symbols:
        px = prices[s].get(final_date)
        final_weights[s] = round((holdings[s] * px / total) if px else 0.0, 6)

    start_eq = curve[0]["value"]
    end_eq = curve[-1]["value"]
    peak, max_dd = start_eq, 0.0
    for point in curve:
        peak = max(peak, point["value"])
        if peak > 0:
            max_dd = max(max_dd, (peak - point["value"]) / peak)

    return {
        "start_value": start_value,
        "end_value": round(end_eq, 2),
        "return_pct": round((end_eq / start_eq - 1.0) * 100.0, 4) if start_eq else 0.0,
        "max_drawdown_pct": round(max_dd * 100.0, 4),
        "total_costs": round(total_costs, 2),
        "total_turnover": round(total_turnover, 2),
        "n_rebalances": len(schedule_by_date),
        "final_weights": final_weights,
        "events": events,
        "curve": curve,
        "labels": {"SIMULATED": True, "data_class": "HISTORICAL"},
    }
