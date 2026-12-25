# Existing Implementation Inventory

What was already in Alpha OS when this upgrade started, what was reused, and what was added. Line references are to files inspected in this repository at the time of the change.

## 1. Engine (Python, `engine/alpha/`)

| File | Existing capability | Used by upgrade |
|---|---|---|
| `indicators.py` | `sma`, `ema`, `rsi`, `macd`, `bollinger`, `true_range`, `atr`, `adx`, `vwap`, `supertrend`, `swing_levels`, `candle_pattern`, `compute_snapshot`, `multi_timeframe_confluence` | Reused by `scanner_rules._series` (no second indicator library) |
| `scanner.py` | Transparent composite scoring `score_symbol` with `DEFAULT_WEIGHTS`, flags, metrics, RS vs index | Reused by `scanner_rules.run_rules` to rank matched symbols |
| `fno.py` | `bs_greeks`, `chain_metrics`, `validate_liquidity`, `payoff`, `iv_analytics` | Extended with `max_pain` and `oi_buildup`; rest reused |
| `trade_decision/fno_strategy.py` | `STRATEGY_TEMPLATES`, `validate_legs`, `portfolio_greeks`, `margin_estimate`, `evaluate_strategy` | Extended: STRADDLE/STRANGLE/BUTTERFLY templates, scenario analysis in `evaluate_strategy`, IV key lookup fix |
| `backtest.py` | Daily-bar backtest engine: next-bar execution, `paper.charges` date-aware statutory charges, spread slippage, train/test split, OOS folds, verdict inputs | Extended `_metrics`, `_segment_view`, fold/test summaries with net profit, CAGR, recovery factor, exposure, Sortino, expectancy, avg win/loss |
| `paper.py` | `charges(...)` date-aware statutory schedule and paper fills | Reused by backtest (unchanged) |
| `breadth.py` | `compute_breadth`, advance-decline line | Reused by `market_intel.build_intelligence` |
| `regime.py` | `classify(index_bars, vix_bars)` transparent regime label + reasons | Reused by `market_intel._regime_block` |
| `mockgen.py` | Deterministic mock OHLCV and option chain generator | Extended `generate_chain` rows with deterministic `ltp_prev` (needed by OI buildup) |
| `strategy_validation/`, `strategy_registry.py`, `quant.py`, `robustness.py`, `backtest_portfolio.py` | Existing validation, registry, walk-forward and robustness work | Not modified; referenced by the promotion pipeline narrative |
| `cli.py` | JSON stdin/stdout command dispatcher | Added `scan.rules`, `scan.presets`, `market.intel`, `market.report`, `fno.max_pain`, `fno.oi_buildup`, `fno.strategy_catalog` |

## 2. API routes (`src/app/api/`)

| Route | Existing capability | Change |
|---|---|---|
| `scan/route.ts` | Composite scanner: `POST` runs `scan` engine command, persists `ScanRun`; `GET` returns latest | Unchanged (kept as Discovery Scan tab) |
| `scan/definitions/route.ts` | — | NEW: save / clone / newVersion / schedule / delete; `GET` list + engine presets |
| `scan/run/route.ts` | — | NEW: run saved definition or ad-hoc ruleset, persist ScanRun + deduped ScanSignal, optional Telegram; `GET` recent signals and runs |
| `fno/route.ts` | `GET ?symbol=`: mock chain + chain metrics + liquidity; `POST`: payoff for manual legs | `GET` extended: `expiry` filter, `expiries`, `maxPain`, `oiBuildup`, `ivAnalytics`, label `SIMULATED`, `dataSourceClass` |
| `fno/analyze/route.ts` | `mode=strategy|iv|margin|greeks` via engine | Unchanged (new UI calls `mode=strategy` with template legs) |
| `backtest/route.ts` | `GET` strategies + runs; `POST` runs `backtest.run` with entitlement gate, mixed-source guard, verdict classification, persists `BacktestRun` | Unchanged (new UI consumes it) |
| `market-intelligence/route.ts` | — | NEW: `GET` intel + stored reports; `POST { kind }` generates report, persists `MarketReport`, posts to `NoticeboardPost` |
| `regime/route.ts` | Existing regime endpoint | Unchanged |

