# Learning Pipeline QA

**Date:** 2026-12-06
**Environment:** Windows, Bun, SQLite (isolated `db/test-learning.db`), Python 3.11 kernel,
`LLM_PROVIDER=none` (deterministic reviews).

## 1. Commands executed

```
bun run test:learning          # migrates a fresh test DB then runs scripts/test_learning.mjs
cd engine && python -m pytest tests/test_learning.py -q
bunx tsc --noEmit
bun run build
```

## 2. Results

| Suite | Result |
|---|---|
| `scripts/test_learning.mjs` (integration, §16 A–G) | **65 passed, 0 failed** |
| `engine/tests/test_learning.py` (dataset/leakage/models/gate/experiments) | **19 passed** |
| TypeScript typecheck | **clean (exit 0)** |
| Next.js production build | **passed** |

The integration suite recreates the database from `scripts/db_migrate.ts` before each run
(including WAL/SHM files), so counts cannot be inherited from a previous run.

## 3. Coverage map (§16)

### A. Every-trade ingestion
A1 nine-stage workflow completes · A2 experience stored once · A3 nine stage ledgers ·
A4 immutable pre-entry snapshot · A5 duplicate closure idempotent · A6 concurrent enqueue →
one experience · A7 partial close refused (`POSITION_STILL_OPEN`) · A8 missing instrument
refused · A9 failed stage retried · A10 crashed workflow requeued with no duplicate ·
A11 scheduler sweep recovers an unlearned trade · A12 all 15 review questions answered with
evidence · A13 clean losing trade = `GOOD_PROCESS_LOSS` · A14 profitable no-plan trade =
`POOR_PROCESS_PROFIT` · A15 corrections append-only, snapshot unchanged.

### B. Memory
B1 retrieval · B2 sufficiency/limitations/Wilson bound · B3 account isolation · B4 retrieval
logged · B5 FTS search · B6 no-source lesson refused · B7 prompt injection refused ·
B8 one observation PROPOSED · B9 five observations VERIFIED · B10 ACTIVE owner-only ·
B11 below-threshold ACTIVE refused · B12 owner activation · B13 conflict quarantine ·
B14 evidence traceability · B15 expiry + archive + explicit restore.

### C. ML
C1 chronological splits sum · C2 labels excluded/leakage checks · C3 leaked feature row
rejected · C4 walk-forward folds purged, order valid · C5 deterministic fingerprint ·
C6 insufficient data not trained · C7 training registers OOS versions, champion untouched ·
C8 dataset lineage on every model · C9 no automatic champion · C10 agent promotion refused ·
C11 token required · C12 owner promotes eligible challenger to PAPER_SHADOW · C13 one champion ·
C14 later training cannot replace champion · C15 owner+token rollback restores prior champion ·
C16 drift check leaves champion in place.

### D. Strategy learning
D1 hypothesis needs evidence · D2 supporting/contradicting IDs stored · D3 single-variable
experiment reproducible, `canModifyStrategy=false` · D4 multi-variable refused ·
D5 hypothesis decision + dataset fingerprint recorded · D6 skill change needs evidence ·
D7 evidenced change is DRAFT, current version untouched · D8 agent activation refused ·
D9 risk skill needs `APPROVE`, owner activation + rollback works.

### E. Safety
E1 RiskConfig unchanged across training/promotion · E2 learning created no orders ·
E3 no automatic promotion · E4 promotion cannot enable live trading · E5 stop-widening
refused by the deterministic engine (not by learning) · E6 injection/system text refused ·
E7 ARCHIVED cannot jump to ACTIVE.

### F. Replay
F1 experience rebuild byte-identical · F2 pure label functions deterministic · F3 dataset
fingerprint reproducible.

### G. Walk-forward / leakage
Covered by C2–C4: allowlisted entry features only, forbidden label keys rejected, chronological
order asserted, purge gap applied to fold training rows, snapshot-after-entry counted. Every
completed trade's outcome is a label, never a feature.

## 4. Security report (learning surface)

| Threat | Control | Verified |
|---|---|---|
| Learning widens/removes a stop | deterministic stop engine refuses; learning has no write path | E5, E1 |
| Learning increases risk/size/capital | no API/action exists; risk config untouched | E1 |
| Learning places an order | no import of order placement in `src/lib/learning` | E2 |
| Agent promotes its own model | owner + `PROMOTE` token + OOS gate | C10–C12 |
| Agent activates a procedure | owner only; risk skills need `APPROVE` | D8–D9 |
| Prompt injection via lesson text | pattern filter at write time | B7, E6 |
| One account leaks into another | retrieval scoped by `accountKey` | B3 |
| Hidden overwrite of history | append-only events; snapshot immutable | A15, F1 |
| Silent stale knowledge | revalidation → STALE, conflict → UNDER_REVIEW | B13, B15 |
| Training on the future | allowlist + leakage rejection + purged chronological folds | C2–C4 |
| Live trading enabled by learning | live trading disabled; no learning code path can enable it | E4 |

## 5. Known limitations (exact)

1. Fixtures create closed `PaperTrade` rows directly; no live feed replay. Market realism and
   broker adapters are outside this suite (paper simulator only).
2. The 44-row synthetic ML fixture exercises lifecycle mechanics. Its AUC/calibration are
   **not** evidence of predictive edge.
3. FTS availability depends on `dbBoot()` (the app calls it at startup; the suite now calls it
   explicitly). The `LIKE` fallback exists and was exercised before the boot call was added.
4. Exactly-once is verified with concurrent calls in one process; no multi-process stress test
   was run. The unique trade ID and workflow idempotency key are the cross-process guarantees.
5. Counterfactual stop/exit/sizing experiments are approximate (`APPROXIMATE_SIMULATION`), as
   stated on every result; intrabar sequencing is unavailable.
6. No real champion exists in the production database — promotion was verified on the disposable
   test database only.
7. Retraining thresholds (25 new observations, 7 days, 30 rows) are engineering defaults, not
   statistical significance claims; they are configurable and recorded in every run.

## 6. Acceptance checklist (§17)

| # | Criterion | Status |
|---|---|---|
| 1 | Every completed trade stored | yes (A1–A3, A7) |
| 2 | Structured experience per trade | yes (A4) |
| 3 | Background review for every trade | yes (A1, A12) |
| 4 | Lessons have source references | yes (B6, B14) |
| 5 | Similar trades retrievable | yes (B1–B4) |
| 6 | Versioned/refinable skills | yes (D6–D9) |
| 7 | Every eligible trade enters dataset once | yes (A2, C1) |
| 8 | Chronological validation | yes (C1–C4) |
| 9 | No automatic champion replacement | yes (C9, C14) |
| 10 | Reproducible experiments | yes (D3, F3) |
| 11 | Poor and successful trades both used | yes (A13, A14) |
| 12 | Process vs outcome separated | yes (A13, A14) |
| 13 | Memory/skill changes traced and rolled back | yes (B15, C15, D9) |
| 14 | Learning survives restart | implemented (durable workflow + sweep); crash/retry tested (A9–A11); process-restart sweep relies on the same code path |
| 15 | Senior Trader uses retrieved experience | implemented in `evaluateDecision` before plan generation; retrieval logged (B4) |
| 16 | Risk controls independent | yes (E1, E5) |
| 17 | Live execution disabled | yes (E4, no enabling path) |
| 18 | Tests pass or limitations documented | 65/65 + 19/19; limitations above |
