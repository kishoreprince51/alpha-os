# FEATURE_GAP_ANALYSIS.md — current system vs Project Alpha OS target

Target: the 16-phase Project Alpha OS specification (autonomous investment
intelligence company, 15 employees, evidence-first, durable workflows, virtual
office, Telegram assistant, OCI ARM64 deployment).

## Capability matrix

| # | Target capability (phase) | Current state | Gap size | Transformation stage |
|---|---|---|---|---|
| 1 | Product identity: owner = founder, simple primary experience (P1) | Office + noticeboard + CEO chat are the primary surfaces; data room secondary | Small — keep structure, polish owner briefing | 8/9 |
| 2 | 15 permanent employees w/ backend identities (P2) | 12 roles (roster + AgentProfile) | Medium — add Data Quality Officer, Performance Analyst, Operations Manager, Executive Assistant; retire/absorb Fundamental Analyst (mock-data only) into Technical Research with explicit abstention | 8 |
| 3 | Task-based activation, shared model infra (P2) | OfficeTask rows + in-process scheduler; LLM shared | Small — formalize task queue | 3 |
| 4 | Durable event-driven pipeline, 13 steps (P3) | runCommittee in-process, no checkpoints, no retry, restart loses work | Large — core rewrite into durable workflow engine on SQLite with leases, retries, idempotency keys, workflow_events | 3 |
| 5 | Unique task/decision IDs, audit history, model/prompt versions (P3) | Partial (session id, audit log); no prompt versions, no model registry | Medium | 3/7 |
| 6 | A. Evidence & provenance ledger (P4) | Evidence embedded in JSON blobs; no source rows | Large — new tables + writer/reader API + migration | 4 |
| 7 | B. Decision lifecycle engine, 14 states (P4) | Ad-hoc status strings | Large — new state machine + transition audit | 5 |
| 8 | C. Independent risk firewall (P4) | Deterministic Python engine, binding, tested | Small — extend checks (spread, liquidity, missing-input reject), config validation independent of client | 5 |
| 9 | D. Decision journal & outcome tracker (P4) | Recommendation snapshot + direction-only predictions | Medium — immutable snapshots + thesis-level evaluation | 6 |
| 10 | E. Counterfactual review engine (P4) | forensic.py trade-level only | Medium — decision-level counterfactuals with look-ahead guard | 6 |
| 11 | F. Capital survival simulator (P4) | capital_survival_report exists (consecutive losses) | Medium — extend costs/slippage/concentration/stress + UI | 7 |
| 12 | G. Forecast calibration lab (P4) | Kronos baseline validation + ModelRun metrics | Medium — per-model calibration tracking, drift, registry, promotion gate | 7 |
| 13 | H. Champion–challenger lab (P4) | StrategyRecord scaffold + tournament view | Large — walk-forward gate, OOS, costs, approval flow | 7 |
| 14 | Indian markets: NSE/BSE, NIFTY/BANKNIFTY/SENSEX, ETFs (P5) | NIFTY50, BANKNIFTY, INDIAVIX instruments; Yahoo unofficial daily bars; no SENSEX/ETFs seeded | Medium — extend universe + provider adapters (Upstox/Angel/Kite interfaces, disabled without creds) | 4 |
| 15 | Provider adapters, no broker creds required (P5) | KITE/ANGEL/UPSTOX rows DISABLED; yahoo.py adapter works | Medium — adapter interface + docs | 4 |
| 16 | LIVE/DELAYED/MOCK/STALE/UNAVAILABLE labels everywhere (P5) | Labels on bars, providers, noticeboard, forecasts | Small — unify into freshness gate | 4 |
| 17 | Stale data blocks recommendations (P5) | Red team vetoes >72 h; monitor pauses on provider DOWN | Small — make it a hard gate in the decision engine | 4/5 |
| 18 | 2.5D office, premium aesthetic (P6) | Exists (SVG/CSS isometric, deep-navy/wood/emerald) | Small | 9 |
| 19 | Execution state vs visual activity separation (P6) | States are execution-only; coffee spots exist but no visual-activity channel | Medium — add visualActivity (SITTING/WALKING/COFFEE_BREAK/…) driven by idle logic, clearly cosmetic | 9 |
| 20 | Movement: desk→conference→desk on real events (P6) | meetingSeat derivation + nav.ts pathing | Small — verify + smooth | 9 |
| 21 | Zoom/pan/fit/focus, responsive (P6) | Zoom/pan exist; focus-on-employee partial | Small | 9 |
| 22 | Real conversations panel, stored w/ references (P7) | CommitteeMessage + OfficeChat; SSE; typing = LLM in-flight | Medium — conversations/messages tables, message types, evidence refs | 8 |
| 23 | Meetings with participants, transcript, decisions (P7) | Derived participants; transcript = messages; decision recorded | Small — persist meeting_participants; extend CEO triggers (risk rejection, DQ incident, conflict) | 8 |
| 24 | Noticeboard 10 sections incl. pending risk reviews, NO TRADE, portfolio risk (P8) | 7 kinds today | Small | 8 |
| 25 | Recommendation explanation (8 questions) (P8) | Most fields in payload + noticeboard post | Small — owner-language template | 8 |
| 26 | Telegram inbound assistant w/ 8 query types + alerts (P9) | Outbound only | Large — polling worker, owner verification, command router, alert wiring | 10 |
| 27 | Telegram auth, no secrets in messages (P9) | Token masked; no inbound | With 26 | 10 |
| 28 | Python/FastAPI/Pydantic backend, workers (P10) | Engine is Python+FastAPI (transport B); app is Next.js; workers in-process | Medium — introduce durable worker loop; **documented decision: keep Next.js app server (working, preserves UI), keep SQLite for v1 with Postgres as documented migration path** | 3/12 |
| 29 | PostgreSQL/Redis/pgvector (P10) | SQLite + Prisma | Documented deviation for v1 (single-node, 12 GB RAM envelope, backup simplicity); schema kept migration-friendly | 12 (docs) |
| 30 | Model adapters, selection by complexity, budgets (P10) | zai/ollama providers, breaker, budget | Medium — model registry, per-task selection, token metering | 7/11 |
| 31 | Timeouts/retries/circuit breakers/cancellation (P10) | Timeouts ✓, breaker ✓ (LLM), retries partial (yahoo) | Medium — task-level cancellation + retry policy | 3 |
| 32 | Full relational schema ~30 tables (P11) | 28 tables | Medium — add workflows, workflow_events, decisions, decision_snapshots, evidence_*, forecasts_eval, risk_assessments, portfolio_simulations, strategy_versions/evaluations, model_registry, prompt_versions, agent_performance, system_incidents, notifications, conversations, messages, meetings/participants, tasks/attempts, employees/states | 3–8 |
| 33 | AuthN/AuthZ, sessions, RBAC, CSRF, rate limits (P12) | None | Large (S-1/S-2/S-4) | 2 |
| 34 | Secrets server-side, OCI Vault (P12) | Token in DB (masked), no leaks found | Medium | 2/11/12 |
| 35 | LLM outputs untrusted; prompt-injection defense (P12) | Grounding audit ✓ | Medium — delimiter wrapping of external content | 4 |
| 36 | ARM64 OCI Always Free deployment (P13) | Compose + Caddyfile exist; ARM64 unverified | Medium — verify builds, resource benchmarks, runbook | 12 |
| 37 | Backup/restore scripts, encryption (P13) | Build test script only | Large | 11 |
| 38 | Restart recovery without duplicates (P13) | Idempotency on paper orders only | Medium — idempotency keys on workflows/decisions | 3 |
| 39 | Observability: queues, durations, tokens, disk (P14) | Health endpoint + audit | Large | 11 |
| 40 | Dead-letter, no infinite retries, incident alerts (P14) | None | Medium | 3/11 |
| 41 | Test matrix (24 areas, failure injection) (P15) | 54 API + 58 engine tests | Medium-Large — new suites per stage | 2–12 |
| 42 | QA docs: TEST_PLAN, QA_REPORT, SECURITY_TEST_REPORT, DEPLOYMENT_TEST_REPORT, KNOWN_LIMITATIONS (P15) | TESTING_REPORT.md, QA_REPORT.md (v1) | Refresh at Stage 12 | 12 |

