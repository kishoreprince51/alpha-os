# ML Research Coverage — QuantDinger Resources

Audit date: 2026-12-18.

## 1. Current state

- QuantDinger strategies linked to the Alpha OS ML research pipeline: **0 / 205**.
- QuantDinger indicators linked as ML features: **0 / 444**.
- Alpha OS ML code exists (`engine/alpha/learning/`, `engine/alpha/model_registry.py`, `src/lib/learning/`, `/api/models`, `/api/learning`, skills `ml-strategy-research`, `strategy-meta-labeling`, `financial-feature-engineering`, `walk-forward-and-purged-validation`), but no QD strategy or indicator is registered as a model input or strategy hypothesis.

## 2. Strategy family distribution (candidate grouping for future ML experiments)

| Family | Count |
|---|---:|
| trend | 88 |
| momentum | 24 |
| breakout | 20 |
| mean_reversion | 14 |
| reversal | 9 |
| price_action | 8 |
| scalping | 6 |
| pattern | 5 |
| channel | 5 |
| liquidity | 5 |
| retracement | 4 |
| swing | 2 |
| composite | 2 |
| oscillator | 2 |
| volume_trend | 1 |
| support_resistance | 1 |
| trailing_trend | 1 |
| adaptive_trend | 1 |
| ichimoku | 1 |
| volume_momentum | 1 |
| volatility | 1 |
| regime | 1 |
| pullback | 1 |
| risk_managed | 1 |
| machine_learning | 1 |

## 3. Model and method availability on this machine

| Method | Dependency status | QD-trained models |
|---|---|---|
| sklearn (missing) | missing | 0 |
| xgboost (missing) | missing | 0 |
| lightgbm (missing) | missing | 0 |
| catboost (missing) | missing | 0 |
| hmmlearn (missing) | missing | 0 |
| statsmodels (missing) | missing | 0 |

Note: the table above checks the top-level modules `sklearn`, `xgboost`, `lightgbm`, `catboost`, `hmmlearn`, `statsmodels`. sklearn version present per environment baseline (1.9.1), xgboost 3.2.0.

## 4. Required methodology (not yet executed)

- Chronological train/test splits, walk-forward validation, purging and embargo, point-in-time features.
- Realistic Indian trading costs; blind holdout; model versioning; drift monitoring.
- ML may rank/filter/evaluate signals only; it must not bypass the deterministic risk engine (`engine/alpha/risk.py`).
- No future information; no overfitting all 205 strategies / 444 indicators to one period.

## 5. Queue readiness

- Strategy library index for future research: `data/quantdinger/strategy_library_index.json` (205 records).
- Indicator library index: `data/quantdinger/indicator_library_index.json` (444 records).
- Integration queue: `QUANTDINGER_INTEGRATION_QUEUE.csv` (rows: 649).
- First real ML step requires validated signal outputs (backtested strategies) and point-in-time Indian data; none exist yet.
