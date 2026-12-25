# Phoenix vs Alpha — Capability Audit

Date: 2026-12-25
Scope: the four capability areas named in the Phoenix capability brief (Scanner, F&O Intelligence, Strategy & Backtesting, Market Intelligence) plus pipeline integration.

## Method and an honest boundary

- **Phoenix Screener source was not inspected.** No Phoenix repository, screenshot set or licensed dataset was provided, and the brief forbids copying proprietary Phoenix code, assets or databases. The comparison is therefore made against the *capability categories listed in the brief* (A1–A4, B1–B5, C1–C5, D1–D5) and against the state of Alpha OS's actual source code.
- Every Alpha OS row below was checked against code, not README claims. Files examined include `engine/alpha/*.py`, `engine/cli.py`, `src/app/api/**`, `src/lib/**`, `src/components/alpha/**`, `prisma/schema.prisma`, `scripts/db_migrate.ts` and the existing docs under `docs/`.
- Classifications used: `VERIFIED`, `PARTIALLY IMPLEMENTED`, `DOCUMENTATION ONLY`, `SCAFFOLDED`, `MISSING`, `BROKEN`, `BLOCKED BY DATA SOURCE`.
- Final statuses used: `VERIFIED`, `IMPLEMENTED`, `PARTIALLY IMPLEMENTED`, `BLOCKED`, `NOT IMPLEMENTED`.

## Audit matrix — before vs after

### Module A — Advanced Market Scanner

| Capability | Before | After | Evidence |
|---|---|---|---|
| A1 Reusable indicator set | `PARTIALLY IMPLEMENTED` — `alpha/indicators.py` has SMA, EMA, RSI, MACD, Bollinger, ATR, ADX, VWAP, Supertrend, swing levels, candle pattern, snapshot, MTF confluence; no rule-level parameter binding | `VERIFIED` (implemented scope) — `alpha/scanner_rules.py` binds 16 indicator names with configurable params to the existing `alpha/indicators.py` functions and OHLCV series | `engine/alpha/scanner_rules.py::_series`, tests `test_scanner_rules_nested_and_or_ranks_and_explains`, `test_scanner_presets_are_valid` |
| A1 Multi-timeframe | `MISSING` for scanner rules (`multi_timeframe_confluence` exists for snapshots only) | `IMPLEMENTED` — `TIMEFRAME` condition resamples daily OHLCV to weekly/monthly (no future bars, last closed period only) | `_resample`, test `test_scanner_rules_multi_timeframe_and_determinism` |
| A2 Nested AND/OR builder | `MISSING` — scanner is a fixed composite score | `IMPLEMENTED` — visual builder with nested groups (depth ≤ 5), leaf types INDICATOR / PRICE / VOLUME / RELATIVE_STRENGTH / TIMEFRAME, value-vs-indicator comparisons, CROSS operators | `src/components/alpha/scanner.tsx`, `validate_ruleset` |
| A2 Universe filtering (NSE/BSE, sector) | `PARTIALLY` — scanner scores all active instruments | `IMPLEMENTED` — exchange, sector, limit filters; note: local seed contains NSE instruments only (see limitation) | `src/lib/scanner/runner.ts::loadUniverse` |
| A2 Save / edit / clone / version | `MISSING` | `IMPLEMENTED` — additive `ScanDefinition` table; save, clone, newVersion (parentId chain), schedule toggle, delete | `src/app/api/scan/definitions/route.ts`, migration `ScanDefinition` |
| A2 Reusable templates | `MISSING` | `IMPLEMENTED` — 4 presets from engine (`MOMENTUM_BREAKOUT`, `OVERSOLD_REVERSAL`, `VOLUME_ABOVE_50DMA`, `RS_LEADERS`) | `PRESETS`, `scan.presets` CLI command |
| A3 On-demand execution | `VERIFIED` (existing composite scan) | `VERIFIED` — existing `/api/scan` and UI tab kept; new rule scan endpoint `/api/scan/run` | `src/app/api/scan/run/route.ts` |
| A3 Scheduled + background execution | `MISSING` | `IMPLEMENTED` — process-global scheduler (60 s tick, 5–1440 min cadence, disabled definitions are no-ops), started in `instrumentation-node.ts` | `src/lib/scanner/scheduler.ts` |
| A3 Persistence + duplicate suppression | `PARTIALLY` — `ScanRun` persisted; no signals | `IMPLEMENTED` — `ScanRun` + `ScanSignal` with unique `signalKey = scanId:symbol:IST-day` | `runner.ts`, migration `ScanSignal_signalKey_key` |
| A3 Alerts / Telegram | `MISSING` for rule scans | `IMPLEMENTED` — opt-in notify or scheduled definitions call existing `sendTelegram`; no-op when unconfigured; `alerted` flag set only when status SENT | `runner.ts` alert block |
| A3 Execution/performance logs | `PARTIALLY` — ScanRun duration/status | `VERIFIED` — ScanRun duration, universe size, params, results JSON, audit log `SCAN_RULE_RUN` | `runner.ts` |
| A4 Transparent ranking | `VERIFIED` — existing composite `alpha/scanner.py::score_symbol` with published weights; reused, no second model | `VERIFIED` | `run_rules` calls `score_symbol`, test `test_rule_scanner_ranking_reuses_composite` |
| A4 Why-qualified evidence | `MISSING` | `IMPLEMENTED` — flattened per-condition evidence (actual, operator, threshold, pass/fail, timeframe, detail) stored in `ScanSignal.evidenceJson` and shown as chips | `_flatten_evidence`, scanner result table |
| A4 Data freshness and source | `PARTIALLY` — scan UI shows run time via MockBadge only | `IMPLEMENTED` — per-result `last_ts`, `data_points`, `data_source` (from bar `source`) | `run_rules` result fields |
| A4 Historical signal performance | `MISSING` | `NOT IMPLEMENTED` — signals are stored with timestamps, but forward-return tracking/hit-rate analytics are not built | documented in IMPLEMENTATION_STATUS |
| 130+ indicators claim | Not claimed | Not claimed — 16 indicator names are supported in rules; only functions verified in `alpha/indicators.py` are used | this document |

