# Trade Learning Architecture

**Project Alpha — Self-Learning Trading Intelligence (Hermes-inspired)**
Version 1.0 · 2026-12-06 · Live trading: **disabled**

## 1. Purpose and boundary

Project Alpha learns from every completed **paper** trade. Learning is split into four
layers that share one durable store and one audit trail:

| Layer | Responsibility | Code |
|---|---|---|
| A — Trade Experience Memory | Immutable record of every reconciled trade + searchable episodic memory | `src/lib/learning/experience.ts`, `memory.ts` |
| B — Quantitative ML | Dataset, labels, leakage checks, models, registry | `engine/alpha/learning/*.py`, `src/lib/learning/{dataset,ml}.ts` |
| C — Procedural Memory | Evidence-backed lessons and versioned skills | `lessons.ts`, `skills.ts`, `trading-memory/*/SKILL.md` |
| D — Controlled Strategy Improvement | Hypotheses → single-variable experiments → paper validation | `research.ts` |

**Learning is not a trading authority.** No module in `src/lib/learning` imports the
order-placement, stop-modification, sizing or risk-configuration paths. The deterministic
Python risk engine remains the only authority over stops, quantity, exposure and the kill
switch. No learning function can enable live trading; no such configuration exists in the
learning surface.

## 2. Why Hermes is an architectural reference, not a dependency

Hermes Agent (Nous Research) describes persistent memory, session search, a background
reviewer, and a versioned skill library. Project Alpha reuses those *patterns* — episodic +
semantic memory, background review after an experience, procedural skills with versions —
implemented natively on the existing Prisma/SQLite and Python kernel. No Hermes code was
copied or installed, so no additional license or runtime is introduced. The trade domain
required stronger constraints than a general assistant: point-in-time market snapshots,
financial auditability, deterministic risk firewalls and statistical promotion gates.

## 3. Ingestion pipeline (exactly once)

```
TRADE_CLOSED → RECONCILE → SAVE_EXPERIENCE → CALCULATE_LABELS → ANALYZE
→ EXTRACT_LESSONS → UPDATE_DATASET → MEMORY_REVIEW → ML_PIPELINE → NOTIFY
```

* Implemented as a durable workflow (`TRADE_LEARNING`) with `idemKey = learning:trade:<tradeId>`.
* Every stage writes a `LearningRun` ledger row keyed `learn:<tradeId>:<STAGE>`; a completed
  stage is returned from its ledger on retry and never re-executed.
* `TradeExperience.tradeId` is `UNIQUE` — the final database backstop against double storage.
* Enqueued **after** the financial transaction commits, fire-and-forget
  (`queueTradeLearning(id, { wait:false })`) from both close paths in
  `src/lib/paper-orders.ts`. It is never awaited by order handling.
* A 60-second scheduler sweep (`sweepUnlearnedTrades`) recovers trades whose process died
  between commit and enqueue.
* `RECONCILE` refuses: open positions (`POSITION_STILL_OPEN`), invalid quantity/price,
  missing timestamps, exit-before-entry, or a missing instrument. A partial close is
  therefore not learned while the position is open.
* Crash semantics: workflow FAILED/DEAD_LETTERED is requeued by `queueTradeLearning`;
  individual FAILED stages re-run; COMPLETED stages are replayed from the ledger.

## 4. The Trade Experience Record (Layer A)

Built only from records that already exist: `PaperTrade`, `PaperOrder`, `TradePlan`,
`TradeEvent`, `TradeReview`, `CommitteeMessage`, `PriceBar` (with `purpose=RESEARCH`).

Four immutable blocks are persisted as JSON on `TradeExperience`:

1. **pre-trade** — decision-time snapshot: instrument, strategy/version, direction,
   regime, trend, ATR/ADX/RSI/MACD/VWAP, support/resistance, volume, breadth,
   relative strength, liquidity, volatility, options fields (explicitly `null` with a
   note when not applicable — never fabricated), hypothesis, setup, planned entry/stop/
   targets, holding plan, risk budget, expected costs, model predictions, agent
   recommendations, the deterministic risk verdict, and a flat `features` map.
2. **execution** — order type/validity, requested vs filled quantity, average fill,
   reference price + source, slippage, fees, rejections/cancellations, status history,
   stop modifications, and `PAPER_SIMULATOR` labelling.
3. **management** — initial/current stop, stop modification reasons, targets, partials,
   realized P&L, MAE/MFE, highest/lowest prices, holding duration, risk events and the
   trade timeline.
