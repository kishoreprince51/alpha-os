# ML Training and Validation

**Scope:** Layer B research models trained only from immutable paper-trade experiences.
No model can place, size, stop or authorize a trade.

## 1. Two processes, deliberately separate

| | Immediate learning | Controlled training |
|---|---|---|
| Trigger | every reconciled trade | thresholds + scheduler/owner action |
| Updates | experience, labels, FTS, aggregates, review, dataset row, `trainingDue` | dataset snapshot, trained versions, gate evidence |
| Retrains production? | **No** | Yes, but never promotes |
| Code | `pipeline.ts` | `ml.ts` + `engine/alpha/learning` |

This prevents a single trade — however unusual — from changing the production model.

## 2. Dataset construction

`learning.dataset` builds from `TradeExperience` rows:

* **Allowlist features only** (`ENTRY_FEATURES`): ATR%, ADX, RSI, MACD histogram,
  VWAP distance, volume ratio, breadth, relative strength, spread, log ADV, volatility,
  IV/OI (when genuinely present), planned R:R, risk fraction, stop distance in ATR,
  entry vs plan, planned holding, regime, setup, strategy, direction.
* **Leakage guard:** any forbidden outcome key (`net_pnl`, `r_multiple`, `mae`, `mfe`,
  `exit_reason`, `holding_hours`, `quadrant`, …) inside a row's `features` rejects that
  row (`FEATURE_LEAKAGE`); the build reports the rejections instead of training on them.
* **Chronological split** by entry time: 60% train / 20% validation / 20% test, never shuffled.
* **Purged walk-forward folds:** each fold's cut is a date; training rows must have closed at
  least `purge_days` (default 5) before the cut, so a holding window cannot overlap the
  evaluated period. Insufficient dated rows produce `INSUFFICIENT_FOLDS`.
* **Snapshot freshness flags:** `NO_SNAPSHOT_TIMESTAMP`, `SNAPSHOT_AFTER_ENTRY`,
  `SNAPSHOT_STALE_OVER_24H` are recorded per row and summarised; `SNAPSHOT_AFTER_ENTRY > 0`
  raises a warning.
* **Fingerprint:** SHA-256 over canonicalised rows + schema + feature version. A rebuild on
  identical data yields the same fingerprint; every model stores it.
* **Minimum rows:** 30 by default (`LEARNING_MIN_ROWS`); below it the dataset is marked
  `insufficient_data` and **no model may be trained**.

Labels: `net_positive`, `r_multiple`, `mae`, `mfe`, `target_before_stop`, `holding_hours`.
R is always net of costs and measured against the original planned risk.

## 3. Models

| ID | Type | Target(s) | Notes |
|---|---|---|---|
| OUTCOME | classifier + regressors | P(net > 0), R, MAE, MFE, holding hours | logistic/GBM with calibration; per-label support check |
| REGIME | classifier | regime label | needs ≥2 regimes; context features |
| SETUP_QUALITY | classifier | net-positive | excludes strategy identity, planned R:R and risk fraction |
| STOP_LOSS | classifier + distributions | target-before-stop, MAE/MFE | research only; cannot widen a stop |
| EXIT | descriptive comparison | fixed/partial/trailing/time | labelled descriptive, no OOS claim |
| SIZING | descriptive comparison | risk-fraction interaction | descriptive; engine still sizes every order |

Small samples return `INSUFFICIENT_DATA` with the counts, rather than a number. Class imbalance
or single-class labels also return `INSUFFICIENT_DATA`.

## 4. Validation methodology

* **Out-of-sample only:** metrics come from walk-forward folds (or a chronological holdout when
  folds cannot be formed). `out_of_sample` is set only when an OOS evaluation actually ran.
* **Walk-forward:** for each cut, train on rows before the cut minus the purge gap, test on rows
  at/after the cut; fold metrics and row counts are persisted.
* **Metrics:** AUC, Brier, accuracy, expected calibration error, fold dispersion (`auc_std`),
  sample size. Regression labels report MAE/RMSE/R². Outcome expectancy, expected shortfall and
  a bootstrap CI are reported alongside — they are not equated with classifier quality.
* **Reproducibility:** fixed seed (default 42), deterministic splits, deterministic feature
  coding fitted on the training window, no shuffling, no random sampling in evaluation.
* **Uncertainty discipline:** promotion requires `n_out_of_sample >= 30` in the gate; the report
  does not describe a 40-row fixture as statistically significant.

## 5. Champion/challenger gate

Pre-declared criteria (all must pass):

1. challenger has out-of-sample evidence;
2. primary metric (AUC) present;
3. when a champion exists: challenger beats it by `>= 0.02`;
4. calibration error not worse by `> 0.02`;
5. fold dispersion not worse by `> 0.05`;
6. out-of-sample rows `>= 30`;
7. expected shortfall not worse by `> 0.10 R`;
8. human approval always required.

First candidate (no champion) can be `ELIGIBLE_FOR_REVIEW` if 1–2 hold. Any failure yields
`REJECT` with the exact failed checks stored in `evaluationJson.gate`.

**Promotion is manual:** `promoteModel(modelId, version, actor, token)` requires
`OWNER_WEB`/`OWNER_TELEGRAM` and token `PROMOTE`, plus gate `ELIGIBLE_FOR_REVIEW`. It sets
`isChampion` and `PAPER_SHADOW`; it cannot change live trading or risk configuration.
**Rollback** requires the owner and token `ROLLBACK`, restores the most recent previously
promoted version and is audited. A second training run leaves the champion untouched.

## 6. Drift

`driftCheck(modelId)` compares recent feature windows and metric behaviour with the champion's
reference; Population Stability Index is used for numeric features where both windows exist.
`DRIFT`/`WATCH` appends a `LearningModelEvent`. No automatic action is taken: the champion
stays until a validated challenger passes the gate.

## 7. Observed validation evidence

See `reports/LEARNING_PIPELINE_QA.md` for the executed suite. In the isolated test database the
suite builds a 44-row synthetic fixture solely to exercise the lifecycle; it verifies that
training registers versions with OOS evidence, that no champion appears automatically, that the
gate/owner/token path promotes one `PAPER_SHADOW` champion, that a later run does not replace it,
and that rollback restores the previous promoted version.

**These fixture results are not a claim of predictive edge.** Real performance can only be
assessed after a sufficient number of genuine paper trades accrue; until then the system reports
`INSUFFICIENT_DATA` / low-sample limitations and refuses promotion without a gate.

## 8. Honest limitations

* 44 synthetic rows cannot establish a real edge; AUC and calibration on such a sample are
  unstable and are treated as lifecycle evidence only.
* Purged folds use whole-day cuts and do not reconstruct intrabar paths.
* No embeddings are used: retrieval is criterion-based with declared weights. Embeddings would
  add unverifiable similarity unless source trade IDs remain attached, so they were not adopted.
* Execution costs in counterfactual experiments are the recorded costs unless a rule explicitly
  re-prices them; this is stated on every experiment result.
* Online/incremental learning, contextual bandits and offline RL were **not** enabled. They
  require a validated simulator and would add uncontrolled exploration; the current design keeps
  training offline and versioned.