### Module B — F&O Intelligence Centre

| Capability | Before | After | Evidence |
|---|---|---|---|
| B1 Chain with expiry selection, OI, ΔOI, volume, IV, bid/ask | `PARTIALLY` — `/api/fno` returned one synthetic chain; frontend had no table or expiry selector | `IMPLEMENTED` — expiry list + `?expiry=`, full strike-wise CE/PE table; chain remains SIMULATED and is labelled so | `src/app/api/fno/route.ts`, `fno-research.tsx` |
| B1 Data timestamp & source status | `PARTIALLY` — `label: "MOCK"` and note | `IMPLEMENTED` — `label: "SIMULATED"`, `dataSourceClass`, `source`, notice shown | `/api/fno` GET |
| B2 Greeks (delta, gamma, theta, vega, rho) | `PARTIALLY` — `fno.bs_greeks` returns price/delta/gamma/vega/theta/rho (Black-Scholes); portfolio greeks existed | `VERIFIED` (existing method) — documented as European Black-Scholes, r = 6.5% default, no dividend yield, T from DTE/365; display now shows portfolio greeks for any template | `engine/alpha/fno.py`, `fno_strategy.portfolio_greeks` |
| B2 IV calculations | `PARTIALLY` — per-contract IV from mock generator; `fno.iv_stats` existed | `IMPLEMENTED` — ATM IV, skew, IV rank/percentile where ≥60-day history exists; otherwise honestly UNAVAILABLE | `iv_analytics` |
| B3 PCR | `VERIFIED` — `chain_metrics` | `VERIFIED` | existing |
| B3 Max pain | `MISSING` | `IMPLEMENTED` — `fno.max_pain` minimises total writer payout from chain OI, labelled `DERIVED_FROM_CHAIN_OI` | `fno.py::max_pain`, test `test_max_pain_picks_minimum_payout_strike` |
| B3 OI buildup (long/short buildup, covering, unwinding) | `MISSING` | `IMPLEMENTED` — `fno.oi_buildup` classifies each contract from OI and price direction; UNKNOWN when prior data missing; mock generator now emits deterministic `ltp_prev` | `fno.py::oi_buildup`, `mockgen.py`, test `test_oi_buildup_classifies_all_four_states_and_unknown` |
| B3 Expiry-wise analysis | `PARTIALLY` — chain is single-expiry | `IMPLEMENTED` in the supported sense: expiry parameter filters the chain and all metrics recompute on the selected expiry. The mock generator produces one expiry per symbol, so multi-expiry comparison is not available (BLOCKED BY DATA SOURCE) | `/api/fno` GET |
| B4 Strategy laboratory: long call/put, covered call, protective put, bull call spread, bear put spread, iron condor, straddle, strangle, butterfly | `PARTIALLY` — templates LONG_CALL … IRON_CONDOR existed; STRADDLE, STRANGLE, BUTTERFLY added; frontend had no template lab | `IMPLEMENTED` — 10 templates with payoff/max profit/max loss/breakevens (whole-portfolio payoff engine), portfolio greeks, approximate margin, expiry risk, spot-shock scenarios, payoff SVG | `fno_strategy.py`, `fno-research.tsx`, test `test_fno_strategy_catalogue_supports_required_structures_and_scenarios` |
| B4 Margin estimate | `PARTIALLY` — approximation existed in engine, hidden from UI | `IMPLEMENTED` — displayed with mandatory approximation warning; real SPAN is NOT IMPLEMENTED (needs exchange scenario files) | `margin_estimate`, UI |
| B5 Never fabricate live chain | `VERIFIED` for existing mock (labelled MOCK) | `VERIFIED` — chain labelled SIMULATED everywhere; no live source substituted | `/api/fno`, `fno-research.tsx` |
| IV percentile/rank | `MISSING` history | `BLOCKED BY DATA SOURCE` — no ATM IV history store; engine returns unavailable | `iv_analytics` |

