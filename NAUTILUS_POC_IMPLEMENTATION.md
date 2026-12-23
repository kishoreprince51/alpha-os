# NAUTILUS_POC_IMPLEMENTATION.md

Date: 2026-12-20
Status: PoC executed in isolated WSL2 environment.

## Environment isolation
- Host Python 3.11 untouched.
- Dedicated WSL2 Ubuntu 26.04 environment.
- Python 3.14.4 (/usr/bin/python3) — supported by NautilusTrader 2.x.
- virtualenv: `~/nautilus_poc/venv` (outside host project, 326 MB).
- Package pin: `nautilus-trader==2.0.0rc11` (80.3 MiB wheel), `pandas==3.1.2`, `numpy==2.5.5`.
- `uv 0.14.0` installed in WSL home only (no global changes).

## Reproducibility commands (WSL Ubuntu)
```
sh /tmp/uv_install.sh                      # or install uv in ~/.local/bin
/home/maste/.local/bin/uv venv ~/nautilus_poc/venv --python /usr/bin/python3
/home/maste/.local/bin/uv pip install --python ~/nautilus_poc/venv/bin/python 'nautilus-trader==2.0.0rc11' pandas
cd '/mnt/d/.../experiments/nautilus_poc'
~/nautilus_poc/venv/bin/python poc.py
~/nautilus_poc/venv/bin/python test_poc.py
~/nautilus_poc/venv/bin/python benchmark.py
~/nautilus_poc/venv/bin/python throughput.py 10000
```

## PoC code
- `experiments/nautilus_poc/poc.py` — creates a TEST_ONLY fixture, runs BacktestEngine with XNSE venue, Equity RELIANCE, CASH account, ₹100,000 starting capital, INR, FixedFeeModel ₹20 per fill, 60 daily bars, buys 10 units on bar 2, sells on bar 31, exports JSON.
- `experiments/nautilus_poc/fixtures/test_only_RELIANCE_daily.csv` — header states TEST_ONLY SYNTHETIC FIXTURE — NOT MARKET DATA.
- `experiments/nautilus_poc/test_poc.py` — 6 unittest tests.
- `experiments/nautilus_poc/benchmark.py` and `throughput.py` — resource benchmarks.
- Results in `experiments/nautilus_poc/out/` (`poc_result_*.json`, `benchmark.json`, `throughput.json`).

## API notes learned (Nautilus 2.0.0rc11)
- BacktestEngine is under `nautilus_trader.backtest` (not `backtest.engine` as in 1.x).
- Strategy must `subscribe_bars(bar_type)` in `on_start`; otherwise `on_bar` is never called.
- `generate_account_report(venue=venue)` requires venue or account_id.
- pandas is required for report generation (optional dependency, not installed by default).

## Result
- 2 orders, 2 fills, 1 position, final balance ₹100,027.80 from ₹100,000.
- All 6 PoC tests PASS.
- Deterministic repeat runs gave identical fills and balances.
