# Trade Memory Validation

**Engine:** `src/lib/learning/{experience,labels,memory,lessons,reviewer}.ts`
**Evidence:** isolated test DB (`db/test-learning.db`), real modules, `LLM_PROVIDER=none`.

## 1. Invariants under test

| Invariant | Mechanism | Test |
|---|---|---|
| A completed trade is learned exactly once | `Workflow.idemKey` + per-stage `LearningRun` + `TradeExperience.tradeId @unique` | A1–A6, A9–A11 |
| The decision-time snapshot is immutable | `preTradeJson` written once; corrections are append-only events | A4, A15, F1 |
| A partial/temporarily closed position is not learned | `checkEligibility` requires `netQty === 0` | A7 |
| Incomplete data is reported, not invented | missing instrument refused; null IV/OI labelled; `UNKNOWN` answers name the missing field | A8, A12 |
| Crash/retry/restart cannot duplicate a trade | FAILED stage retried; FAILED workflow requeued; sweep recovers unlearned trades | A9, A10, A11 |
| Outcome and process are separate | process score from documented flags; quadrant from (process, net) | A13, A14 |
| Every lesson has source evidence | `upsertLesson` refuses empty source IDs | B6 |
| Lessons cannot be poisoned | injection-pattern filter at write time | B7, E6 |
| Small samples cannot become rules | one observation → PROPOSED; ≥5 → VERIFIED; ACTIVE needs ≥10 + confidence ≥0.25 + owner | B8–B12 |
| Contradictions cannot both be applied | opposite polarity on same scope/regime → both UNDER_REVIEW | B13 |
| Traceability | `lessonEvidence` returns source rows and contradicting IDs | B14 |
| Staleness is explicit | `expireLessons` moves VERIFIED/ACTIVE past revalidation to STALE | B15 |
| Archive/restore | ARCHIVED is terminal except an explicit restore to PROPOSED | B15, E7 |
| Retrieval is evidence, not a directive | criteria, sample sufficiency, limitations, `guidance` string | B1, B2 |
| Account isolation | retrieval filters by `accountKey` | B3 |
| Retrieval is auditable | `LearningRetrievalLog` row per decision retrieval | B4 |
| Search is verifiable | FTS5 hit returns the durable `experienceId` + `tradeId` | B5 |

## 2. Record completeness

Every persisted experience carries four JSON blocks and a flat `features` map. The
`completeness` field is the fraction of required features (`atr_pct`, `adx`, `rsi`,
`volume_ratio`, `regime`, `setup`, `strategy`, `direction`) actually present at entry.
In the test fixtures (no OHLC history seeded) completeness is low **and reported as low** —
the pipeline still stores the record, and the review answers `UNKNOWN` for what cannot be
evidenced. This is the intended behaviour: absence is data.

Fields that could be mistaken for real data are explicitly null with a note:
* options IV/OI/Greeks on equity trades;
* execution latency in the paper simulator;
* expected slippage when no estimate exists.

## 3. Execution evidence

From `PaperOrder`/`PaperTrade` only: requested vs filled quantity, average fill, reference
price + source, slippage in ₹ and bps, fees, status history counts (partial/reject/cancel),
stop modifications with actor and reason. Every record is labelled `PAPER_SIMULATOR` /
`SIMULATED`; no broker was contacted.

## 4. Reviewer validation

The reviewer answers the 15 mandated questions. Each answer stores `evidence[]` and a
confidence. `UNKNOWN` is used when the record lacks the needed evidence; the limitation list
names it. `process_quality` and `financial_outcome` are derived independently and combined
into the quadrant. The deterministic narrative is used in tests; the optional LLM receives
the same evidence object and cannot alter `quadrant`, `process_quality` or the answers.

## 5. Memory quality controls

* Deduplication: `lessonKey = sha1(scope|regime|normalised statement)`, unique.
  New evidence updates evidence count/confidence instead of creating a duplicate.
* Conflict: opposite polarities on the same `kind|scope|regime` are quarantined.
* Expiry: `revalidateAfter` defaults to 90 days (45 for experiment-derived procedures).
* Injection: system/developer prefixes, "ignore previous instructions", risk/kill-switch
  bypass, "enable live trading", `<script`, `DROP TABLE` are rejected.
* No LLM-only lessons: creation requires explicit source trade IDs regardless of author.

## 6. Result

Executed suite: **65 assertions, 65 passed, 0 failed** (plus 19 Python learning tests).
The suite recreates its database from the migration before each run, so counts are not
inherited from a previous run.

## 7. Limitations

* Fixtures seed closed `PaperTrade` rows directly; they do not replay a live market feed.
  Eligibility, locking, idempotency and persistence are exercised; market realism is not.
* The synthetic ML fixture (44 rows) exists to exercise lifecycle mechanics, not to claim edge.
* FTS search is tested through the same module used by the UI/API; if FTS is unavailable the
  module falls back to `LIKE`, and the fallback was also exercised before the boot fix.
* No multi-process concurrency test was run; exactly-once under concurrency is enforced by the
  unique trade ID and the workflow idempotency key, and was tested with two concurrent calls
  in one process.
