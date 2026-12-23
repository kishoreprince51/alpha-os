# NAUTILUS_INTEGRATION_SERVICE.md

**SIMULATION — NOT LIVE TRADING.** This document describes the implemented service boundary between Alpha OS (Next.js/TypeScript) and the isolated NautilusTrader runner.

## 1. Boundary and transport

- **Transport chosen:** local process execution (`wsl.exe -d Ubuntu -- bash -lc ...`) with structured JSON file exchange.
- **Request:** job JSON written by Alpha OS to `experiments/nautilus_poc/job_<job_id>.request.json`.
- **Invocation:** isolated interpreter runs `experiments/nautilus_poc/service.py <job.json>`, prints `RESULT_PATH=...` and `STATUS=...`, exits 0 (COMPLETED), 2 (REJECTED), 3 (FAILED), 64/65 (usage/read error).
- **Response:** service writes `experiments/nautilus_poc/out/job_<job_id>_result.json`. Alpha OS reads that file, runs the independent result validator, persists a copy in `out/jobs/<job_id>.result.json` and state in `out/jobs/<job_id>.state.json`.
- **Why not HTTP/queue:** Phase 2A proved a short-lived isolated process is sufficient and repeatable. No Redis/Kafka/extra listening port was added.

No broker credentials, no network access, and no writes outside `experiments/nautilus_poc/out/` exist in the service or adapter.

## 2. Environment

| Item | Value |
|---|---|
| Isolation | WSL2 Ubuntu 26.04 |
| Python | 3.14.4 (validated Phase 2A environment; brief said 3.13 — see architecture doc deviation note) |
| Interpreter | `/home/maste/nautilus_poc/venv/bin/python` (override: `NAUTILUS_PYTHON`) |
| NautilusTrader | 2.0.0rc11 (pinned; mismatch fails validation) |
| WSL distro | `Ubuntu` (override: `NAUTILUS_WSL_DISTRO`) |
| Default timeout | `NAUTILUS_TIMEOUT_MS` or 120,000 ms |
| Host kernel | Windows Python 3.11.9 untouched; `engine/` not modified |

## 3. Alpha OS API: `/api/simulation/nautilus`

Owner authentication required (`ownerGuard`) for GET and POST. Unauthenticated requests receive HTTP 401. There is **no live-order endpoint** and no control that changes production capital or broker permissions.

| Action | Request body | Result |
|---|---|---|
| `GET` | — | `{ health, comparison, label }`; health probes interpreter/Nautilus; comparison is the static `out/phase2b_comparison.json` artifact if present |
| `POST submit` | `{ action:"submit", job }` or `{ action:"submit", preset:"TEST_ONLY_SMA_CROSS", jobId, initialCapital }` | 200 when `COMPLETED` and validated; 422 for `REJECTED`/`FAILED`/`INVALID_RESULT`; 202 for non-terminal state |
| `POST status` | `{ action:"status", jobId, job? }` | state file + saved result; re-validates when `job` is supplied |
| `POST cancel` | `{ action:"cancel", jobId }` | kills matching WSL process if active, sets `CANCELLED`; terminal jobs are not cancelled (409 for unknown) |
| `POST health` | `{ action:"health" }` | health snapshot (also audited) |

Every action writes an `AuditLog` entry: `SIMULATION_JOB_SUBMITTED`, `SIMULATION_JOB_REJECTED`, `SIMULATION_STATUS_RETRIEVED`, `SIMULATION_CANCELLED`, `SIMULATION_HEALTH_READ`, `SIMULATION_EVIDENCE_ATTACHED`, `SIMULATION_EVIDENCE_FAILED`, `SIMULATION_API_ERROR`.

**Preset restriction:** the UI preset only builds a job for `fixtures/test_only_RELIANCE_daily_240.csv` (TEST_ONLY synthetic, EQUITY, SMA_CROSS 20/50, 1D, flat ₹20/fill, slippage NONE). Capital is clamped server-side to ≤ 100,000 INR. Arbitrary jobs can only be submitted by the authenticated owner and must pass the full validator.

## 4. Isolation and failure handling

