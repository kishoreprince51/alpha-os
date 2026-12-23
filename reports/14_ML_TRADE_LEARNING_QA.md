# 14 — MACHINE LEARNING FROM EVERY TRADE (PHASE L)

**Verdict:** The *governance* around ML (dataset labels, walk-forward, promotion gates, rollback, champion preservation) is implemented and tested. **No model was trained on trade outcomes in this audit**, no challenger was compared, and no performance improvement can be claimed.

## 1. Evidence actually obtained

| Item | Result |
|---|---|
| `GET /api/models` | **200**, `runs: []`, note “Model metrics are out-of-sample walk-forward results. NO_EDGE is reported honestly.” |
| Learning dataset/label tests | PASS (`test:learning` 65/65 — deterministic labels, fingerprint reproducibility, rebuild byte-identical) |
| ML gate/promotion/rollback | PASS (unit; included in 65) |
| Python learning module tests | 19 tests passed in the 453-test suite |
| Walk-forward/purge/embargo | PASS (`test_quant_leakage.py`) |
| Real training job | **NOT_RUN** — no dataset (0 closed trades) |

## 2. Model families present in source

- Trade outcome / R-multiple / MAE / MFE / stop-hit / target-hit / holding-time labels are defined in `engine/alpha/learning`.
- Regime classification (bull/bear/range, volatility expansion/contraction) exists in `market_regime.py`.
- Setup-quality and stop/exit research live in the learning labs and experiments module.
- Position sizing remains bounded by the deterministic risk engine; an ML output cannot set size directly.
- Champion/challenger promotion is gated by minimum sample and OOS metrics, with rollback events (`LearningModelEvent`).

## 3. Critical distinction — experience vs retraining

The code follows the required rule: **every trade updates experience; not every trade retrains**. Training requires a dataset snapshot with minimum rows, chronological split and validation; promotion requires a challenger to beat the champion under the configured gate. Unit tests verify a challenger is rejected without sufficient evidence and that rollback restores the champion.

However, with zero closed trades, none of this has run on real data. A “trained model” claim would be unsupported.

## 4. Gaps and defects

| ID | Severity | Finding |
|---|---|---|
| ML-01 | **High** | No model has been trained or evaluated on actual trade outcomes; ML performance is entirely unverified. |
| ML-02 | Medium | No drift monitoring or scheduled retrain was observed running (the learning scheduler runs, but there is no model to monitor). |
| ML-03 | Medium | Model registry UI/API returns empty; promotion/rollback are only test fixtures. |
| ML-04 | Low | Multiple-testing control is described in the experiments design; its statistical power is untestable without a dataset. |

## 5. Classification

| Area | Status |
|---|---|
| Deterministic labels / dataset build | PASS |
| Purged walk-forward / no leakage | PASS |
| Champion/challenger gate + rollback | PASS (unit) |
| Actual training on trade outcomes | NOT_TESTED |
| Model-driven trading improvement | NOT_IMPLEMENTED / no evidence |
| Drift monitoring | NOT_TESTED |
