# 13 — TRADE MEMORY AND HERMES-INSPIRED SELF-LEARNING QA (PHASE K)

**Verdict:** The learning subsystem is the strongest part of the codebase by test quality: **65/65** assertions pass on a fresh isolated DB, including exact-once ingestion, crash/retry, partial close, lessons and replay. It has **not** yet been demonstrated on a real completed paper trade through the running API (no trade was closed), and Hermes itself is a design reference, not an integration.

## 1. Test evidence

```
$ DATABASE_URL=file:../db/test-learning.db bun run test:learning
65 passed, 0 failed, 65 assertions
```

`python -m pytest tests/test_learning.py -q` is part of the **453 passed** engine suite.

Verified areas (from suite output and prior report, re-run this audit):

- Schema + FTS for experience and lessons.
- Exactly-once experience creation per closed trade; concurrent duplicate enqueue (one P2002 caught as duplicate, no double row).
- Partial close handling; crash/retry; durable 9-stage workflow with leases.
- Decision retrieval, memory aggregation, lessons lifecycle (proposed→verified→active→stale/archived; archived cannot be re-activated directly).
- ML gate/promotion/rollback and safety/replay: experience rebuild is byte-identical, labels deterministic, dataset fingerprint reproducible.

## 2. Workflow implementation

`TRADE_CLOSED → RECONCILE → SAVE_EXPERIENCE → LABELS → ANALYZE → LESSONS → DATASET → MEMORY_REVIEW → ML_PIPELINE → NOTIFY`

- Durable workflow engine with idempotency keys, step journal, retry and lease recovery.
- Post-commit hooks + a 60-second scheduler (`[learning] scheduler started`) plus daily/weekly/monthly reviews.
- APIs: `GET /api/learning`, `/learning/experiences`, `/learning/lessons`, `/learning/retrieve`.
- 11 versioned `trading-memory/*/SKILL.md` skills exist.
- Live `GET /api/learning` returned 200 with honest zero counts: `experience.total 0`, `closedTrades 0`, `awaitingIngestion 0` — the DB has no completed trades.

## 3. Hermes comparison

NousResearch `hermes-agent` and its memory/skills docs were treated as **architecture references**. Project Alpha implements its own SQLite/Prisma experience store, FTS retrieval, lesson versioning and skill registry. No Hermes code or package is installed. The concepts (episodic/semantic/procedural memory, background reviewer) are present; the implementation is independent.

## 4. What is not verified

| Requirement | Status |
|---|---|
| Every completed trade recorded exactly once | PASS (unit simulation) |
| Real closed paper trade → experience record via API | **NOT_TESTED** (no close executed) |
| Search by strategy/regime/instrument/setup | PASS (FTS/retrieval tests) |
| Semantic lessons with sample size/confidence/revalidation | PASS (lesson tests) |
| Background reviewer (good/bad process vs result) | PARTIAL — logic/tests exist; no LLM provider configured |
| No single trade creates a universal rule | PASS (minimum-evidence gate tests) |
| Learning scheduler resume after restart | PASS (crash/retry simulation) |
| Notification on learning completion | BLOCKED (Telegram unconfigured) |

## 5. Defects / risks

| ID | Severity | Finding |
|---|---|---|
| LRN-01 | Medium | End-to-end ingestion of a real paper close through the HTTP API was not observed; only module/DB-level simulation. |
| LRN-02 | Medium | The AI reviewer cannot run with `LLM_PROVIDER=none`; process-quality classification is unverified in this environment. |
| LRN-03 | Low | Concurrent enqueue logs a Prisma P2002 before returning “duplicate”; correct behaviour but noisy logs. |

## 6. Classification

| Area | Status |
|---|---|
| Experience schema + exactly-once | PASS |
| Episodic/semantic/procedural memory | PASS |
| Lessons lifecycle + versioning | PASS |
| Replay/reproducibility | PASS |
| Real-trade E2E | NOT_TESTED |
| AI reviewer | BLOCKED |