4. **outcome + labels** — exit, gross/net P&L, initial risk, realized R (against the
   **original planned risk**), MAE/MFE, planned-vs-actual, rule violations, process score,
   process quality, grade, quadrant, and ML labels.

**Point-in-time discipline:** indicators are computed from bars timestamped `<= entryAt`.
No bar after entry can enter the snapshot. Corrections are append-only
`TradeExperienceEvent(kind=CORRECTION)` rows; `preTradeJson` is never rewritten.
`buildExperienceRecord` is a pure read → byte-identical on replay.

## 5. Process vs outcome

`labels.ts` computes a process score from explicit, documented penalties (late entry,
widened stop, unplanned averaging, excessive slippage, discretionary exit, missing plan or
stop, …). Duplicate codes count once. `quadrantOf` combines process quality with the
financial outcome:

`GOOD_PROCESS_PROFIT · GOOD_PROCESS_LOSS · POOR_PROCESS_PROFIT · POOR_PROCESS_LOSS`

The reviewer (15 mandated questions) answers from recorded evidence only. Every answer
carries its evidence strings and a confidence; unavailable evidence is `UNKNOWN` with the
missing field named. The optional LLM writes a narrative over the same evidence and cannot
change a verdict or invent market data (`narrative_mode = DETERMINISTIC` in tests).

## 6. Memory (Layer A/C)

### Episodic
`TradeExperience` is queryable by strategy, symbol, regime, direction, setup, exit reason,
quadrant, R range, date and free text. Free text uses SQLite **FTS5**
(`trade_experience_fts`), indexed after each review; the durable row is authoritative and
every hit returns its `tradeId`. If FTS is unavailable the search falls back to `LIKE`.

### Semantic
`aggregateSemanticFindings` groups experiences by strategy×regime and setup×regime and emits
a finding only at `>= 5` observations. Each lesson stores source trade IDs, contradicting IDs,
evidence count, confidence, time range in the limitations, last validation and a
revalidation date. Confidence combines a Wilson lower bound, directional consistency and a
saturating sample factor — a 5-trade streak cannot look certain.

### Similar-trade retrieval before a decision
`evaluateDecision` calls `retrieveForDecision` **before** invoking the plan engine. It scores
comparable trades on declared weights:

| Criterion | Weight |
|---|---|
| strategy | 0.30 |
| setup | 0.20 |
| regime | 0.20 |
| direction | 0.10 |
| instrument | 0.10 |
| volatility (ATR%) | 0.05 |
| planned R:R | 0.05 |

Default minimum score 0.5. The result contains matched count, criteria, period, wins/losses,
win rate + Wilson lower bound, expectancy R, R distribution (P10/median/P90/ES), MAE/MFE
means, execution costs, `sample_sufficiency` (`NO_COMPARABLE_TRADES` / `INSUFFICIENT_SAMPLE` /
`LOW_SAMPLE` / `DESCRIPTIVE_ONLY`), limitations and example trade IDs. It is also written to
`LearningRetrievalLog` and attached to `TradePlan.evidenceJson.experience_context`.

**Account isolation:** retrieval is scoped to the deciding account's `accountKey`. One
account's experiences cannot inform another account's decision through this path.

## 7. Procedural memory (Layer C)

Eleven skills live in `trading-memory/<slug>/SKILL.md` and are seeded into
`TradingSkill` + `TradingSkillVersion(1)`. Each version stores purpose inputs, procedure,
risk conditions, evidence, limitations, validation status, source lesson IDs and change
summary.

Lifecycle: `DRAFT → VALIDATED` (owner activation) with rollback to any prior version.
Agent proposals require cited lesson or experiment evidence and always create a DRAFT.
Risk-related skills additionally require the `APPROVE` confirmation token. Activation
changes procedural knowledge only.

## 8. Controlled strategy improvement (Layer D)

`OBSERVE → IDENTIFY_PATTERN → FORM_HYPOTHESIS → DESIGN_EXPERIMENT → BACKTEST → VALIDATE
→ PAPER_TEST → COMPARE → ACCEPT_OR_REJECT`

* A hypothesis must cite supporting trade IDs; contradicting IDs are recorded.
* An experiment accepts exactly **one** declared variable per kind
  (`STRATEGY_FILTER`, `STOP_METHOD`, `EXIT_RULE`, `SIZING`); extra keys are refused.
* Rules are pre-declared (minimum candidate n, minimum improvement R, bootstrap CI, seed,
  ES tolerance); verdicts are `PASSED`, `REJECTED` or `INCONCLUSIVE`.
* Counterfactual stop/exit/sizing results are labelled `APPROXIMATE_SIMULATION` with
  limitations stated. `can_modify_strategy` is always `false`.
