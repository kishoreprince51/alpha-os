# PHASE_2B_ARCHITECTURE_IMPLEMENTATION.md

**Status:** Implemented and tested within the simulation-only boundary. Live trading, broker connectivity and production strategy activation are NOT authorised.
**Label used everywhere:** `SIMULATION — NOT LIVE TRADING`

## 1. Mandatory pre-execution check (Phase 2A inspection)

| Condition | Evidence inspected | Result |
|---|---|---|
| NautilusTrader PoC successfully tested | `PHASE_2A_TEST_REPORT.md`: PoC 6/6 pass, 2 orders, 2 fills, 1 position, deterministic ₹100,027.80 from ₹100,000 | PASS |
| Isolated Python environment | `PHASE_2A_TEST_REPORT.md`, `OPEN_SOURCE_FRAMEWORK_ASSESSMENT.md`: WSL2 Ubuntu 26.04, Python **3.14.4** venv `/home/maste/nautilus_poc/venv` (not 3.13 — see deviation note) | PASS (with deviation) |
| Resource consumption acceptable | `NAUTILUS_RESOURCE_BENCHMARK.md`: import 0.29 s, RSS after import 83.9 MB, peak 165.9 MB @60 bars / 198.7 MB @10k bars, 10k bars in 0.66 s | PASS |
| Adapter contract reviewed | `NAUTILUS_ADAPTER_CONTRACT.md` (Phase 2A) | PASS |
| Results exportable and validatable | PoC JSON export in `experiments/nautilus_poc/out/`; Phase 2B adds independent validator | PASS |
| Original Python 3.11 intact | System `python --version` → 3.11.9; `import pandas` still fails as in Phase 2A (pre-existing, untouched) | PASS |
| No ledger/OMS/Risk Manager/authority compromised | No edits to `prisma/schema.prisma`, `engine/alpha/*`, `src/lib/paper*.ts`, `src/lib/risklib.ts`, `src/lib/capital/*`, `src/lib/backtest/*`, `src/lib/engine.ts` | PASS |
| Phase 2A recommendation | `OPEN_SOURCE_FRAMEWORK_ASSESSMENT.md`: `PROCEED TO PHASE 2B` limited to isolated simulation boundary | PASS |

**Deviation note:** the brief refers to a Python 3.13 environment. Phase 2A actually built and validated the isolated environment on **Python 3.14.4** (NautilusTrader 2.0.0rc11 supports Python 3.13–3.15). Phase 2B reused the validated Phase 2A environment rather than introducing an unvalidated interpreter. This is recorded as a condition for acceptance.

## 2. Architecture implemented

```
Alpha OS Next.js/TypeScript (unchanged production kernel, Python 3.11 engine untouched)
  │
  ├─ Strategy Validation Pipeline UI  (src/components/pipeline/pipeline-center.tsx
  │                                    + nautilus-simulation-panel.tsx)
  │      "SIMULATION — NOT LIVE TRADING", no live controls
  │
  └─ Owner-only API  POST/GET /api/simulation/nautilus   (ownerGuard + audit)
         │
         ├─ Job validator        src/lib/simulation/job-validator.ts
         ├─ Pipeline attachment  src/lib/simulation/pipeline.ts
         └─ Local-process adapter src/lib/simulation/nautilus-adapter.ts
                │  writes job JSON to out/, reads result JSON
                ▼
        wsl.exe -d Ubuntu → isolated venv python service.py <job.json>
                │
                ├─ NautilusTrader BacktestEngine (simulated XNSE venue, Equity, CASH, INR)
                └─ Result JSON + equity curve + orders/fills/positions (out/)
                │
                ▼
        Alpha OS result validator  src/lib/simulation/result-validator.ts
                │  COMPLETED / INVALID_RESULT / FAILED / REJECTED / CANCELLED
                ▼
        EvidenceRecord + PipelineStage (existing Prisma models) + AuditLog
```

**Communication choice:** local process execution with structured JSON job/result files. No Redis, Kafka, extra ports, containers or network services were added. This is the simplest reliable boundary and keeps the engine reachable only through the validated adapter.

## 3. Components and files

