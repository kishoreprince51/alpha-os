"""Resource benchmark for isolated NautilusTrader PoC (TEST_ONLY)."""
import json, os, resource, sys, time, subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))


def peak_rss_mb():
    return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0, 1)


def main():
    t_import = time.time()
    import nautilus_trader
    from nautilus_trader.backtest import BacktestEngine, BacktestEngineConfig
    import_time = round(time.time() - t_import, 3)
    rss_after_import = peak_rss_mb()

    import poc
    runs = []
    for i in range(5):
        t0 = time.time()
        f, p = poc.run_simulation()
        dt = time.time() - t0
        bal = str(p["summary"]["account.XNSE.balance.INR.total"])
        runs.append({"run": i + 1, "elapsed_s": round(dt, 4), "bars": p["dataset"]["rows"],
                     "orders": len(p["orders"]), "fills": len(p["fills"]),
                     "positions": len(p["positions"]), "final_balance": bal})
    peak = peak_rss_mb()
    out = {
        "environment": "WSL2 Ubuntu 26.04 / Python 3.14.4 / nautilus-trader 2.0.0rc11 (isolated venv in ~/nautilus_poc/venv)",
        "import_time_s": import_time,
        "rss_after_import_mb": rss_after_import,
        "peak_rss_mb": peak,
        "runs": runs,
        "avg_elapsed_s": round(sum(r["elapsed_s"] for r in runs) / len(runs), 4),
        "bars_per_sec": round(runs[0]["bars"] / max(runs[0]["elapsed_s"], 1e-6), 1),
    }
    (HERE / "out" / "benchmark.json").write_text(json.dumps(out, indent=2), encoding="utf-8")
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
