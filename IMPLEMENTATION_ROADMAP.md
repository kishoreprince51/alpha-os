# IMPLEMENTATION_ROADMAP.md — Project Alpha OS transformation

Guiding rules (from the commissioning spec): preserve working components;
small testable stages; every stage = explain → identify files → implement →
test → fix → document → honest completion report; never mark unfinished
integrations production-ready; never invent credentials, data or performance.

Baseline carried into Stage 1: engine 58/58, API 54/54, TS clean, server boots,
DB populated with real exercise history (19 sessions, 17 recommendations).

---

## Stage 1 — Audit (this document set) ✅
Deliverables: CURRENT_ARCHITECTURE.md, EXISTING_FEATURE_AUDIT.md,
SECURITY_AUDIT.md, TECHNICAL_DEBT.md, IMPLEMENTATION_ROADMAP.md,
FEATURE_GAP_ANALYSIS.md.

## Stage 2 — Security & reliability fixes (P0)
- Owner authentication: bootstrap-token → password → session cookie; middleware
  guards `/api/*` (except `/api/health`, `/api/auth/*`); SSE route included.
- RBAC: OWNER (all), SYSTEM (internal scheduler calls); owner-only actions:
  risk config, kill switch, telegram, settings, paper approvals.
- zod schemas + bounds on every mutating route; committee/run concurrency cap.
- Rate limiting (global + per-route token buckets, in-process, documented).
- Verify `db/`, logs, tool-results gitignored; token-at-rest plan; remove
  unused deps (D-5); delete orphan `services/kronos_service.py`, fix tsconfig
  excludes (D-5), clean pycache (D-6).
- Tests: auth negative/positive, rate limit, bounds, CSRF posture.
- Exit criteria: no unauthenticated mutating route; suite green.

## Stage 3 — Durable orchestration & task lifecycle (P0 core)
- New tables: `workflows`, `workflow_events`, `tasks`, `task_attempts`
  (idempotency keys, retries, backoff, lease w/ heartbeat), `dead_letters`.
- Step engine for the 13-step decision pipeline (MARKET_MONITORING → … →
  PERFORMANCE_REVIEW) with per-step checkpointing; runCommittee refactored into
  steps; restart reconciler; scheduler busy-flag → lease.
- Ops Manager role introduced early (queue ownership) — roster grows toward 15.
- API: workflow status/replay endpoints; office stream carries workflow events.
- Tests: kill server mid-workflow → resume; duplicate event → single decision
  (idempotency); dead-letter after N retries; lease expiry reclaim.
- Exit criteria: SIGKILL during a committee run loses no state; recovery proven
  by automated test.

## Stage 4 — Evidence ledger & data quality (P0)
- Tables: `evidence_sources` (provider, url, observation/retrieval ts,
  freshness), `evidence_claims` (instrument, method, params, model/prompt
  version, agent, supporting/contradicting refs).
- Writers: engine outputs, yahoo adapter, news (RSS adapter — legit feeds,
  labeled), events, forecasts all register claims; recommendation payloads
  reference claim IDs (embedded JSON kept for display compat).
- Data Quality Officer role: feed freshness monitor, gap/outage detection,
  freshness gate → hard block on STALE/UNAVAILABLE for new recommendations
  (replaces red-team-only veto).
- Provider adapter interface (Upstox/Angel/Kite stubs documented, DISABLED
  without creds); universe extended (SENSEX, liquid ETFs where data exists).
- Prompt-injection hardening for external text (delimiters, instruction-ignore).
- Tests: stale-data blocks decision; missing evidence → claim rejected;
  RSS adapter parse failures degrade gracefully.

## Stage 5 — Decision lifecycle & risk firewall hardening (P0)
- `decisions` + `decision_lifecycle` (14 states: DETECTED → … → OUTCOME_RECORDED)
  with persisted, auditable transitions and reasons; legacy status mapping.
- Risk engine extensions: spread & liquidity checks on labeled quotes,
  missing-critical-input → REJECT (never assume safe), config validation
  independent of client, emergency shutdown wiring to incident alerts.
- NO_TRADE becomes first-class (noticeboard section + Telegram explanation).
- Tests: every illegal transition rejected; risk rejections persisted with
  reasons; kill-switch → workflow halted state.

## Stage 6 — Decision journal & outcome evaluation
- `decision_snapshots` (immutable: thesis, bull, bear, confidence,
  invalidations, forecast, horizon, evidence refs, rejected alternatives).
- Outcome evaluator: compares snapshot vs realized bars at horizon (no
  look-ahead: bars filtered ≤ decision ts for snapshot, ≥ for evaluation);
  appends evaluations, never rewrites.
- Counterfactual engine: waited / rejected / bear-scenario simulations labelled
  SIMULATION; risk-estimate appropriateness; forecast contribution check.
- Paper-position monitor: scheduled stop/target/time exits (paper only).
- Tests: immutability (update rejected), look-ahead guard, counterfactual
  labels present.

## Stage 7 — Capital survival & forecast calibration
- Capital survival simulator: costs, slippage sweep, concentration, stress
  scenarios; UI in Risk dept; explicitly no martingale/recovery logic.
- Calibration lab: `forecast_evaluations` per model/backend (error, directional
  accuracy, calibration curve, horizon, regime), `model_registry`,
  `prompt_versions`; drift indicators; Kronos vs baselines; promotion gate.
- Champion–challenger: `strategy_versions/evaluations`, walk-forward + OOS +
  cost gate, promotion requires explicit owner approval + evidence.