## Deviations from the target spec (documented, deliberate)

1. **PostgreSQL/Redis → SQLite (v1).** The spec prefers Postgres+Redis; the
   audit shows a working SQLite single-writer system with easy file backups on
   a 12 GB single node. Transformation keeps SQLite for the initial production
   release, designs all new tables migration-friendly (no SQLite-only types),
   and documents the Postgres+Redis migration as the scale-out path. Rationale:
   preserve working components; avoid a data migration during a behavioural
   rewrite; Redis adds nothing at one process + one worker loop.
2. **LangGraph → purpose-built durable workflow engine (SQLite-backed).** The
   orchestration need is a linear-ish pipeline with gates, retries and audit —
   a dependency-free step engine with leases satisfies it without importing a
   framework whose durable-execution story assumes Postgres/Redis checkpointer
   infra. Re-evaluate if workflows become graph-shaped.
3. **Fundamental Analyst.** The 15-employee target list has no fundamental
   analyst; the existing one works only on seeded MOCK fundamentals. It will
   be retired as a committee voter and its (labelled) data retained for
   context, replaced by the four new roles. This preserves honesty: no agent
   should vote on mock fundamentals.
4. **Kronos.** No neural Kronos on ARM64 CPU within the RAM envelope is
   credible for v1; the existing statistical surrogate with random-walk
   baseline validation and honest backend label is kept, wrapped in the
   calibration lab so any future true model must beat it to be promoted.