### Module C — Strategy & Backtesting Laboratory

| Capability | Before | After | Evidence |
|---|---|---|---|
| C1 Strategy library / version / metadata / execution history | `PARTIALLY` — `StrategyRegistry`, `StrategyRecord`, strategy validation docs; registry DB-backed | unchanged, `PARTIALLY` — the new Backtest Lab shows run history and best stored OOS run per strategy from existing `BacktestRun`; full strategy CRUD UI was not added | `/api/strategies`, `/api/backtest` |
| C2 Historical OHLCV backtest, timeframe, NSE instruments | `VERIFIED` — `/api/backtest` + `backtest.run` on daily local bars; needs ≥80 bars | `VERIFIED` | `src/app/api/backtest/route.ts` |
| C2 BSE instruments | `BLOCKED BY DATA SOURCE` — local instrument master has NSE only | `BLOCKED BY DATA SOURCE` | `db` check: 40 EQ all `NSE` |
| C2 Brokerage, STT, exchange, GST, stamp, slippage | `VERIFIED` — `paper.charges` date-aware schedule called by backtest | `VERIFIED` | `backtest.py` lines using `paper.charges` |
| C2 F&O backtests, lot size, expiry | `NOT IMPLEMENTED` — backtest covers equity daily bars; the F&O lab evaluates at-expiry payoff/scenarios, not historical option backtests | `NOT IMPLEMENTED` | documented |
| C3 Train/test separation, OOS folds, walk-forward | `VERIFIED` — engine train/test split + folds; `StrategyValidation` dashboard in Pipeline Center | `VERIFIED` | `/api/backtest`, `backtest.py` |
| C3 Monte Carlo, parameter sensitivity | `NOT IMPLEMENTED` in backtest endpoint | `NOT IMPLEMENTED` | — |
| C3 Bias prevention | `VERIFIED` docs/tests in existing backtest (next-bar execution, chronological split) | `VERIFIED` | existing tests `test_backtest.py` |
| C4 Metrics: CAGR, net profit, win rate, profit factor, Sharpe, max DD, avg win/loss, expectancy, recovery factor, exposure, Sortino | `PARTIALLY` — core metrics existed; added `net_profit_rs`, `cagr_pct`, `recovery_factor`, `exposure_pct`, `metrics_note` in `_metrics` and added sortino/expectancy/avg win/loss/cagr/net profit/recovery/exposure to train/test and fold summaries | `VERIFIED` (computed in engine) | `backtest.py`, test `test_backtest_reports_extended_metrics` |
| C4 Insufficient sample sizes | `VERIFIED` — engine rejects `<80` bars with `INSUFFICIENT_DATA` and notes dropped bars | `VERIFIED` | `/api/backtest` |
| C5 Promotion pipeline stages with evidence | `PARTIALLY` — `strategy_validation` engine + dashboard and `ApprovalCentre` exist in the repo; Backtest Lab UI previously claimed "NOT STARTED" | `VERIFIED` (existing controls unchanged) + `IMPLEMENTED` (UI now states stages and links to existing Strategy Validation; no auto-promotion) | `src/components/validation/strategy-validation-dashboard.tsx`, `backtest-lab.tsx` |
| Frontend Backtesting Lab | `SCAFFOLDED` — placeholder page in `intelligence.tsx` | `IMPLEMENTED` — functional lab using `/api/backtest` | `src/components/alpha/backtest-lab.tsx` |

### Module D — Market Intelligence Centre

