"""Run Alpha OS's existing simulation kernel on the same TEST_ONLY dataset
used for the NautilusTrader comparison. SIMULATION_ONLY — read-only on Alpha code.

Uses the public backtest module's own _simulate() single pass over the fixture
(the same kernel run() uses) with SMA_CROSS(20,50), capital 100000, 0.3% risk
sizing, 6 bps spread and DELIVERY charges. Writes out/alpha_engine_result.json.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(ROOT / "engine"))

from alpha import backtest as bt  # noqa: E402

FIXTURE = HERE / "fixtures" / "test_only_RELIANCE_daily_240.csv"


def main() -> int:
    bars = []
    for line in FIXTURE.read_text(encoding="utf-8").splitlines():
        if line.startswith("#") or line.startswith("ts,") or not line.strip():
            continue
        ts, o, h, l, c, v = line.strip().split(",")
        bars.append({"ts": ts, "o": float(o), "h": float(h), "l": float(l), "c": float(c), "v": float(v)})
    params = dict(bt.STRATEGIES["SMA_CROSS"])
    params["strategy"] = "SMA_CROSS"
    params["fast"] = 20
    params["slow"] = 50
    cfg = {
        "capital": 100000.0,
        "risk_pct_per_trade": 0.3,
        "spread_bps": 6.0,
        "product": "DELIVERY",
        "max_deploy_pct": 90.0,
        "seed": 7,
        "evaluation_mode": "CONTINUOUS",
    }
    r = bt._simulate(bars, "SMA_CROSS", params, cfg, 0, len(bars), 100000.0)
    out = {
        "environment": "SIMULATION_ONLY",
        "engine": {"name": "alpha_os_existing", "version": "engine-1.0.0"},
        "dataset": {
            "path": "fixtures/test_only_RELIANCE_daily_240.csv",
            "instrument": "RELIANCE",
            "instrument_type": "EQUITY",
            "exchange": "NSE (simulated daily OHLC)",
            "frequency": "1D",
            "rows": len(bars),
            "start": bars[0]["ts"],
            "end": bars[-1]["ts"],
            "classification": "TEST_ONLY",
        },
        "config": {
            "strategy": "SMA_CROSS", "fast": 20, "slow": 50,
            "initial_capital": 100000.0,
            "risk_pct_per_trade": 0.3,
            "spread_bps": 6.0,
            "product": "DELIVERY",
            "execution": "signal on close → filled NEXT_OPEN; statutory Indian charges + spread slippage; end-of-period liquidation; stop/target intrabar",
        },
        "metrics": {
            "initial_capital": 100000.0,
            "final_equity": r["final_equity"],
            "net_pnl": round(r["final_equity"] - 100000.0, 2),
            "gross_pnl": round(r["final_equity"] - 100000.0 + r["charges_total"] + r["slippage_total"], 2),
            "total_fees": r["charges_total"],
            "slippage_cost": r["slippage_total"],
            "max_drawdown_pct": r["max_drawdown_pct"],
            "win_rate": round(r["win_rate_pct"] / 100.0, 4),
            "profit_factor": r["profit_factor"],
            "trade_count": r["n_trades"],
            "entries_rejected": r["entries_rejected"],
        },
        "trades": r["trades"][:50],
        "n_trades_total": r["n_trades"],
        "raw": {k: v for k, v in r.items() if k not in ("trades", "equity_curve")},
    }
    out_file = HERE / "out" / "alpha_engine_result.json"
    out_file.write_text(json.dumps(out, indent=2, default=str), encoding="utf-8")
    print("ALPHA_RESULT", out_file)
    print("METRICS", json.dumps(out["metrics"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
