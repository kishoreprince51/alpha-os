# TECHNICAL_DEBT.md — inventory and disposition

Items ordered by transformation impact. Disposition: FIX (this transformation),
KEEP (acceptable, documented), REMOVE.

## D-1. Orchestrator is a 641-line blocking function — FIX (Stage 3)
`runCommittee` mixes: context loading, 6 analyst computations, LLM debate, trade
drafting, risk gate, red team, decision, persistence, event emission. No
checkpointing: a crash between session create and recommendation persist leaves
a RUNNING session forever (no reconciliation query exists). Convert to a durable
step-based workflow with per-step persistence, retries, and a boot-time
reconciler that marks orphaned sessions FAILED and requeues or closes them.

## D-2. Scheduler busy-flag concurrency — FIX (Stage 3)
`SchedulerState.busy` is a boolean without lease expiry; crash mid-cycle wedges
the autonomous office. Replace with lease (owner + expiresAt + heartbeat).

## D-3. Evidence embedded in JSON blobs — FIX (Stage 4)
`evidenceJson`/`payloadJson` strings are unqueryable and unverifiable at row
level. Introduce evidence_sources/evidence_claims; migrate the embedded packs to
reference rows (keep JSON blobs for display compat during transition).

## D-4. `Recommendation.status` overloading — FIX (Stage 5)
NO_TRADE decisions stored as status=EXPIRED; RISK_BLOCKED exists but the
lifecycle is ad-hoc strings. Introduce the decision lifecycle table with the
14-state machine; map legacy statuses in a migration view.

## D-5. Unused dependencies — REMOVE (Stage 2)
In `package.json` but not imported in `src/`: `@mdxeditor/editor`,
`react-syntax-highlighter` (check), `next-intl`, `next-auth` (will be USED in
Stage 2 — keep), `@dnd-kit/*` (check office UI), `embla-carousel-react`,
`input-otp`, `react-day-picker` (calendar uses it? verify), `sharp` (used by
Next standalone image optimization — keep). Also `examples/websocket/` uses
socket.io which is NOT a dependency and NOT how streaming works (SSE) — delete
the misleading examples dir or fix it out of the typecheck scope (tsconfig
exclude). `scripts/vlm_check.ts` type error against current SDK — move to
scripts/ tsconfig or delete. `tool-results/` is editor noise — gitignore.

## D-6. `pycache` directories with mixed 3.12/3.13 bytecode — REMOVE
`engine/alpha/__pycache__` contains cpython-312 and cpython-313 artifacts; add
`.gitignore` entries, clean the tree.

## D-7. Duplication: price-change computation — KEEP/minor
`changePct` from last-2-bars computed independently in scheduler briefing,
monitor loop, and office state ticker. Extract to `prices.ts` helper (Stage 3
touchpoint, low priority).

## D-8. Duplication: JSON parse guards — KEEP
Multiple `safeParse`-style helpers (`ceo.ts`, `state.ts`, others). Acceptable;
could consolidate to `lib/json.ts` during Stage 3 work.

## D-9. Roster coupling: 12 agents hardcoded in three layers — FIX (Stage 8/9)
`roster.ts` (frontend+server shared), `AgentProfile` seeds (scripts/seed.ts),
api_test expectations ("13 agent profiles incl Kronos"). Moving to 15 employees
requires synchronized changes: roster, seed, orchestrator analyst mapping,
office state derivation, scene rendering, tests. Plan as one atomic stage.

## D-10. `AGENT_ORGANISATION.md` and docs drift — FIX (per stage)
Docs describe v1 12-agent committee; they will be updated per stage (rule:
docs updated in the same stage as code, not after).

## D-11. SQLite JSON-as-string columns — KEEP (documented)
Schema comment already documents the trade-off. Fine for single-node v1;
Postgres migration remains mechanical because fields are named `*Json`.
Revisit only if multi-writer/multi-process workers are introduced.

## D-12. No CI pipeline — FIX (Stage 12)
Engine tests + api tests + typecheck + lint run manually. Add a single
`scripts/ci.sh` + GitHub Actions (or bare script for OCI) so every stage's
"run tests" step is honest and repeatable.

## D-13. Engine Python version drift — FIX (Stage 12)
Local .venv is 3.12.16 (health shows), but pycache shows 3.13 experiments;
Docker pins python:3.12-slim. Standardize on 3.12 for v1; document.

## D-14. `services/kronos_service.py` orphan — REMOVE or document
53-line stub not referenced by engine or app. Delete (Kronos integration doc
describes the statistical surrogate already).

## D-15. api_test.mjs asserts on seeded mock data counts — KEEP with guard
Tests assert e.g. "13 agent profiles", "office state: 12 agents" — they pin
the current org. Update deliberately when the roster changes (Stage 8/9).

## D-16. No structured logging — FIX (Stage 11)
`console.log/error` only; no correlation IDs. Introduce pino-style JSON logs
with request/task/workflow IDs (small wrapper, no new heavy deps if avoidable).

## D-17. Frontend `scene.tsx` 669 lines — KEEP
Isometric scene is cohesive; split only when adding visual-activity layer
(Stage 9) forces it. No premature refactor.

## D-18. `download/` and `tool-results/` inside project tree — CLEAN
`download/` holds deliverable copies of docs (fine, but excluded from Docker
context to shrink image — check .dockerignore). `tool-results/` is IDE noise.

## D-19. Missing `.dockerignore` verification — FIX (Stage 12)
Standalone build copies `public/`; ensure node_modules, .next cache, db, logs
are excluded from the build context.

## D-20. `dev.log`/`server.log` tee in package.json scripts — KEEP (dev-only)
Convenient locally; ensure logs are gitignored and not written in the
container (scripts are not used by the Docker CMD).