| Capability | Before | After | Evidence |
|---|---|---|---|
| D1 Index overview (NIFTY, BANKNIFTY, SENSEX, sector indices) | `PARTIALLY` — `/api/regime` exists; no unified overview. Local store has NIFTY50, BANKNIFTY, INDIAVIX; SENSEX and sector indices are absent | `PARTIALLY IMPLEMENTED` — index cards render every index present in the local store with 5d/20d/60d returns, trend, last bar; SENSEX/sector indices are `BLOCKED BY DATA SOURCE` | `market_intel.py`, migration/DB check |
| D1 Breadth, advances/declines, highs/lows, volume participation, volatility regime | `PARTIALLY` — `alpha/breadth.py` existed; no highs/lows or volume stats; no unified view | `IMPLEMENTED` — reuses `compute_breadth`; adds highs/lows (52w and 20d) and volume participation in `market_intel.py` | tests `test_market_intelligence_payload` |
| D2 Heatmaps, sector rotation, RS, trend classification | `MISSING` | `IMPLEMENTED` — sector heatmap table (colour-scaled), leaders/laggards, RS vs index, advance ratio, `% above 20-SMA`; index trend labels from existing regime helpers | `market-intelligence.tsx`, `_sector_stats` |
| D3 FII/DII/institutional flows | `MISSING` | `BLOCKED BY DATA SOURCE` — block reports `available: false` with reason and `source: NONE`; UI shows an explicit unavailable notice, no fabricated values | `build_intelligence::institutional_activity` |
| D4 Regime engine with inputs, methodology, confidence, historical validation, timestamp, explanation | `PARTIALLY` — `alpha/regime.py::classify` returned regime + reasons; no confidence/methodology/validation in one block | `IMPLEMENTED` — wrapper adds heuristic confidence (EMA50/EMA200 separation, trend clarity, VIX presence; not a probability), methodology rules, as_of/computed_at, in-sample 5-bar descriptive validation | `_regime_block`, test `test_market_intelligence_sections_and_regime_metadata` |
| D5 Automated reports: pre-market, intraday, post-market, weekly, sector rotation, F&O positioning | `MISSING` | `IMPLEMENTED` — deterministic markdown for 6 kinds via `market.report`, persisted as `MarketReport` and posted to `NoticeboardPost` (`kind: RESEARCH`) for the AI office | `src/app/api/market-intelligence/route.ts`, test `test_market_reports_are_deterministic_and_honest` |
| Unified Market Intelligence page | `MISSING` | `IMPLEMENTED` — nav entry "Market Intelligence" under RESEARCH | `alpha-app.tsx`, `market-intelligence.tsx` |

### Pipelines and integration

| Brief pipeline | Before | After |
|---|---|---|
| 1 Market Data Pipeline | `VERIFIED` existing (market-data office, source registry, entitlements, freshness) | unchanged; new modules consume it via entitlement-aware `getBars` |
| 2 Market Intelligence Pipeline | `MISSING` as one pipeline | `IMPLEMENTED` in engine/service: local bars → indicators/breadth/sectors → regime → report |
| 3 Scanner Pipeline | `PARTIALLY` (composite scan + ScanRun) | `IMPLEMENTED` for rule scans: universe → rules → indicator eval → ranking → evidence → signal/alert; `ScanRun` + `ScanSignal` + audit |
| 4 F&O Pipeline | `PARTIALLY` (chain → greeks/payoff) | `IMPLEMENTED` (SIMULATED data): chain → metrics → max pain/OI buildup/IV → strategy payoff/greeks/margin/scenarios |
| 5 Quantitative Research Pipeline | `VERIFIED` existing engine + validation | unchanged; UI wired; metrics extended |
| 6 AI Investment Research Pipeline | `PARTIALLY` existing (committee, CEO, red team, decision evidence) | `PARTIALLY` — reports and scan evidence are persisted and reports are posted to the office noticeboard; scanner produces structured evidence; deeper automated injection into every committee prompt was not added |
| 7 Trade Authorization Pipeline | `VERIFIED` existing risk gateway / capital constitution / paper execution; live locked | unchanged; no new execution path; no AI override |
| 8 Learning and Feedback Pipeline | `VERIFIED` existing learning scheduler | unchanged; scan signals/reports stored with timestamps and audit trail, no automatic strategy modification |

## Classification summary

- `VERIFIED` existing and reused: composite scanner scoring and `alpha/indicators.py`, F&O greeks/payoff/margin approximation, equity backtest engine with date-aware charges and train/test folds, breadth/regime primitives, market-data entitlements, risk gateway, paper trading, learning scheduler, audit log.
- `IMPLEMENTED` this change: rule scanner engine + builder + definitions + scheduler + signals; F&O max pain, OI buildup, extra strategy templates + scenarios, upgraded F&O page; Backtest Lab UI + extra metrics; market intelligence engine + reports + page.
- `PARTIALLY IMPLEMENTED`: strategy library CRUD UI; AI-office injection depth; D1 index coverage limited by stored indices.
- `BLOCKED BY DATA SOURCE`: live NSE option chain; FII/DII feeds; SENSEX/sector indices; BSE instruments; ATM IV history for IV rank/percentile; multi-expiry chains.
- `NOT IMPLEMENTED`: historical signal forward-performance analytics; F&O backtesting; Monte Carlo/parameter sensitivity; real SPAN margin.
- `DOCUMENTATION ONLY` / `SCAFFOLDED` removed: previously scaffolded Backtesting Lab and F&O Research pages are now functional; `StrategyTournament` remains flagged as ROADMAP in navigation (unchanged, out of scope).
