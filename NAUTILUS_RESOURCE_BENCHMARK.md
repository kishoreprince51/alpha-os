# NAUTILUS_RESOURCE_BENCHMARK.md

Date: 2026-12-20
Measured on actual machine: AMD Ryzen 5 3550H (8 logical CPUs), host 5.9 GB RAM; WSL2 Ubuntu 26.04, Python 3.14.4, nautilus-trader 2.0.0rc11.

## Installation
- Nautilus wheel: 80.3 MiB.
- Virtualenv total (nautilus + pandas + numpy + deps): 326 MB.
- Install time: ~42 s download/prepare.

## Startup and idle
- Import time: 0.29 s.
- RSS after import: 83.9 MB.
- WSL free RAM before run: ~2.3 GB (of 2.78 GiB).
- Engine startup (first run incl. warmup): 0.70 s.
- Steady-state 60-bar run: 0.062–0.089 s.

## Peak memory
- 60-bar PoC peak RSS: 165.9 MB.
- 10,000-bar run peak RSS: 198.7 MB.

## Throughput
- 10,000 TEST_ONLY daily bars, 400 orders: 0.66 s → ~15,150 bars/sec.

## Recovery
- PoC process killed with SIGKILL mid-run (return code -9). Next run completed normally (POC_OK).
- Simulation state is in-process; no partial writes to Alpha OS DB.

## Verdict on resources
Runs reliably within the development machine, but it needs a separate WSL/Python 3.14 runtime. Host RAM is tight (0.3 GB free at audit time); heavy parallel runs are not advisable. No invented numbers; values above come from `experiments/nautilus_poc/out/benchmark.json` and `throughput.json`.