* A PASSED experiment may create a PROCEDURAL lesson; it cannot modify strategy code or
  risk policy. Paper validation and owner approval remain required.

## 9. Lesson lifecycle and conflict control

`PROPOSED → VERIFIED → ACTIVE → UNDER_REVIEW → STALE → ARCHIVED` (ARCHIVED may be explicitly
restored to PROPOSED).

* Automatic promotion stops at **VERIFIED** (research memory).
* **ACTIVE** requires the owner, `>= 10` observations and confidence `>= 0.25`.
* Opposite-polarity findings on the same scope+regime are both moved to **UNDER_REVIEW**,
  so contradictory procedures cannot be applied simultaneously.
* Revalidation expiry moves VERIFIED/ACTIVE to **STALE**; it is never silently treated as current.
* Text passes an injection filter (system/developer prefixes, "ignore previous instructions",
  risk/kill-switch bypass, live-trading enabling, SQL/script patterns). Lessons without
  source trade IDs are refused at write time.

## 10. Controlled training and model governance

Two distinct processes:

* **Immediate** (per trade): save experience, labels, memory, aggregates, review, dataset row,
  pattern flags, `trainingDue`. **No model is retrained.**
* **Controlled**: training only when declared thresholds are met
  (`>= 25` new observations or `>= 7` days elapsed, with `>= 30` usable rows by default).
  Chronological splits, purged walk-forward folds, leakage checks, seeded reproducibility.

Six research models: `OUTCOME`, `REGIME`, `SETUP_QUALITY`, `STOP_LOSS`, `EXIT`, `SIZING`.
A challenger is registered as `EXPERIMENTAL` or `VALIDATED` with its gate result and can
never become champion automatically. Promotion requires out-of-sample evidence, a gate
decision of `ELIGIBLE_FOR_REVIEW`, the owner actor and the `PROMOTE` token; rollback requires
the `ROLLBACK` token. Champion state is `PAPER_SHADOW` — a research reference, not a live
trading authority.

## 11. Agent integration

| Agent | Learning role | Cannot |
|---|---|---|
| Senior Trader | receives retrieval evidence in the decision payload | override risk gate |
| Quant Researcher | hypotheses, experiments | modify strategy code |
| ML Researcher | datasets, training, challenger evaluation | promote itself |
| Trade Learning Reviewer | 15-question review, lessons | invent evidence |
| Risk Manager | reviews proposals against deterministic policy | be overridden by learning |
| Skills Curator | drafts skill versions, detects duplicates | activate |
| Strategy Developer | isolated experiments | deploy to production |
| QA Agent | regression/acceptance evidence | bypass tests |
| Investment Director | receives learning and promotion evidence | change risk settings |

## 12. Data lineage and auditability

Every model row stores `datasetFingerprint`, `featureVersion`, metrics, evaluation (including
the full result and gate), training config and timestamps; every model event is appended to
`LearningModelEvent`. Datasets store fingerprint, row counts, window, feature names, labels,
split sizes and leakage checks. Experiences are immutable; corrections are append-only
events. `LearningRetrievalLog` records what history was consulted. Generation, promotion,
rollback, skill activation and lesson transitions write to `AuditLog`.

## 13. Scheduling

`startLearningScheduler()` (started from `instrumentation-node.ts`) runs:
60 s sweep; EOD learning summary; weekly semantic aggregation + skill curation; monthly
portfolio review + expiry; controlled training when due. Dedupe keys (`learn:eod:<day>`,
`learn:weekly:<ISO-week>`, `learn:monthly:<YYYY-MM>`) make ticks idempotent. All work is
asynchronous and failures are logged, never raised into order handling.

## 14. UI

**Learning Intelligence Center** (`src/components/alpha/learning.tsx`, nav group LEARNING)
has six tabs: Experience Overview, Learning Analytics, Memory Explorer, Model Laboratory,
Lessons & Skills, Learning Timeline. It reads only stored records; empty states state that
no experience exists rather than showing demo numbers.

## 15. Known limitations

* Only paper-trade experience exists while live trading is disabled; live-trade learning is
  implemented but unexercised by design.
* Regime, breadth and MAE/MFE depend on RESEARCH-gated daily bars; missing data is reported,
  not imputed. Intrabar path is not reconstructed.
* Counterfactual stop/exit/sizing experiments are approximate (no tick replay).
* The LLM narrative is optional; with `LLM_PROVIDER=none` reviews are deterministic.
* Statistical significance is not claimed at the default sample sizes; the promotion gate
  checks uncertainty, not proof.
