# ML TRAINING REMEDIATION (defect L-04 / M-01)

## Baseline defect

The audit found `/api/models` empty, no model artifact and no training run.
A model registry or a `PENDING` scaffold is not an ML implementation.

## What was built

`engine/alpha/learning/train_artifact.py` — a reproducible training pipeline on
top of the existing `quant.make_features` / `make_labels` and `_models`
(LogisticRegression, RandomForest, GradientBoosting). It does **not** replace
the walk-forward evaluator; it adds the missing artifacts and lineage.

### Pipeline (each step executed, not documented-only)

`bars` → `DATASET FINGERPRINT` (SHA-256 over every OHLCV row + label params +
feature version) → `FEATURE ENGINEERING` (14 features) → `FORWARD LABELS`
(h ±deadband) → `PURGED CHRONOLOGICAL SPLIT` (purge = horizon rows, embargo = 2)
→ `TRAINING` → `OUT-OF-SAMPLE EVALUATION` → `ARTIFACT SAVE` (pickle + `.meta.json`)
→ `REGISTRY RECORD` (model_registry.ModelRegistry) → `CHAMPION/CHALLENGER`.

### Leakage controls

- **Chronological only** — `purged_chronological_split` never shuffles.
- **Purge** — training rows whose forward label overlaps the test window are cut (`train_end + horizon + embargo <= test_start`).
- **Embargo** — 2 extra bars dropped at the boundary.
- **Forward labels** — `make_labels` uses `close.shift(-horizon)`, and the last
  `horizon` rows (unknown future) are dropped before training.
- **Per-run fingerprint** — the dataset hash is stored with the artifact, so a
  result is reproducible from its record.

### Promotion is gated, never automatic

`ModelRegistry` enforces `EXPERIMENTAL → VALIDATED → PAPER_SHADOW → PAPER_ACTIVE`
with evidence requirements (`out_of_sample` metrics / an approver / paper
`net_pnl`). `compare_challenger()` returns a **recommendation** only; a
challenger must beat the incumbent by ≥ 0.02 OOS accuracy *and* have an adequate
sample, otherwise it is `REJECT_CHALLENGER`. Nothing writes to strategies or
risk policy.

## Executed evidence

Command: `python scripts/ml_train.py`

```
dataset      : SYNTHETIC (deterministic seed=20261206)
fingerprint  : d5e0f17461dff259…
rows         : 824 (train 576 / test 241, purge 5, embargo 2)
trained      : alpha-logreg-5d@2026.12.6212629 OOS acc 0.5021 (baseline 0.5625)
               artifact artifacts\models\alpha-logreg-5d@2026.12.6212629.pkl
trained      : alpha-gbm-5d@2026.12.6212629   OOS acc 0.5353 (baseline 0.5625)
approval     : champion alpha-gbm-5d promoted VALIDATED → PAPER_SHADOW (approver OWNER)
challenger   : LOGREG -> REJECT_CHALLENGER (0.5021 does not beat 0.5353 by 0.02, delta -0.0332)
rollback     : ok — rolled_back_to 2026.12.6212629, artifact loads
```

This proves: a dataset snapshot + fingerprint exists; training executed; a real
artifact was written to disk and re-loaded; the model is retrievable from the
registry; a champion was approved through the evidence gates; a challenger was
compared and **rejected**; rollback verified the target artifact.

## Honest limitations

- The demonstrated metrics are on **SYNTHETIC** data and are **below the
  majority-class baseline** (0.5353 vs 0.5625). That is reported, not hidden:
  a working pipeline does not imply predictive skill, and synthetic training
  does **not** demonstrate trading alpha.
- Real-data training requires ≥ 400 daily bars for a symbol. The shipped
  `db/custom.db` has no bars; the seeded MOCK dataset (21,500 bars) can be used
  via `--symbol` against an isolated copy.
- No drift monitor is trained because no model is in `PAPER_ACTIVE` yet.
- Feature store is recomputed per run (no cached offline store).

## Reproduce

```
python scripts/ml_train.py                        # synthetic (deterministic)
python scripts/ml_train.py --symbol RELIANCE --db <isolated>.db --json
```

Artifacts: `artifacts/models/*.pkl`, `artifacts/models/*.meta.json`,
`artifacts/models/registry.json`, summary `artifacts/models/last_training.json`.