| Failure | Behaviour | Status |
|---|---|---|
| Invalid job / missing field / over-budget / derivative instrument | Rejected before spawn; no state file | `REJECTED` |
| Service unavailable / WSL cannot start | Missing result file + non-zero exit → failure state, no records changed | `FAILED` |
| Persisted result after `spawn` error | Old result file is not trusted because job id/config hash must match and the validator re-checks every field; an explicit `SERVICE_RESULT_MISSING` path marks FAILED when no result exists | Implemented |
| Timeout | Child killed, `pkill` of matching service process; state `FAILED`, `SIMULATION_TIMEOUT` | `FAILED` (tested) |
| Engine crash | `service.py` catches, writes `FAILED` payload, exits 3; adapter marks `FAILED` | `FAILED` (tested with bad strategy params) |
| Corrupted JSON output | `CORRUPTED_OUTPUT` → `FAILED` | Implemented (unit path not induced end-to-end) |
| Duplicate job id, same config | Returns cached persisted result; no rerun (`idempotentReplay: true`) | Tested |
| Duplicate job id, different config | `DUPLICATE_JOB_CONFLICT` | `REJECTED` (tested) |
| Stale `RUNNING` (>180 s, e.g. service restart) | Converted to `FAILED` with `STALE_RUNNING_JOB_RECOVERED`; caller must use new job id | Implemented — found during live API E2E when host RAM starvation stalled WSL |
| Cancel while running | Process killed; late results ignored; state stays `CANCELLED` | Tested |
| Storage failure on result copy | Failure is swallowed for the copy, state still records validation; audit logs error. Report persistence failure is not hidden as success | Implemented; not fault-injected |
| Unexpected extra result fields | Rejected by validator | `INVALID_RESULT` (tested) |

A failure never modifies authoritative Alpha OS records (the simulation code has no access to those tables).

## 5. Observability (`GET /api/simulation/nautilus` / health)

Returned fields: `service`, `environment` (`SIMULATION_ONLY`), `python_version`, `nautilus_version`, `engine_available`, `active_job_count`, `completed_job_count`, `failed_job_count`, `invalid_result_count`, `rejected_job_count`, `cancelled_job_count`, `avg_duration_ms`, `disk_usage_mb`, `checked_at`.

- Job counters and average duration are derived from `out/jobs/*.state.json`.
- Disk usage is the size of `experiments/nautilus_poc/out`.
- No secrets or broker data are logged; `audit(redact(...))` is used for health logging.
- **Gap:** live CPU and per-process peak RAM are not returned by the endpoint. RAM/CPU profile comes from Phase 2A benchmarks.

## 6. State machine

`QUEUED → RUNNING → COMPLETED | FAILED | INVALID_RESULT | CANCELLED`; pre-validation failures are `REJECTED`. Only `COMPLETED` results that pass every independent check produce `VERIFIED` evidence. `evaluateSimulationStage` always returns `autoPromote: false` and `progression: "AWAITING_EXISTING_PIPELINE_REVIEW"`.

## 7. How to run

```bash
# Automated tests (55 tests; requires WSL memory available)
bun run scripts/test_simulation_nautilus.mjs

# Comparison (runs Nautilus via the real adapter, then compares with pre-run Alpha result)
experiments/alpha_engine_venv/Scripts/python.exe experiments/nautilus_poc/compare_alpha.py
bun run scripts/run_simulation_comparison.mjs

# Engine regression (isolated 3.11 venv; system Python 3.11 untouched)
experiments/alpha_engine_venv/Scripts/python.exe -m pytest engine/tests/test_backtest.py engine/tests/test_backtest_execution.py engine/tests/test_cost_golden.py engine/tests/test_paper.py engine/tests/test_risk.py engine/tests/test_risk_hardening.py engine/tests/test_orders.py engine/tests/test_portfolio_accounting.py -q
```

## 8. Not implemented

- Broker execution, order placement, live data subscriptions, live risk checks.
- Options/F&O, intraday, portfolios, slippage/partial-fill models.
- Queue/microservice operation, secret/token auth between processes (local OS/WSL boundary only).
