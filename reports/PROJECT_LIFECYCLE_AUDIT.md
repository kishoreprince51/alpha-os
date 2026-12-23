# Project Lifecycle Audit — Alpha OS

**Date:** 2026-12-23
**Mode:** READ-ONLY AUDIT. No source, config, DB or broker setting was changed.
**Auditor:** Independent lifecycle review (architecture, DevOps, QA, security, SRE, quant).

## 0. Evidence basis

Commands run this session (read-only):

| Check | Command | Result |
|---|---|---|
| TypeScript | `node node_modules/typescript/bin/tsc --noEmit` | exit 0 |
| Dependency audit (JS) | `bun audit` | 5 vulns (3 high, 2 moderate), all transitive |
| Lint | `eslint .` | 61 problems (56 errors, 5 warnings) |
| Engine test inventory | `grep -rc "def test_" engine/tests/*.py` | 536 test functions in 29 files |
| Live-trading flags | `grep` `.env` | `LIVE_TRADING_ENABLED=false`, `ENABLE_LIVE_ORDER_EXECUTION=false` |
| Engine mode | `.env` | `ENGINE_MODE=cli` |
| Lockfile | `ls bun.lock` | present, 211,986 bytes |
| Health probes | `curl :3000`, `:3100` | both `000` (no server running) |
| OmniQuant files | `ls` | `src/lib/omniquant-research.ts`, `src/app/api/omniquant/research/route.ts` present |

Prior session evidence used (not re-run here): production build success (`/tmp/build_omniquant.log`), engine suite pass counts, DB migration idempotency, auth flow 401/200 (see `reports/` history).

## 1. Stage-by-stage findings

### Stage 1 — Requirements and planning — PASS WITH LIMITATIONS
- Objectives and scope are documented: `README.md`, `FEATURES.md`, `COMPLIANCE_CHECKLIST.md`, `MASTER_REQUIREMENTS_TRACEABILITY_MATRIX.md`.
- Non-functional targets (risk defaults, security) are explicit in `README.md §6` and `prisma/schema.prisma` (`RiskConfig`).
- Limitation: several features are labelled "scaffold" (backtesting lab, strategy tournament, full MTF). Requirements traceability exists but mixes implemented and planned items; readers must check `FEATURES.md` for status.

### Stage 2 — Architecture and design — PASS
- Clear topology: Next.js 16 API routes + TypeScript orchestration → Prisma/SQLite single writer → Python engine via JSON-over-stdio CLI (`src/lib/engine.ts`, `ARCHITECTURE.md`).
- Engine transports are closed: `ENGINE_MODES = ["cli","http"]`; unknown values throw `ENGINE_MODE_UNSUPPORTED` (`src/lib/engine.ts`).
- Risk core is deterministic Python (`engine/alpha/risk.py`), independent of LLM.
- Durable workflow model exists (`Workflow`, `WorkflowStep`, `DeadLetter` in schema) with leases and idempotency keys.
- Decision records exist (`PHASE_2A_ARCHITECTURE_DECISION_RECORD.md`, `ARCHITECTURE_MIGRATION_PLAN.md`).
- Limitation: single-instance rate limiter is in-memory in `src/proxy.ts` (documented accepted risk).

### Stage 3 — Development — PASS WITH LIMITATIONS
- TypeScript strict, `tsc --noEmit` passes.
- 1,606 `any`/`@ts-ignore`/TODO-family matches across `src` (count includes legitimate `any` in route handlers). Lint: 56 errors mainly `react-hooks` style, build unaffected.
- Modular layout: `src/lib/*` by domain; `engine/alpha/*` by quant function.
- No hidden proxy/fallback: `resolvePython()` has explicit candidates; `resolveEngineMode()` fails closed.

### Stage 4 — Integration — PASS WITH LIMITATIONS
- Auth is real and enforced at the edge (`src/proxy.ts`) with DB re-check (`ownerGuard` via `src/lib/auth-core.ts`).
- Engine ↔ app integration verified in prior runs (paper order lifecycle FILLED / RISK_BLOCKED).
- Market data providers: honest labels (`MOCK`/`YAHOO`/`UNOFFICIAL`/`LIVE`) in schema and `DataProviderStatus`; currently DEGRADED because external free providers are unreachable (external cause).
- LLM/Telegram integrations: NOT_CONFIGURED without keys (optional, by design).
- OmniQuant: integrated as a separate research module; see `OMNIQUANT_INTEGRATION_AUDIT.md`. Key limitation: it computes **synthetic (Math.random) indicators** in demo mode (16 call sites) and is therefore non-reproducible as a research signal.

### Stage 5 — Build and release — PASS
- Lockfile committed (`bun.lock`), Dockerfile uses `bun install --frozen-lockfile`.
- Production build pipeline: `next build && copy-standalone-assets`; prior run compiled successfully.
- Startup runs guarded migration (`scripts/db_migrate.ts`) then production server; no `--accept-data-loss`.
- Limitation: build statically traces `db/` because of `fs.existsSync` in `src/lib/validation/runner.ts` (Turbopack warning in build log); workaround is to stop the dev server before building (EBUSY).