## 3. Frontend (`src/components/alpha/`)

| Component | Existing state | Change |
|---|---|---|
| `scanner.tsx` | Simple composite scan table ("Run Scan") | Rewritten: tabs "Rule Scanner" (builder, definitions, schedules, results with evidence, signals/runs feed) and "Discovery Scan" (original composite scan) |
| `intelligence.tsx` | `RegimeMonitor`, `ModelPerformance`, `FnoResearch` (lite manual legs), `BacktestingLab` (placeholder "NOT STARTED"), `StrategyTournament` | Removed old FnoResearch/BacktestingLab; re-exports new components from `fno-research.tsx` and `backtest-lab.tsx` |
| `fno-research.tsx` | — | NEW: expiry select, chain table, max pain, OI buildup, strategy lab with payoff SVG, greeks, margin approx, scenarios |
| `backtest-lab.tsx` | — | NEW: functional lab wired to `/api/backtest` |
| `market-intelligence.tsx` | — | NEW: indices, regime card, breadth/participation, sector heatmap, institutional status, report generator |
| `alpha-app.tsx` | Navigation; `fno` and `lab` marked `ROADMAP` | Added `market-intel` under RESEARCH; removed `scaffold` flag from `fno` (renamed "F&O Intelligence") and `lab` |
| `shared.tsx` | `api`, `fmt`, badges, `NoticeBox`, `SectionTitle`, `pnlCls` | Reused unchanged |

## 4. Libraries, infrastructure and data

| Item | Existing detail | Used |
|---|---|---|
| `src/lib/engine.ts` | `runEngine(command, payload, timeoutMs)` CLI (or HTTP) transport to Python engine | All new routes/services |
| `src/lib/prices.ts` | `getBars(instrumentId, timeframe, limit, purpose)` entitlement-aware; `getLastLabeledPrice` | Scanner universe/index bars; market intel payload; F&O spot |
| `src/lib/api.ts` | `ok`, `fail`, `handleError`, `readJson` | New routes |
| `src/lib/auth.ts` | `ownerGuard()` session check (with dev bypass only when `AUTH_DEV_BYPASS=1` and loopback) | New routes |
| `src/lib/audit.ts` | `audit(actor, action, entity, entityId, summary, details)` | New routes and scanner runner |
| `src/lib/telegram.ts` | `sendTelegram(kind, text)`; returns `NOT_CONFIGURED` when unconfigured | Scanner alerts |
| `src/instrumentation-node.ts` | Boot chain: DB boot, office scheduler, learning scheduler, telegram poller, skills scheduler | Added `startScanScheduler()` |
| Prisma / SQLite (`db/custom.db`) | 43 instruments (40 NSE EQ, 3 NSE indices: NIFTY50, BANKNIFTY, INDIAVIX), 27,800 PriceBar rows, 26 F&O-flagged symbols | New additive tables `ScanDefinition`, `ScanSignal`, `MarketReport` |
| `scripts/db_migrate.ts` | Non-destructive migrate (backup, refuses drops, integrity checks) | Used to apply 3 new tables + indexes |
| `src/lib/pipeline/research.ts`, `src/components/pipeline/pipeline-center.tsx`, `src/components/validation/strategy-validation-dashboard.tsx` | Existing workflow engine and validation dashboard | Not modified; referenced by Backtest Lab and docs |
| `src/lib/adie/index.ts` | ADIE decision model service health/config client | Unchanged |
| `engine/alpha/quantdinger_adapter.py` | Existing QuantDinger adapter/catalog integration | Unchanged; no QuantDinger code copied |

## 5. Pre-existing working-tree modifications

The repository already had uncommitted modifications before this task (auth/setup flows, `.env.example`, CI workflow, README, various docs, `prisma/schema.prisma` etc.). Those were not touched except where this change required an edit (`prisma/schema.prisma` append, `instrumentation-node.ts` scheduler start, `alpha-app.tsx`, `intelligence.tsx`, `scanner.tsx`, `api/fno/route.ts`, and the engine files listed above). See `IMPLEMENTATION_STATUS.md` for commit scoping.
