# Architecture Health Report — Alpha OS

**Date:** 2026-12-23 · READ-ONLY AUDIT

## 1. Topology (as implemented)

```
Browser SPA
  → Next.js 16 API routes (TypeScript, src/app/api/*)
      ├─ Orchestration: src/lib/orchestrator.ts, workflow engine (src/lib/workflow/*)
      ├─ Governance: src/lib/governance/* (authorization-gateway, constitutional-policy)
      ├─ LLM layer: src/lib/llm.ts (zai | nvidia | ollama | none), budget + circuit breaker
      └─ Prisma → SQLite (single writer)
            ▲
            └─ Python engine: engine/cli.py  (ENGINE_MODE=cli, JSON over stdin)
                engine/api.py (ENGINE_MODE=http, optional sidecar)
```

## 2. Boundaries and contracts
- **Single-writer rule** holds: only Prisma writes; Python is stateless compute (`prisma/schema.prisma` header).
- **Engine contract** is explicit and closed: `ENGINE_MODES = ["cli","http"]`, invalid modes throw (`src/lib/engine.ts`).
- **Agent contracts** are structured JSON; red-team and risk gate are separate phases (schema `CommitteeSession`, `CommitteeMessage`, `WorkflowStep.name`).

## 3. Data model
- 40+ models covering market data, committee, paper trading, risk, workflows, security, skills, organisation.
- Point-in-time support: `InstrumentAlias` (validFrom/validTo), `PriceBar @@unique([instrumentId, timeframe, ts])`.
- Financial integrity hooks: `OutboxEvent` (transactional outbox), `PaperPosition @@unique([accountKey, instrumentId])`, idempotency keys on `PaperOrder` and `Workflow`.

## 4. Failure isolation
- Engine spawn failure → typed `EngineError`, no silent fallback (`ENGINE_SPAWN_FAILED`, `ENGINE_BAD_OUTPUT`).
- Auth failure → fail closed (`src/proxy.ts` returns 503 in production without secret).
- Workflow retries, leases, dead-letter table (`Workflow`, `DeadLetter`).
- LLM optional; deterministic fallback path exists.

## 5. Scalability
- SQLite single-writer limits horizontal scale — accepted for single-operator.
- In-memory rate limiter is per-instance (`src/proxy.ts` `buckets` Map) — documented limitation.
- Python call per request in `cli` mode has process-spawn cost; `http` mode is the scale path.

## 6. Security architecture
- Edge session verification (HMAC-signed cookie) + server DB re-check.
- CSRF same-origin check on mutations.
- Passwords scrypt-hashed; sessions stored as SHA-256.
- Secrets only via env; `.env.example` documents all.

## 7. Architecture risks
| Risk | Severity | Note |
|---|---|---|
| OmniQuant module bypasses real indicator engine | HIGH | synthetic `Math.random` indicators |
| Build traces `db/` | MEDIUM | `fs.existsSync` in `src/lib/validation/runner.ts` |
| Stale `api_test.mjs` | MEDIUM | does not reflect secured model |
| Single-instance rate limiter | MEDIUM | accepted |
| 56 lint errors | LOW | style; build passes |

## 8. Boundary violations found
- None critical. The OmniQuant module is correctly isolated under `src/lib/omniquant-research.ts` and exposes only a read/web research API. It does not import risk, execution or broker code. Good isolation. Its defect is data honesty, not boundary breach.

## 9. Verdict
Architecture is coherent, modular and safe for paper trading. Boundaries are respected. The main architectural defect is the synthetic research data path in the OmniQuant module; it must be wired to the deterministic engine before any signal use.