- Tests: calibration math vs synthetic known-calibration data; promotion
  blocked without approval.

## Stage 8 — 15-employee org & CEO workflow (roster migration)
- Final roster (15): CEO/CIO, Market Intelligence, News Intelligence, Technical
  Research, Kronos Specialist, Quantitative Research, F&O Specialist, Bull,
  Bear, Risk Manager, Red Team Auditor, Data Quality Officer (from S4),
  Performance Analyst, Operations Manager (from S3), Executive Assistant.
  Fundamental Analyst retired as voter (MOCK-data abstention preserved).
- `employees`/`employee_profiles`/`employee_states` tables (replaces pure
  roster.ts as source of truth; roster.ts becomes client cache).
- `conversations`/`messages` (typed, evidence refs); `meetings`/
  `meeting_participants` persisted; CEO meeting triggers completed (conflict,
  risk rejection, DQ incident, exec review).
- Noticeboard to 10 sections; owner-language recommendation explanations.
- Executive Assistant: briefings, noticeboard maintenance, daily/weekly reports.
- Tests: roster sync (DB ↔ API ↔ scene), meeting participant persistence,
  noticeboard sections, no fake work messages (visual idle ≠ work).

## Stage 9 — Virtual office sync (2.5D)
- Visual-activity channel (SITTING/WALKING/COFFEE_BREAK/STRETCHING/READING/
  CASUAL_IDLE) clearly cosmetic; execution state stays backend-authoritative;
  idle employees wander to coffee spots WITHOUT generating work messages.
- Movement on real events (desk → conference → desk), focus-on-employee camera,
  fit-to-office, responsive polish; performance check (FPS on mid hardware).
- Tests: office state snapshot invariants (no employee both IDLE-task and
  work-message); SSE reconnect state reconciliation.

## Stage 10 — Telegram assistant (inbound)
- Polling worker (long-poll getUpdates, single instance via lease), owner
  verification (chat-id allowlist + `/start` pairing code from UI), command
  router for the 8 query types, scheduled briefings, critical alerts, DQ/feed
  incidents, worker failures; secrets never echoed; rate limits.
- Tests: unauthenticated chat rejected; each command grounded (no invented
  numbers — answers from DB records only); outage → queued delivery.

## Stage 11 — Observability, backups, self-healing
- Structured logs (correlation IDs: request/task/workflow), metrics endpoint:
  queue depth, task durations, retries, LLM latency/tokens, provider freshness,
  DB size, disk; dead-letter dashboard; incident table + owner notification.
- Backup: nightly SQLite online-backup + WAL checkpoint → encrypted
  (age/openssl) rotation; restore script + **tested restore** (automated test
  restores to temp DB and asserts row counts).
- Audit hash-chaining (optional tamper evidence).

## Stage 12 — QA & production deployment
- Full test matrix per spec P15 (24 areas incl. failure injection: LLM down,
  provider down, stale data, DB restart, worker crash, telegram outage,
  invalid model output, conflicting conclusions, risk rejection, missing
  evidence, duplicate events).
- Docs: TEST_PLAN.md, QA_REPORT.md, SECURITY_TEST_REPORT.md,
  DEPLOYMENT_TEST_REPORT.md, KNOWN_LIMITATIONS.md, OCI_ARM64_DEPLOYMENT.md,
  BACKUP_RESTORE.md; refresh all v1 docs (D-10).
- ARM64 build verification (engine wheels incl. xgboost), resource benchmarks
  (CPU/RAM under load), Caddy headers, .dockerignore, compose healthchecks,
  restart-recovery drill, CI script (D-12).

---

## Sequencing rationale
Stage 2 first: nothing else may ship on an unauthenticated base. Stage 3 is the
structural spine every later stage hangs on (durability). Stage 4–5 deliver the
two hard guarantees (evidence, risk/freshness gates) before behavioural
features. Stages 6–7 build the self-evaluation loop. Stage 8–9 complete the
organisation and its visual truth. Stage 10 the owner's remote channel. 11–12
harden and prove. Each stage leaves the system runnable and tested — no
long-lived broken states.

---

## 2026-12-06 Status Against the Production Roadmap

| Item | Status |
|---|---|
| Backtesting correctness (entry-day, targets, rule exits, accounting, modes, monthly) | DONE — verified |
| Transaction costs (effective-dated, segment-specific, golden tests) | DONE — verified |
| Quant/ML correctness (leakage purge, factor diagnostics, fingerprint, metrics, lifecycle) | DONE — verified |
| Data permission enforcement + source lineage | DONE — verified |
| Atomic paper fills + account-scoped positions + state machine + reconciliation | DONE — verified |
| Risk numerical safety + portfolio risk + liquidity fail-closed | DONE — verified |
| Docker/production startup corrections | IMPLEMENTED — image build NOT TESTED (no Docker daemon) |
| Observability pipeline (OTel/Prometheus/Grafana) | NOT IMPLEMENTED (health endpoint covers component state) |
| Security scanning in CI (Gitleaks/Trivy/CodeQL/SBOM) | BLOCKED here — must be added to CI |
| Strategy Tournament + autonomous paper trading expansion | NOT EXTENDED this cycle (existing systems preserved) |
| UI screens for new analytics (portfolio lab, diagnostics, lifecycle, reconciliation) | NOT IMPLEMENTED (API/engine ready) |
| Broker-independent adapter contract | NOT IMPLEMENTED — requires broker selection + current official docs |
| PostgreSQL multi-worker migration | DOCUMENTED/DEFERRED |