| File | Role | State |
|---|---|---|
| `src/lib/simulation/types.ts` | Shared job/result/state types, `SIMULATION_ONLY`, budget ceiling 100,000 INR | Implemented & tested |
| `src/lib/simulation/job-validator.ts` | Job schema validation, canonical `config_hash`, fixture SHA-256 check, path containment, derivative rejection | Implemented & tested |
| `src/lib/simulation/result-validator.ts` | Independent result verification (identity, provenance, records, arithmetic, drawdown, tamper detection) | Implemented & tested |
| `src/lib/simulation/nautilus-adapter.ts` | WSL local-process adapter, state files, idempotency, timeout, cancellation, stale-job recovery, health/observability | Implemented & tested |
| `src/lib/simulation/compare.ts` | Alpha engine vs Nautilus row-by-row comparison with explanations | Implemented & tested |
| `src/lib/simulation/pipeline.ts` | Maps simulation outcome to existing `VALIDATE` stage; writes only `EvidenceRecord`, `PipelineStage`, audit; `autoPromote: false` | Implemented; pure decision tested; DB write path not exercised through HTTP in this run |
| `src/app/api/simulation/nautilus/route.ts` | Owner-guarded API actions: `submit`, `status`, `cancel`, `health`; preset builder for TEST_ONLY fixture; audit on every action | Implemented & typechecked before final UI edits; GET health + auth verified live |
| `src/components/pipeline/nautilus-simulation-panel.tsx` | UI section in Pipeline Center showing health, run form, result, validation status, warnings, comparison table | Implemented; **not visually verified** |
| `experiments/nautilus_poc/service.py` | Isolated Nautilus job runner; writes structured result with detailed records and mark-to-market equity curve | Implemented and exercised end-to-end |
| `experiments/nautilus_poc/compare_alpha.py` | Runs the existing Alpha kernel (`alpha.backtest._simulate`) on the same fixture | Implemented & tested |
| `experiments/nautilus_poc/fixtures/test_only_RELIANCE_daily_240.csv` | 300-row deterministic synthetic TEST_ONLY fixture (name kept for continuity; not market data) | Test artifact |
| `scripts/test_simulation_nautilus.mjs` | 55 integration/financial/security/reliability tests | 55/55 PASS |
| `scripts/run_simulation_comparison.mjs` | End-to-end comparison runner; writes `out/phase2b_comparison.json` | PASS |
| `experiments/alpha_engine_venv/` | Separate Python 3.11 venv with pandas/numpy/pytest solely for engine regression & comparison (system Python untouched) | Test artifact |

## 4. Authoritative boundaries preserved

- Capital ledger, position ledger, OMS, Risk Manager, broker execution, paper trading, strategy approval, audit trail and owner capital limits were **not modified**.
- No second portfolio manager, order manager, capital ledger or risk system exists in the simulation modules. Static security tests assert the simulation modules do not import `db`, `paper`, `paper-orders`, `risklib`, `capital`, `backtest` or Prisma.
- The simulation engine has no broker credentials, no order-placement API, no network calls and writes only under `experiments/nautilus_poc/out/`.
- Simulation results cannot change capital, positions, strategy status or approval. `evaluateSimulationStage()` always returns `autoPromote: false` and `progression: "AWAITING_EXISTING_PIPELINE_REVIEW"`.
- Existing Alpha engine remains available untouched (`engine/alpha/*`).

## 5. Pipeline integration and persistence

Existing model inspected: `PipelineRun` → `PipelineStage` (DISCOVER, EVIDENCE, RESEARCH, VALIDATE, REGISTER), `EvidenceRecord`, `BacktestRun`.

Implemented mapping (no duplicate pipeline):
- A simulation outcome is attached as an `EvidenceRecord` (`sourceType: "SIMULATION"`, `state: VERIFIED` only when independent validation passes, otherwise `REJECTED`) with the mapped stage decision.
- When the caller supplies an existing `runId`, a `PipelineStage` named `VALIDATE_SIMULATION` is appended to that existing `PipelineRun`, with `detailJson.mapped_stage = "VALIDATE"`. It does not alter existing stage rows, strategy registry statuses or `BacktestRun`.
- Every submission, retrieval, cancellation, health read, rejection and API error is written to `AuditLog` with no secrets.

**Documented gap:** there is no dedicated simulation-run table or Prisma migration in Phase 2B. Simulation state/result files live under `experiments/nautilus_poc/out/jobs/`; database linkage is evidence + stage + audit only. The DB evidence/audit write path is implemented but was **not verified end-to-end through HTTP** in this run (see test report: the live API submit test could not complete because WSL could not start under host memory exhaustion). A dedicated migration would require separate approval.

## 6. Error states

States used: `QUEUED`, `RUNNING`, `COMPLETED`, `FAILED`, `REJECTED`, `CANCELLED`, `INVALID_RESULT`.
- A pre-execution schema failure is `REJECTED` and never spawns the service.
- Timeout (`SIMULATION_TIMEOUT`), engine crash and missing output are `FAILED`.
- An HTTP/engine "success" whose payload fails any independent check is `INVALID_RESULT`, not success.
- A stale `RUNNING` state older than 180 s is converted to `FAILED` with `STALE_RUNNING_JOB_RECOVERED` on resubmission.

## 7. What is NOT implemented (future work / not authorised)

- Live trading, broker connectivity, live strategy activation, automatic strategy promotion.
- Options/F&O, intraday frequencies, multi-instrument portfolios, slippage models other than `NONE`, partial-fill/liquidity simulation.
- Real market data for Nautilus runs (only TEST_ONLY synthetic fixture activated).
- UI E2E visual verification and Playwright screenshots.
- Live CPU/RAM metrics inside the health endpoint (health exposes Python/Nautilus versions, job counters, average duration and disk usage; RAM/CPU figures come from Phase 2A benchmarks).
