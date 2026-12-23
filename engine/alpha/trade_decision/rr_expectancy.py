"""Risk/Reward and expectancy engine.

R_Multiple = RealizedPnL / InitialTradeRisk
Expectancy = WinProbability × AverageWin − LossProbability × AverageLoss − AverageCosts

Probabilities come ONLY from supplied strategy history (actual closed trades,
ideally out-of-sample). Nothing is invented: with insufficient history the
engine reports UNKNOWN with the sample-size limitation attached, and callers
must not market that as a statistical edge.
"""
from __future__ import annotations

import math

from alpha import EngineError


def trade_rr(entry: float, stop: float, targets: list[float], qty: int,
             fee_buffer_per_unit: float = 0.0) -> dict:
    """Static pre-trade metrics for one candidate (before any history exists)."""
    entry, stop = float(entry), float(stop)
    if not (math.isfinite(entry) and math.isfinite(stop) and entry > 0 and stop > 0):
        raise EngineError("NUMERIC_INVALID", "entry/stop must be finite positive")
    risk = abs(entry - stop)
    if risk <= 0:
        raise EngineError("BAD_INPUT", "entry == stop: no risk geometry")
    if int(qty) <= 0:
        raise EngineError("BAD_INPUT", "qty must be positive")
    initial_risk = risk * int(qty)
    t_rews = [round((abs(float(t) - entry)) * int(qty), 2) for t in targets]
    gross_rewards = t_rews
    # net potential reward nets out round-trip transaction costs (buffer/units)
    costs = float(fee_buffer_per_unit) * int(qty) * 2  # entry + exit
    nets = [round(g - costs, 2) for g in gross_rewards]
    be_win_rate = round(costs / (initial_risk + costs) * 100, 3) if (initial_risk + costs) > 0 else None
    return {"initial_risk": round(initial_risk, 2),
            "risk_per_unit": round(risk, 4),
            "potential_rewards_gross": gross_rewards,
            "potential_rewards_net": nets,
            "round_trip_cost_estimate": round(costs, 2),
            "reward_risk_ratios": [round(t_rews[0] / initial_risk, 3)] if initial_risk > 0 and t_rews else [],
            "break_even_win_rate_pct": be_win_rate,
            "note": "static geometry metrics; win probability requires validated history"}


def strategy_expectancy(history: list[dict], strategy: str = "", min_sample: int = 20) -> dict:
    """Compute expectancy + R-multiple stats from actual closed trades.

    history rows: {pnl (net), initial_risk, costs?, strategy?, out_of_sample?}
    Trades without a positive initial_risk are excluded and counted (a trade
    with zero declared risk has no honest R geometry).
    """
    rows = []
    excluded = 0
    for h in history or []:
        try:
            pnl = float(h.get("pnl"))
            risk = float(h.get("initial_risk") or 0)
        except (TypeError, ValueError):
            excluded += 1
            continue
        if not (math.isfinite(pnl) and math.isfinite(risk) and risk > 0):
            excluded += 1
            continue
        rows.append({"pnl": pnl, "risk": risk,
                     "costs": float(h.get("costs") or 0),
                     "r": pnl / risk})
    n = len(rows)
    if n == 0:
        return {"strategy": strategy, "status": "UNKNOWN", "sample_size": 0, "excluded_rows": excluded,
                "limitation": "no valid closed-trade history supplied — expectancy UNKNOWN, never invented"}
    wins = [r for r in rows if r["pnl"] > 0]
    losses = [r for r in rows if r["pnl"] <= 0]
    win_p = len(wins) / n
    loss_p = len(losses) / n
    avg_win = sum(w["pnl"] for w in wins) / len(wins) if wins else 0.0
    avg_loss = abs(sum(l["pnl"] for l in losses) / len(losses)) if losses else 0.0
    avg_cost = sum(r["costs"] for r in rows) / n
    expectancy = win_p * avg_win - loss_p * avg_loss - avg_cost
    rs = sorted(r["r"] for r in rows)
    r_mean = sum(rs) / n
    r_std = (sum((x - r_mean) ** 2 for x in rs) / n) ** 0.5 if n > 1 else 0.0
    worst = rs[0]
    # standard error of mean expectancy (per-trade) — honesty about confidence
    sem = r_std / math.sqrt(n) if n > 1 else None
    conf = "LOW" if n < min_sample else ("MODERATE" if n < 3 * min_sample else "HIGH")
    return {
        "strategy": strategy, "status": "OK", "sample_size": n, "excluded_rows": excluded,
        "win_probability": round(win_p, 4), "loss_probability": round(loss_p, 4),
        "avg_winner": round(avg_win, 2), "avg_loser": round(avg_loss, 2),
        "avg_costs": round(avg_cost, 2),
        "expectancy": round(expectancy, 4),
        "expectancy_r": round(r_mean, 4),
        "r_multiple": {"mean": round(r_mean, 3), "std": round(r_std, 3),
                       "min": round(worst, 3), "max": round(rs[-1], 3)},
        "expectancy_sem_r": round(sem, 4) if sem is not None else None,
        "confidence": conf,
        "out_of_sample_only": all(h.get("out_of_sample") for h in history if h.get("pnl") is not None) if n else False,
        "limitation": ("sample below policy minimum %d — treat expectancy as indicative only" % min_sample) if conf == "LOW" else None,
        "note": "expectancy from supplied history only; drawdown stats belong to the portfolio engine",
    }
