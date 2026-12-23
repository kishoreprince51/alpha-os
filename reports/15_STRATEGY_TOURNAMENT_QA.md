# 15 — CHAMPION/CHALLENGER AND STRATEGY TOURNAMENT QA (PHASE M)

**Verdict:** A tournament scaffold and the learning-experiment gate exist, but **no complete tournament was run**. No hypothesis was registered, no challenger was backtested against a champion on a fingerprinted dataset, and no promotion occurred.

## 1. Live evidence

```
GET /api/strategies → 200
- "Momentum 20d top-decile"   MOMENTUM  status PENDING  notes "Tournament scaffold."
- "RS-vs-NIFTY relative strength" …       status PENDING
- (third scaffold)                         status PENDING
GET /api/models → runs: []
GET /api/approvals → pending: [], recent: []
```

`GET /api/learning` shows zero experiments/models. The learning experiments module (`engine/alpha/learning/experiments.py`) implements `_verdict()` with bootstrap/robustness rules, and 65/65 learning assertions cover gating, rejection and rollback. Those are component tests, not a tournament.

## 2. Expected workflow vs actual

| Step | Implementation | Executed? |
|---|---|---|
| OBSERVE / IDENTIFY_PATTERN | learning extraction + memory | Unit only |
| HYPOTHESIZE / register | `LearningExperiment` model | No |
| Dataset fingerprint | implemented, reproducible | Unit PASS |
| DESIGN_EXPERIMENT / backtest | backtest API + experiment runner | No |
| VALIDATE (OOS/bootstrap) | experiment gate | Unit only |
| PAPER_TEST | paper OMS | No |
| COMPARE / ACCEPT_OR_REJECT | `_verdict` + owner approval | Unit only |
| PROMOTE / RETIRE | model/strategy registry | No |

## 3. Controls present

- Candidate comparison uses the same backtester/config (costs, risk, execution assumptions) when run through the same API.
- Dataset fingerprinting and purged chronological validation prevent obvious leakage/reuse.
- Promotion requires evidence plus owner approval; a strategy cannot promote itself (no autonomous promotion path found; approvals are owner-gated).
- Rollback events are modelled.

## 4. Defects

| ID | Severity | Finding |
|---|---|---|
| TRN-01 | **High** | No end-to-end tournament was executed; the capability is effectively unproven. |
| TRN-02 | Medium | `/api/strategies` exposes three `PENDING` scaffold rows as if they were strategies; the UI must label them as non-runnable. |
| TRN-03 | Medium | No paper-comparison stage exists between backtest validation and promotion in the observed API; the workflow jumps from experiment to owner approval. |
| TRN-04 | Low | No explicit multiple-testing/parameter-search budget is enforced in the tournament API (it exists in the ML experiment design). |

## 5. Classification

| Area | Status |
|---|---|
| Hypothesis/dataset/experiment models | PARTIAL |
| Backtest + validation gate | PASS (component) |
| Full tournament workflow | NOT_IMPLEMENTED / NOT_TESTED |
| Paper comparison | NOT_IMPLEMENTED |
| Promotion/rejection/retirement | PARTIAL (owner approval path) |
