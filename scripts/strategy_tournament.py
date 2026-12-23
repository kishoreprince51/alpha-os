"""Executable Strategy Tournament (audit M-03 / S-10).

Runs genuinely different strategies over the SAME bars and cost model, ranks
them on explicit, separately-defined acceptance criteria, and rejects the ones
that fail. A deliberately poor candidate is included to prove the tournament
can reject a strategy, and the winner is NOT chosen on raw return alone.

The dataset is deterministic SYNTHETIC OHLCV (seed fixed). It proves the
tournament executes and discriminates; it does not demonstrate market alpha.

Usage:
    python scripts/strategy_tournament.py [--json]
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "engine"))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

from alpha.backtest import run as run_backtest  # noqa: E402
from ml_train import synthetic_bars  # noqa: E402

CRITERIA = {
    "MIN_TRADES": 20,
    "MIN_NET_RETURN_PCT": 0.0,
    "MAX_DRAWDOWN_PCT": 40.0,
    "MIN_PROFIT_FACTOR": 1.0,
}

CANDIDATES = [
    {"id": "sma_cross_v1", "strategy": "SMA_CROSS", "version": "1.0.0",
     "params": {"fast": 10, "slow": 30}, "intent": "trend-following baseline"},
    {"id": "rsi_reversion_v1", "strategy": "RSI_REVERSION", "version": "1.0.0",
     "params": {"buy_below": 40, "exit_above": 55}, "intent": "mean-reversion"},
    {"id": "supertrend_v1", "strategy": "SUPERTREND", "version": "1.0.0",
     "params": {}, "intent": "volatility trend"},
    {"id": "breakout20_v1", "strategy": "BREAKOUT_20", "version": "1.0.0",
     "params": {"n": 10}, "intent": "momentum breakout"},
    # Deliberately poor: a 2/3 SMA cross whipsaws on noise and pays costs on
    # every flip. Included to prove the tournament rejects, not to win.
    {"id": "sma_noise_v0", "strategy": "SMA_CROSS", "version": "0.0.1",
     "params": {"fast": 2, "slow": 3}, "intent": "DELIBERATELY POOR (noise churn)"},
]


def evaluate(candidate: dict, bars: list[dict]) -> dict:
    cfg = {
        "capital": 100000.0,
        "risk_pct_per_trade": 0.5,
        "spread_bps": 6.0,
        "product": "INTRADAY",
        "train_split_pct": 70.0,
        "folds": 3,
        "seed": 7,
        "data_source": "MOCK",
        "data_license": "self-generated synthetic data",
    }
    try:
        res = run_backtest(bars, candidate["strategy"], candidate["params"], cfg)
    except Exception as e:
        return {**candidate, "status": "ERROR", "error": str(e), "accepted": False,
                "rejection_reason": f"backtest error: {e}"}

    test = res.get("test", {}) or {}
    net = float(test.get("net_return_pct") or 0.0)
    trades = int(test.get("n_trades") or 0)
    dd = abs(float(test.get("max_drawdown_pct") or 0.0))
    pf_raw = test.get("profit_factor")
    pf = float(pf_raw) if isinstance(pf_raw, (int, float)) else None
    bench = float(res.get("buy_hold_test_pct") or 0.0)

    reasons = []
    if trades < CRITERIA["MIN_TRADES"]:
        reasons.append(f"{trades} trades < {CRITERIA['MIN_TRADES']}")
    if net <= CRITERIA["MIN_NET_RETURN_PCT"]:
        reasons.append(f"net {net:.2f}% <= {CRITERIA['MIN_NET_RETURN_PCT']}%")
    if dd > CRITERIA["MAX_DRAWDOWN_PCT"]:
        reasons.append(f"drawdown {dd:.1f}% > {CRITERIA['MAX_DRAWDOWN_PCT']}%")
    if pf is not None and pf < CRITERIA["MIN_PROFIT_FACTOR"]:
        reasons.append(f"profit factor {pf} < {CRITERIA['MIN_PROFIT_FACTOR']}")
    accepted = not reasons

    # Ranking score is used ONLY among accepted candidates. It explicitly
    # weights risk (drawdown) and rewards absolute return — never raw return
    # alone, and never benchmark outperformance in place of profitability.
    score = net - 0.5 * dd if accepted else None

    return {
        **candidate,
        "status": "OK",
        "accepted": accepted,
        "rejection_reason": None if accepted else "; ".join(reasons),
        "metrics": {
            "net_return_pct": round(net, 3),
            "benchmark_return_pct": round(bench, 3),
            "excess_vs_benchmark_pct": round(net - bench, 3),
            "n_trades": trades,
            "win_rate_pct": test.get("win_rate_pct"),
            "profit_factor": pf,
            "max_drawdown_pct": round(dd, 2),
            "sharpe": test.get("sharpe"),
        },
        "charges_total": res.get("charges_total"),
        "slippage_total": res.get("slippage_total"),
        "score": round(score, 3) if score is not None else None,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

    # Longer, more volatile deterministic series so the out-of-sample window
    # contains enough trades for the sample-size criterion to be meaningful.
    bars = synthetic_bars(n=4000, sigma=0.02)
    results = [evaluate(c, bars) for c in CANDIDATES]
    accepted = [r for r in results if r.get("accepted")]
    rejected = [r for r in results if not r.get("accepted")]
    accepted.sort(key=lambda r: r["score"], reverse=True)
    winner = accepted[0] if accepted else None
    poor = next((r for r in results if r["id"] == "sma_noise_v0"), None)

    out = {
        "ok": True,
        "ran_at": datetime.now(timezone.utc).isoformat(),
        "dataset": {
            "label": "SYNTHETIC",
            "seed": 20261206,
            "bars": len(bars),
            "note": "Deterministic synthetic OHLCV; proves execution, not alpha.",
        },
        "criteria": CRITERIA,
        "candidates": results,
        "ranking": [{"id": r["id"], "score": r["score"],
                     "net_return_pct": r["metrics"]["net_return_pct"]} for r in accepted],
        "winner": None if winner is None else {
            "id": winner["id"], "strategy": winner["strategy"],
            "decision": "PROMOTED_TO_RESEARCH_CANDIDATE",
            "note": "Research candidate only — NOT approved for trading.",
        },
        "rejected": [{"id": r["id"], "reason": r["rejection_reason"]} for r in rejected],
        "tournament_can_reject": bool(poor and not poor["accepted"]),
    }
    ev = os.path.join(ROOT, "reports", "evidence")
    os.makedirs(ev, exist_ok=True)
    with open(os.path.join(ev, "strategy_tournament.json"), "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=2, sort_keys=True)

    if args.json:
        print(json.dumps(out, indent=2))
    else:
        print("== STRATEGY TOURNAMENT ==")
        print(f"  dataset: SYNTHETIC {len(bars)} bars (seed 20261206)")
        for r in results:
            if r["status"] != "OK":
                print(f"  {r['id']:<18} ERROR {r['error']}")
                continue
            m = r["metrics"]
            tag = "ACCEPT" if r["accepted"] else "REJECT"
            print(f"  {r['id']:<18} {tag:<6} net {m['net_return_pct']:>8.2f}%  "
                  f"dd {m['max_drawdown_pct']:>5.1f}%  trades {m['n_trades']:>3}  "
                  f"score {r['score']}")
            if not r["accepted"]:
                print(f"    └ {r['rejection_reason']}")
        print(f"  winner: {out['winner']}")
        print(f"  can-reject proof (sma_noise_v0 rejected): {out['tournament_can_reject']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
