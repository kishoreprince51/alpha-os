# PHASE_2B_RESOURCE_REPORT.md

**Environment:** Windows 11 host (8 logical CPUs, ~6.1 GB RAM), WSL2 Ubuntu 26.04, Python 3.14.4 isolated venv. **SIMULATION — NOT LIVE TRADING.**

## 1. Runtime and memory (measured)

| Measurement | Value | Source |
|---|---|---|
| Nautilus import time | 0.29 s | Phase 2A benchmark (`out/benchmark.json`) |
| RSS after import | 83.9 MB | Phase 2A |
| Peak RSS, 60-bar run | 165.9 MB | Phase 2A |
| Peak RSS, 10,000-bar run | 198.7 MB | Phase 2A |
| Throughput, 10,000 bars | 0.66 s (~15,150 bars/s) | Phase 2A |
| First-run cold time vs steady | 0.70 s vs 0.062–0.089 s | Phase 2A |
| Phase 2B adapter end-to-end job duration (includes WSL spawn + Nautilus startup) | Average **12.95 s** across 3 persisted COMPLETED jobs; range 4.73 s – 28.29 s | `experiments/nautilus_poc/out/jobs/*.state.json` |
| WSL single service run (warm, direct) | ~1.5–2.5 s | service runs during development |

Durations varied with host memory pressure; the slowest jobs coincided with other applications and the dev server consuming RAM. The pure in-engine execution time for 300 bars remains sub-second (Phase 2A throughput scaled); most adapter latency is WSL startup/venv import.

## 2. Disk

| Item | Size | Notes |
|---|---|---|
| Nautilus phase 2A venv | 326 MB | `/home/maste/nautilus_poc/venv` (WSL ext4) |
| Alpha engine test venv | ~162 MB site-packages (plus venv scaffolding) | `experiments/alpha_engine_venv` (Windows); test-only, removable |
| `experiments/nautilus_poc/out/` at health check | 0.47 MB | job state/results/requests/comparison; grows with job count |
| Fixtures | < 50 KB | synthetic CSV files |

Disk footprint is acceptable for a local experiment; results are file-based and have no retention policy yet.

## 3. CPU

No dedicated CPU profiler run was made in Phase 2B. Phase 2A throughput (10,000 bars in 0.66 s single-threaded) and Phase 2B wall-clock duration (mostly WSL process start/import) indicate light CPU use per job with no long-running service process. The service is short-lived and releases resources after each job. **Gap:** per-job CPU time and live CPU% are not exposed by the health endpoint.

## 4. Host memory constraint and observed failure

- Host total RAM is ~6.1 GB. During development, free physical memory fell to ~14–40 MB while the Next.js dev server, WSL and other desktop applications ran concurrently.
- WSL then failed to start a new VM instance with `Wsl/Service/CreateInstance/CreateVm/HCS/0x800705aa` ("Insufficient system resources exist to complete the requested service"), causing the live API submit test to hang/time out. `wsl.exe --shutdown` was required to recover the WSL service.
- This is an **environment/host capacity limitation**, not a memory leak in the integration; Nautilus peak RSS stays under ~200 MB and is released when the process exits. Running the Next.js server and WSL simulations concurrently on a low-RAM host is not recommended.
- Recovery behaviour added: stale `RUNNING` jobs are marked `FAILED` with `STALE_RUNNING_JOB_RECOVERED` after 180 s; timeout (default 120 s) marks `FAILED` / `SIMULATION_TIMEOUT`.

## 5. Advice for the owner

- Keep simulations sequential (one at a time) on this machine.
- Run the dev server and simulation jobs not simultaneously when free RAM is below ~500 MB.
- The optional `experiments/alpha_engine_venv` can be deleted after validation; the Phase 2A WSL venv is required for the integration.
