# ALPHA 3.0 — AUDIT & IMPLEMENTATION PLAN

Status: Phase 1 audit complete. This document maps the Alpha 3.0 master prompt
onto the existing repository and drives the phased build. Companion report
with final results: ALPHA3_REPORT.md.

## 1. Existing application audit (what is preserved)

| Subsystem | State | Alpha 3.0 fate |
|---|---|---|
| Org: 13 agents, 8 visual depts (roster.ts + AgentProfile) | working | Expanded to 19 departments, ~51 agents; all 13 roles preserved |
| Committee pipeline (analysts → bull/bear → risk gate → red team → CEO) | working, tested | Preserved; becomes the cross-department decision organ |
| Durable workflows (Workflow/Step/Event/DeadLetter, leases, idem keys) | working | Preserved; skills discovery/approval run as workflows where useful |
| Outbound Telegram (sendTelegram, quiet hours, delivery log) | working | Extended with inbound polling, NL router, approval buttons |
| Paper trading + RiskConfig enforcement + kill switch | working | Preserved; BudgetConfig layer added on top (owner-controlled) |
| Python engine (indicators, scanner, quant, fno, kronos, risk, forensic) | working | Extended: multi-timeframe resampling + research score |
| Office UI (isometric scene, CEO chat, noticeboard) | working | Preserved; Skills Lab agents added on-floor; annex agents in Directory/HQ |
| LLM providers (zai / nvidia NIM / ollama) + breaker + budget | working | Preserved; used by CEO briefs and skills evaluation narratives |
| Open-access model (password system removed), audit log | working | Preserved; OwnerApproval adds authenticated decision records |

Deviations (documented): SQLite kept (single-node envelope); the isometric
floor hosts the 13 core agents + the 5 Skills Lab agents; the remaining new
departments live in the Department HQ / Agent Directory surfaces (their
agents are real rows with real tasks — no fake activity anywhere).

## 2. Gap list (Alpha 3.0 requirement → implementation)

1. **19 departments** → `Department` table + roster expansion (managers + specialists), Department HQ API/UI.
2. **Two-way Telegram** → inbound long-poll worker, owner user-ID verification, NL intent router (reuses CEO record-grounded answers), shared OfficeChat history.
3. **Approval workflow** → `OwnerApproval` (unique approval IDs, expiry, replay protection, full audit), inline keyboards in Telegram + Approval Centre UI.
4. **Skills Intelligence dept (4 agents)** → roster + real agents performing discovery/evaluation/training/versioning.
5. **GitHub intelligence** → `SkillSourceRepo` + `DiscoveryRun`; the 15 initial repos seeded; GitHub REST client (unauthenticated, optional GITHUB_TOKEN); classification (skill vs source vs package vs docs vs example vs research).
6. **Skill registry** → `SkillRecord` with status lifecycle (INTEGRATED / TESTED_PENDING_APPROVAL / PENDING_EVALUATION / REJECTED / INCOMPATIBLE / DUPLICATE / DOC_ONLY).
7. **Evaluation scoring** → `SkillEvaluation` with the 25/20/15/15/15/10 framework; ≥75 proceeds to testing.
8. **Skill allocation engine** → `SkillAssignment` + category→department taxonomy (prompt §7 table).
9. **Agent skill profiles** → skills block on agent directory (skills, versions, proficiency, training history, gaps).
10. **Training + benchmarking** → `TrainingProgram` with old/new benchmark comparison (engine-backed where applicable); sandbox = isolated test runs, never production activation.
11. **Upgrade lifecycle** → `UpgradeProposal` 12-stage state machine; CEO 15-field brief; Owner approval gate; rollback records.
12. **Budget management** → `BudgetConfig` (owner-controlled) + `BudgetDay` tracking + enforcement in the paper-order path + EOD reconciliation.
13. **Intraday multi-timeframe** → engine resampling (1/3/5/15/30/60m from stored bars; honest "no data" for missing), research scoring model (20/20/15/15/10/10/10).
14. **Manager↔CEO comms** → `ManagerMessage` with priority/status/correlation IDs; department messaging API + UI.
15. **Decision Accountability Ledger** → `DecisionLedger` linked to recommendations/sessions with expected vs actual outcomes.
16. **Frontend sections** → Skills Intelligence Centre, Agent Training Centre, GitHub Intelligence, Approval Centre, Budget Management, Department HQ, Decision Ledger added to nav.

## 3. Phases (this build)

- **A. Schema** — additive Prisma models only; no destructive migration; `db push`.
- **B. Org** — roster.ts 19-dept expansion + migration script (departments, agent profiles, budget defaults, 15 initial repos).
- **C. Skills backend** — taxonomy, GitHub client, discovery, evaluation, gap analysis, training, proposals, rollback.
- **D. Telegram two-way** — poller (instrumentation boot), router, approvals (buttons + expiry + replay protection), shared history.
- **E. Budget backend** — config/day/enforcement/reconciliation.
- **F. Intraday engine** — resampling + scoring model.
- **G. APIs** — /api/skills, /api/approvals, /api/budget, /api/departments, /api/ceo/messages, /api/ledger.
- **H. Frontend** — new nav sections wired to the new APIs.
- **I. QA** — regression suite stays green; new E2E (mock GitHub + mock Telegram) for the full lifecycle; security checks (user-ID auth, expiry, replay).
- **J. Report** — ALPHA3_REPORT.md with the 20 required sections.

## 4. Non-negotiable invariants

- Live trading stays disabled (LIVE_TRADING_ENABLED=false, no order endpoints).
- No production skill activation without Owner approval; trainer cannot deploy.
- No fabricated data/activity: every number carries its source label.
- CEO advises, Owner authorises; risk engine veto is never overridable.
- Additive migrations only; existing tests must stay green.
