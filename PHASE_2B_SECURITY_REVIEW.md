# PHASE_2B_SECURITY_REVIEW.md

**Scope:** simulation-only integration boundary (owner-only API, local WSL process, file exchange, validation, pipeline evidence). **SIMULATION — NOT LIVE TRADING.**

## 1. Reviewed trust boundaries

| Boundary | Control | Evidence |
|---|---|---|
| Browser → API | `ownerGuard()` on GET and POST; unauthenticated request returned 401 in live check | route source; API E2E |
| API → service | Job fully validated before spawn; path containment; fixture SHA-256; canonical `config_hash`; budget ceiling | `job-validator.ts`; 13 job tests; `service.py` re-validation |
| Service → Alpha OS | Result JSON re-validated; unexpected fields rejected; no DB/ledger/OMS/risk imports in simulation modules | `result-validator.ts`; 22 result/financial tests; static import tests |
| Service filesystem | Reads only `fixtures/*.csv` (resolved inside fixtures dir); writes only `out/` | service and adapter source; path traversal test |
| Service environment | No broker credentials, no network calls, no order-placement API, no Alpha OS engine import | static tests on `service.py`; no env secrets referenced |
| Pipeline persistence | Writes only `EvidenceRecord`, `PipelineStage`, `AuditLog`; never `StrategyRegistry`, `BacktestRun`, capital/paper/OMS tables | static test on `pipeline.ts`; `autoPromote: false` tested |
| Audit | Submit, reject, status, cancel, health, evidence attach/failure, API errors all audited; `redact` used | route source |

## 2. Key controls verified by tests

- No broker credentials in simulation code or service (`BROKER_API`, `API_SECRET`, `ACCESS_TOKEN`, broker names, `.place_order`).
- No live-order endpoint under `src/app/api/simulation` (only `nautilus/route.ts`).
- POST actions limited to `submit`, `status`, `cancel`, `health`; unknown actions return 400.
- Simulation modules do not import `@/lib/db`, `paper`, `paper-orders`, `risklib`, `capital`, `backtest`, or Prisma.
- Service enforces `ALLOWED_INSTRUMENT_TYPES = ("EQUITY",)` and rejects options/futures identifiers; rejects non-`SIMULATION_ONLY` environment; rejects capital above the owner-approved budget; rejects dataset path escape.
- Adapter contains no `fetch`/`axios`/http/net calls and writes only under `experiments/nautilus_poc/out`.
- Result with injected field (`new_capital_limit`) is rejected; nothing from a result can modify limits.
- Result tampering (P&L, fees, capital, drawdown, duplicate fills/orders, bad label/env, wrong provenance, bad statuses) is rejected as `INVALID_RESULT`.
- `evaluateSimulationStage` always returns `autoPromote: false`.

## 3. Findings

| # | Severity | Finding | Status |
|---|---|---|---|
| S-1 | Medium | No independent human/agent review was possible in this session (only `researcher-web` sub-agent is available in the environment; no separate review agent could be spawned). This document is a self-review by the implementer. | Open — requires independent owner/security review before any expansion |
| S-2 | Medium | Result validation cannot detect a fully self-consistent fabricated payload from a compromised engine that knows the job and fixture (no engine attestation / no independent trade replay). | Accepted residual risk for isolated closed loop; mitigation: local process, no network, owner-only invocation |
| S-3 | Medium | Python environment is 3.14.4 (not the 3.13 named in the brief); NautilusTrader is a release candidate (2.0.0rc11) and LGPL-3.0. | Accepted as condition; revalidate on stable release before wider use |
| S-4 | Low | Simulated XNSE venue/instrument uses hard-coded symbol parameters in the service; not generalised instrument master. | Accepted for Phase 2B (EQUITY fixture only) |
| S-5 | Low | Health endpoint performs a WSL probe on every call; under host memory exhaustion this can be slow and contributed to timeout conditions. | Accepted; add caching/backoff in future |
| S-6 | Low | API job state is file-based under `out/jobs`; no DB-backed job queue or retention policy. Stale-state recovery added (>180 s → FAILED). Concurrent submissions with the same job id rely on state-file checks rather than a lock. | Accepted; documented gap |
| S-7 | Low | `Cancel` uses `pkill -f` matching the request path inside WSL; scoped to that job's unique file path. | Acceptable; could use process PID tracking later |
| S-8 | Info | Existing pipeline routes (`/api/pipeline/runs`) do not call `ownerGuard` (pre-existing, outside Phase 2B scope; not modified). | Unchanged; noted for owner |

## 4. Licence and dependency check

- NautilusTrader 2.0.0rc11: LGPL-3.0, used as an isolated external library; no modifications; notice requirements continue to apply (as recorded in Phase 2A licence review). No Nautilus source was copied into Alpha OS.
- New test-only venv `experiments/alpha_engine_venv` contains numpy, pandas, pytest (BSD/MIT-style licences); used only for regression/comparison.
- No AGPL/GPL code vendored. Alpha OS project code remains the only code added to `src/` and `experiments/nautilus_poc/`.

## 5. Prohibitions confirmed

- No live trading, broker connectivity, live strategy activation, autonomous promotion, capital-limit change, production risk change, replacement of the existing engine, second portfolio/OMS, transfer of simulation fills to paper positions, or removal of approvals.
- No Prisma model or migration changes.

## 6. Security verdict

No critical or high-severity defect was found in the implemented boundary by self-review and 55 automated checks. Independent review (S-1) remains outstanding, so this phase is recommended as **ACCEPT WITH CONDITIONS**, not unconditional acceptance.
