# Learning Model Registry

## 1. Storage

`LearningModel` is the source of truth for every trained version:

| Field | Purpose |
|---|---|
| `modelId`, `version` (unique pair) | identity: `OUTCOME`, `REGIME`, `SETUP_QUALITY`, `STOP_LOSS`, `EXIT`, `SIZING` |
| `state` | `EXPERIMENTAL` · `VALIDATED` · `PAPER_SHADOW` · `PAPER_ACTIVE` · `RETIRED` |
| `isChampion` | at most one per `modelId` (enforced by transactional promotion) |
| `datasetFingerprint`, `featureVersion` | lineage to the exact dataset |
| `trainingConfigJson` | seed, folds, purge days, min rows, trigger |
| `metricsJson` | primary metrics used by the gate |
| `evaluationJson` | out-of-sample flag, full engine result, gate checks/reasons, dataset split sizes, registering actor |
| `trainedAt`, `promotedAt`, `notes` | chronology and human-readable provenance |

`LearningModelEvent` is append-only: `REGISTERED`, `VALIDATED`, `PROMOTED`, `ROLLED_BACK`,
`DRIFT_DETECTED`, `DRIFT_WATCH`.

`LearningDataset` stores fingerprint, version, feature version, rows, window, label list,
feature names, leakage checks and train/validation/test counts.

## 2. State policy

* Training always registers a new version with `isChampion = false`.
* `VALIDATED` means out-of-sample evidence was recorded. It does **not** mean promoted.
* `PAPER_SHADOW` is set only by owner promotion; it is a research reference, not a live
  trading authority. Nothing in the application routes orders through a model.
* `PAPER_ACTIVE`/`RETIRED` are registry vocabulary; this build never sets `PAPER_ACTIVE`
  because live capital remains disabled.
* Automated promotion does not exist (`automaticPromotion: false` is returned by the API).

## 3. Promotion procedure

```
train → gate → owner review → promoteModel(modelId, version, OWNER_WEB, "PROMOTE")
```

Refusals (all verified in tests):

| Condition | Error |
|---|---|
| actor is an agent | `HUMAN_APPROVAL_REQUIRED` |
| token missing/wrong | `CONFIRMATION_REQUIRED` |
| no out-of-sample evidence | `NOT_VALIDATED` |
| gate rejected or absent | `GATE_REJECTED` / `NO_GATE_EVIDENCE` |
| version missing | `MODEL_NOT_FOUND` |

A successful promotion demotes the previous champion and marks the new version
`PAPER_SHADOW`, writes a `PROMOTED` event and an audit row, and returns a note stating that
live trading and risk policy were untouched.

## 4. Rollback procedure

```
rollbackModel(modelId, OWNER_WEB, "ROLLBACK")
```

Selects the most recent previously promoted, non-current version (via the Python
`learning.rollback_target` rule when no local candidate exists), restores it as
`PAPER_SHADOW` champion, writes `ROLLED_BACK` and audits the transition. Agent and tokenless
attempts are refused.

## 5. Champion/challenger gate

Criteria are pre-declared in `engine/alpha/learning/registry.py`: out-of-sample evidence,
primary metric (AUC) with a 0.02 margin over the champion, calibration tolerance 0.02,
fold-dispersion tolerance 0.05, minimum 30 out-of-sample rows, expected-shortfall tolerance
0.10 R, human approval always required. Failed checks are stored verbatim, so a rejection is
explainable without re-running anything.

## 6. Drift

`driftCheck(modelId)` compares recent windows with the champion's reference and records
`DRIFT`/`WATCH` events. It never swaps or retrains a model. The action string states that the
champion stays until a validated challenger passes the gate.

## 7. Dataset registry

Every dataset is persisted with its fingerprint before any model references it. The
`LearningDataset` row is idempotent by fingerprint (`upsert` with empty update), so a retried
build cannot create conflicting lineage. Models reference the fingerprint; experiences are
tagged with `datasetVersion` on first inclusion.

## 8. API and UI

* `GET /api/learning` — bundle including champion map, all versions, gate decisions, events and
  training status.
* `POST /api/learning` actions — `train`, `promote_model`, `rollback_model`, `drift`.
* **Model Laboratory** tab — champion cards, version table (state, AUC, calibration, OOS rows,
  gate, trained time), drift and rollback controls, promotion button enabled only for
  `ELIGIBLE_FOR_REVIEW` versions.

## 9. Current registry state

The repository ships with **no promoted model** in the production database. Models appear only
after genuine experiences reach the training threshold and a controlled run executes. The test
database (discarded) promotes a fixture model solely to verify the gate/promotion/rollback
mechanics.

## 10. Audit questions this registry can answer

* Which model version made a prediction? → `modelId@version` in `metricsJson`/registry.
* Which data trained it? → `datasetFingerprint` → `LearningDataset` row (window, rows, features,
  leakage checks).
* Was it validated out of sample? → `evaluationJson.out_of_sample` and gate checks.
* Who promoted it, and when? → `LearningModelEvent(PROMOTED)` + `AuditLog`.
* What did it replace? → `ROLLED_BACK` payload and previous champion history.
