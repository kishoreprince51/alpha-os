# STRATEGY_VALIDATION_13_STAGE_MAPPING.md

Date: 2026-12-20
Rule: map to real Alpha OS code. Gaps are documented, not implemented in Phase 2A. A positive backtest return never advances a strategy. Live eligibility requires separate risk approval + explicit owner authorization.

| # | Stage | Existing component(s) | Evidence produced | Pass condition | Fail / rejection | Retry | Owner | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | Strategy Discovery | `src/lib/pipeline/research.ts` DISCOVER, `StrategyRegistry`, `data/strategies/catalog_inventory.json` | strategy + indicator counts, catalog entries | strategy found/registered | missing definition | manual | Research agent | EXISTS (partial) |
| 2 | Strategy Documentation | `StrategyRegistry.logicJson`, `src/lib/documentation/`, `docs/` | complete logic, parameters, instruments, entry/exit, sizing, constraints | all fields specified | incomplete spec | automatic fill template | Documentation agent | EXISTS (partial) |
| 3 | Indicator Validation | `IndicatorRegistry`, `engine/alpha/indicators.py`, `INDICATOR_VALIDATION_REPORT.md`, tests `test_indicators.py` | indicator test results | indicators verified | formula mismatch / missing | rerun tests | Research agent | EXISTS |
| 4 | Historical Data Verification | `PriceBar`, `MarketDataQualityReport`, `MarketDataQuarantine`, `src/lib/market-data/validation.ts`, provenance labels | data id, source, timestamps, integrity check | verified provenance and quality | stale/missing/unverified/mock-only | re-collect | Data engineer / Source verification | EXISTS |
| 5 | Backtesting | `engine/alpha/backtest.py`, `backtest_portfolio.py`, `src/lib/backtest/verdict.ts`, `BacktestRun` | trade list, metrics, cost schedule | deterministic run, no look-ahead | look-ahead/insufficient trades | rerun | Backtest engineer | EXISTS |
| 6 | Parameter Optimization | `engine/alpha/robustness.py` parameter sensitivity; no built-in grid/optuna optimizer (engine) | sensitivity dispersion | stable parameters | overfit tell | reduce grid | Quant | GAP: no full optimizer |
| 7 | Walk-forward Testing | `backtest.py` folds/train-test, `src/lib/learning/*` retraining | fold results | OOS consistency | instability | refit | Quant | EXISTS (partial: 1d/portfolio; no Nautilus run) |
| 8 | Out-of-sample Testing | `verdict.ts` (testNetReturnPct, stability delta, min trades) | verdict record | positive absolute return + positive expectancy + sample size | negative / unstable | rerun | Validation agent | EXISTS |
| 9 | Stress Testing | `engine/alpha/robustness.py` Monte Carlo/bootstrap, `regime.py`, market data tests | drawdown distribution, regime split | survives drawdown/stress thresholds | ruin probability high | adjust risk | Risk manager | EXISTS (partial: no full cost/slippage stress harness) |
| 10 | Paper Trading | `engine/alpha/paper.py`, `src/lib/paper.ts`, `paper-orders.ts`, `PaperAccount/Order/Position/Trade` | paper trade ledger | paper results consistent | mismatch with backtest | restart | Paper trading authority (Alpha OS) | EXISTS |
| 11 | Independent Risk Approval | `src/lib/risklib.ts`, `RiskConfig`, `RiskEvent`, approvals | approval record | risk manager approves | breach / missing evidence | re-review | Risk manager | EXISTS |
| 12 | Owner Authorization | `OwnerApproval` model, `src/app/api/governance/authorize-live/route.ts`, `Owner` | owner approval record | explicit owner action | denied | manual | Owner | EXISTS |
| 13 | Live Trading Eligibility | Live trading disabled by code (`LIVE_TRADING_ENABLED=false`, `ENABLE_LIVE_ORDER_EXECUTION=false`), broker adapters inert | live flag state | only after independent broker adapter tests + approvals | any bypass | n/a | Owner + Risk | EXISTS as blocked; no live adapter verified |

## Validation requirements coverage (must be assessed where applicable)
- Look-ahead bias: covered by `backtest.py` next-open execution and `test_quant_leakage.py`; keep.
- Survivorship bias: GAP — no explicit universe survivorship check documented.
- Data leakage: covered by `test_quant_leakage.py` and learning dataset checks; keep.
- Overfitting: `robustness.py` sensitivity + `verdict.ts` stability; partial.
- Walk-forward / OOS: present; full regime stress harness is a GAP.
- Brokerage/statutory charges: `paper.charges` date-aware; present.
- Slippage / liquidity / partial fills / rejected orders: present in `backtest.py` docstring and tests.
- Gaps and circuit limits: gap-through handling present; circuit-limit simulation GAP.
- Expiry/rollover, options Greeks, contract specs: `fno.py`, `india_market.py`, `test_greeks_validation.py` exist; options portfolio backtest not present (GAP).
- Drawdown/capital preservation: `robustness.py` and risk config; present.

## Proposed change (not implemented)
Build one `StrategyValidationPipeline` object with auditable pass/fail records and evidence links; reuse existing components; add missing stages (optimizer, survivorship/circuit limits, options portfolio) only after architecture decision.
