# EXISTING_FEATURE_AUDIT.md — verified feature inventory

Audit method: code read + live server + `bun run scripts/api_test.mjs` (54/54 ✓) +
`python3 -m pytest engine/tests -q` (58/58 ✓) + database inspection.
Status legend: **WORKS** (proven by automated test or live exercise) ·
**PARTIAL** (core path works, gaps documented) · **BROKEN** (fails) ·
**MOCK-ONLY** (functions but on simulated inputs, labelled) · **ABSENT**.

| Feature | Existing implementation | Working status | Problems | Proposed improvement | Priority |
|---|---|---|---|---|---|
| Committee decision pipeline | `orchestrator.ts`: 6 deterministic analysts → weighted vote → LLM bull/bear debate w/ template fallback → deterministic draft → Python risk gate → red team → master decision | WORKS (19 sessions) | Single blocking function; restart strands RUNNING session; no retry/attempts; no decision lifecycle states | Durable workflow engine w/ persisted steps, retries, workflow_events audit (Stage 3) | P0 |
| Independent risk firewall | `engine/alpha/risk.py` pure functions; binding verdict; leverage impossible; kill switch | WORKS (tested) | Missing spread/liquidity check inputs from live quotes; missing-input rejection partial | Extend checks; formal missing-input → REJECT rule (Stage 5) | P0 |
| Authentication | none (`next-auth` dep unused) | ABSENT | Every route incl. `/api/risk/kill`, `/api/settings`, `/api/telegram` is publicly callable once port is exposed | Owner auth (session cookie + bootstrap token), RBAC owner/admin, rate limiting (Stage 2) | **P0 critical** |
| Data honesty labels | provider rows, bar source, MOCK/UNOFFICIAL labels, red-team stale veto | WORKS | Labels exist per-bar but no unified freshness stamp on recommendations | Data Quality Officer + freshness gate wired to decision engine (Stage 4) | P1 |
| Evidence & provenance | evidence JSON embedded in CommitteeMessage.evidenceJson + Recommendation.payloadJson | PARTIAL | No first-class evidence rows: no source URL, retrieval ts, calculation method, model/prompt version; cannot be queried or cross-referenced | Evidence ledger tables + claim linking (Stage 4) | P0 |
| Bull/Bear debate | LLM w/ grounding audit (ungrounded numbers → VETO) + deterministic templates | WORKS | Debate is 1 round, no rebuttal loop; no persisted conversation thread per pair | Keep 1-round budget; add rebuttal round when conflict detected; store as conversations (Stage 8) | P1 |
| Red Team audit | deterministic findings (stale data, hallucination check, no-edge flag, event window) + LLM stance | WORKS | Look-ahead bias check only via quant walk-forward design; no explicit review of forecast-vs-baseline usage | Extend with decision-journal cross-checks (Stage 6) | P1 |
| NO_TRADE support | decision enum incl. NO_TRADE/HOLD with explicit reasons | WORKS | NO_TRADE recs saved with status EXPIRED (semantic mismatch); not surfaced as first-class noticeboard section | Decision lifecycle: NO_TRADE state + noticeboard section (Stage 5/8) | P1 |
| Decision journal | Recommendation payload snapshot at decision time | PARTIAL | Not immutable-by-design (row is mutable); no separate snapshot table; thesis/bull/bear stored but not queryable | decision_snapshots append-only table (Stage 6) | P0 |
| Outcome tracking | AgentPrediction resolve (HIT/MISS/FLAT_OK) with look-ahead guard; leaderboard | WORKS (25 resolved) | Direction-only; no thesis-vs-outcome evaluation, no confidence calibration | Outcome evaluator + calibration lab (Stage 6/7) | P1 |
| Counterfactual review | `forensic.py` post-trade report (expected vs actual, cost drag) | PARTIAL | Trade-level only; no what-if (waited/rejected/bear-scenario) simulations; no look-ahead-guarded replay | Counterfactual engine on decision snapshots (Stage 6) | P2 |
| Capital survival simulator | `risk.capital_survival_report` (consecutive-loss stress) | PARTIAL | No slippage/brokerage sweep, no concentration stress, not exposed in UI | Extend + expose w/ charts (Stage 7) | P2 |
| Kronos forecasting | statistical surrogate backend, quantile bands, random-walk baseline validation, honest label | WORKS (mock-labelled) | No true Kronos model on ARM64 yet; no per-model calibration history, drift tracking, model registry | Forecast calibration lab + model registry (Stage 7) | P1 |
| Quant walk-forward | `quant.py` ensemble + majority baseline + NO_EDGE verdict | WORKS | Stored as ModelRun rows; no automated retraining cadence, no drift monitor | Calibration lab drives retraining (Stage 7) | P2 |
| Champion–challenger lab | StrategyRecord table + tournament UI | MOCK-ONLY | No walk-forward gate, OOS validation, cost modelling, promotion approval | Full champion–challenger pipeline (Stage 7) | P2 |
| Scanner | `scanner.py` ranked candidates, notes | WORKS | Deterministic scoring only; no saved watchlist linkage to decisions | Feed detection → workflow trigger (Stage 3) | P1 |
| Market monitoring | scheduler monitor loop, significant-move detection (±1.5%) | WORKS (MOCK data) | Uses last 2 daily bars only — intraday move detection is actually day-over-day | Intraday bars when a live provider exists; keep honest labels (Stage 4) | P2 |
| News intelligence | NewsItem table, weighted sentiment w/ reliability + freshness caveats | MOCK-ONLY | No RSS ingestion; seeded mock headlines | RSS adapter (legit sources) with provenance (Stage 4) | P1 |
| Event calendar | EconomicEvent + `events.proximity` gate | WORKS (seeded) | Seeded events only; no calendar sync | Keep seeded + document; optional ICS import later | P3 |
| F&O research | `fno.py` chain metrics, PCR, liquidity gate, strategies, payoff | MOCK-ONLY (mock chain) | No real option-chain provider (correctly: no credentials) | Provider adapter interface; keep disabled until creds (Stage 4) | P2 |
| Virtual office 2.5D | `scene.tsx` SVG/CSS isometric, 12 agents, desks, conference room, coffee spots | WORKS | 12 not 15 employees; no separate visual-activity channel (coffee break etc. only as coffee spots); zoom/pan exists, focus-on-employee partial | 15-employee roster, execution-state vs visual-activity separation, focus mode (Stage 9) | P1 |
| Real conversations | CommitteeMessage ↔ SSE ↔ conversation rail; typing = in-flight LLM only | WORKS | No 1:1 conversations table; messages only in committee context | conversations/messages tables (Stage 8) | P2 |
| Meetings | CommitteeSession w/ meetingType, participants derived from message order, speaker highlight | WORKS | meeting_participants not persisted; participants derived post-hoc | Persist participants; CEO meeting triggers extended (Stage 8) | P2 |
| Noticeboard | NoticeboardPost kinds incl. CEO_MESSAGE, EVENTS, RESEARCH, RECOMMENDATION, ALERT, PERFORMANCE | WORKS | Missing: pending risk reviews, NO_TRADE section, portfolio risk status panel | Extend kinds + owner briefing view (Stage 8) | P1 |
| CEO chat | grounded Q&A with citations, rate limit, fallback | WORKS | Context window small (5 recs, 1 meeting); no tool-use (cannot trigger research) | Richer context + owner briefing generation (Stage 8) | P2 |
| Telegram outbound | masked token, quiet hours, min gap, delivery log | WORKS | Outbound only; no inbox/commands; no owner identity verification | Inbound bot w/ authenticated owner commands (Stage 10) | P1 |
| Paper trading | risk-gated fills, charges, idempotency, snapshots, kill switch | WORKS | Position monitor (stop/target auto-close) is manual-trigger only | Scheduled paper-position monitor (Stage 6) | P1 |
| Autonomy scheduler | market-phase state machine, rate limits, boot catch-up | WORKS | In-process; in-flight cycle lost on restart; busy-flag not lease-based (crash leaves busy=true until next tick) | Durable task queue w/ leases + heartbeats (Stage 3) | P0 |
| LLM ops | provider abstraction, breaker, budgets, strict JSON | WORKS | No token-consumption accounting; no per-task model selection; prompt versions not registered | Model registry + prompt versions + token metering (Stage 7/11) | P2 |
| Audit log | append-only AuditLog | WORKS | Not tamper-evident (no hash chain); fine for v1 | Optional hash chaining (Stage 11) | P3 |
| Health/observability | `/api/health` (engine, llm, risk, providers, sessions) | PARTIAL | No queue depth, task durations, token usage, CPU/mem/disk; no dead-letter queue; no incident notifications | Observability module (Stage 11) | P1 |
| Backups | `tests/database-runtime-build.sh` exists | PARTIAL | No scheduled backup/restore scripts, no encryption, restore never tested end-to-end | Backup/restore w/ encryption + tested restore (Stage 11) | P0 |
| ARM64 deployment | Dockerfiles + compose + Caddyfile | PARTIAL (build scripts exist; not verified on ARM64 this audit) | Base images are multi-arch but xgboost wheel availability on ARM64 unverified; no OCI runbook | ARM64 build verification + OCI docs (Stage 12) | P1 |
| Windows dev | scripts, WINDOWS_SETUP.md | WORKS (documented) | None material | Keep in sync | P3 |
| API tests | `scripts/api_test.mjs` 54 checks | WORKS | No workflow-recovery/duplicate/back/restore/security-negative tests | Expand suite (Stage 12) | P1 |
| Engine tests | pytest 58 | WORKS | No tests for new modules to be added | Extend per stage | P1 |

**Verified NOT claimed:** no live broker integration exists or is claimed; no
real Kronos neural model is claimed (statistical surrogate honestly labelled);
fundamentals are MOCK-labelled; news is MOCK. The codebase does not pretend
otherwise — this honesty discipline must be preserved through the transformation.