### Stage 6 — Testing and QA — PASS WITH LIMITATIONS
- 536 Python test functions across 29 files (indicators, risk, paper charges, backtest, leakage, portfolio accounting, strategy validation).
- 17 `scripts/test_*.mjs` integration harnesses (auth, market-data, office v4, paper ledger, skills).
- Gaps: `scripts/api_test.mjs` is stale (expects removed open-access auth model) — no longer a valid gate.
- Gaps: no browser E2E (Playwright not installed; lockfile change needs approval).
- Gaps: no performance/load benchmark in this session; no restart-recovery test of in-flight orders this session.

### Stage 7 — Deployment — PASS WITH LIMITATIONS
- Multi-stage Dockerfile, non-root user, healthcheck against `/api/health`, secrets via env only, `AUTH_SESSION_SECRET` required in production.
- Compose binds app to `127.0.0.1` with Caddy intended in front (`Caddyfile`).
- Limitation: TLS termination and backup scheduling are operator responsibilities (documented in `reports/DEPLOYMENT_GUIDE.md`), not automated here.

### Stage 8 — Runtime and operations — NOT TESTED (this session)
- No server was running at audit time (`curl :3000` and `:3100` returned `000`).
- Prior session evidence: health endpoint reported 7/12 operational (database, prisma, auth, fts, knowledge, scheduler, engine UP; marketData DEGRADED; llm/ceo/telegram NOT_CONFIGURED).
- I did not restart the server during this audit. Runtime state must be re-confirmed by the operator.

### Stage 9 — Production readiness — PASS WITH LIMITATIONS (paper only)
- Security: fail-closed auth (`503 AUTH_NOT_CONFIGURED` if secret weak in production), CSRF same-origin check, per-class rate limits, scrypt password hashing.
- Financial safety: risk engine independent, kill switch, live trading disabled in code and env.
- Open: 5 transitive JS vulns, 9 Python build-tool vulns (prior audit), shared rate limiter, no Playwright E2E.

### Stage 10 — Maintenance — PASS WITH LIMITATIONS
- Migration strategy: additive, backup-first, non-destructive (`scripts/db_migrate.ts`); fresh DB 368 statements, rerun 12, integrity ok (prior evidence).
- Vulnerabilities tracked in `reports/DEPENDENCY_VULNERABILITY_REGISTER.md`.
- Technical debt: 56 lint errors, stale `api_test.mjs`, build tracing of `db/`.

### Stage 11 — Retirement and recovery — NOT ASSESSED
- Backup of DB exists as file copies; no automated export/retention job found.
- Broker disconnect/credential revocation is trivial because live brokers are disabled by default; no live credentials are stored.
- No formal decommissioning runbook found. Restoration tested only via migration idempotency, not a full restore drill.

## 2. Trading-specific lifecycle checks

| Area | State | Evidence |
|---|---|---|
| Real vs synthetic data | Honest labelling; no silent fallback | `PriceBar.source`, `DataProviderStatus.mode`; `engine/alpha/paper.py` labels SIMULATED |
| Quant engine correctness | Strong unit coverage | 536 tests incl. `test_quant_leakage.py`, `test_cost_golden.py`, `test_backtest_execution.py` |
| Risk management | Independent, fail-closed | `engine/alpha/risk.py`, `src/lib/governance/authorization-gateway.ts` |
| Broker/execution | Paper only; live disabled | `.env` flags; Dockerfile env |
| AI/agents | Deterministic fallback exists; timeouts/budget | `src/lib/llm.ts`, `src/lib/budget.ts`, `src/lib/orchestrator.ts` |
| OmniQuant research | Integrated but synthetic in demo | `src/lib/omniquant-research.ts` (16 `Math.random`) |

## 3. Critical blockers (must fix before production claim)
1. **OmniQuant demo output is synthetic and non-deterministic.** Research scores cannot be reproduced or trusted until they use the real Alpha OS indicator engine and seeded inputs. (HIGH)
2. **`api_test.mjs` stale** — the documented API gate does not test the secured build. (MEDIUM-HIGH)
3. **No browser E2E** — dashboard rendering unverified in an automated way. (MEDIUM)
4. **Runtime not re-verified this session** — must be confirmed by operator. (MEDIUM, process)

## 4. Honest verdict

**PRODUCTION READY WITH LIMITATIONS — paper trading only.**

Not production ready for live financial execution. Live trading stays disabled by design. The platform is safe for paper research and decision support. The OmniQuant research module must not be presented as a real signal source until blocker #1 is closed.

## 5. Facts vs assumptions
- **Verified this session:** tsc pass, dependency audit result, lint count, test inventory, env flags, lockfile, no running server, OmniQuant file presence and synthetic-data usage.
- **Carried from prior session (not re-run):** production build pass, engine suite pass counts, DB migration results, auth flow.
- **Not verified at all:** full restore drill, browser E2E, load/performance benchmark.
