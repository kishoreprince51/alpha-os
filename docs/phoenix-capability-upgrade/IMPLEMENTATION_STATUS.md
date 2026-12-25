# Implementation Status

Date: 2026-12-25
Status vocabulary: `VERIFIED` | `IMPLEMENTED` | `PARTIALLY IMPLEMENTED` | `BLOCKED` | `NOT IMPLEMENTED`.

## 1. Module status

### Module A — Advanced Market Scanner
| Item | Status | Notes |
|---|---|---|
| A1 Rule indicator engine (16 names, params, timeframes) | IMPLEMENTED | Reuses `alpha/indicators.py`; no look-ahead; tested |
| A2 Nested AND/OR builder, universe filters, save/clone/version, presets | IMPLEMENTED | `ScanDefinition`, `/api/scan/definitions`, `scanner.tsx` |
| A2 BSE universe | BLOCKED | Local instrument master has NSE only; filter is functional but returns none |
| A3 On-demand, scheduled, background, persisted runs | IMPLEMENTED | `/api/scan/run`, `runner.ts`, `scheduler.ts` (registered in instrumentation) |
| A3 Duplicate-signal suppression | IMPLEMENTED | Unique `signalKey` + check; verified by tests/DB index |
| A3 Telegram alerting | IMPLEMENTED (config-dependent) | No-op when Telegram not configured; status surfaced in API |
| A4 Transparent ranking & evidence & freshness/source | IMPLEMENTED | Reuses `score_symbol`; evidence chips; last bar/source per result |
| A4 Historical signal performance | NOT IMPLEMENTED | Signals stored for future analysis only |
| 130+ indicators | NOT CLAIMED | 16 verified names only |

### Module B — F&O Intelligence Centre
| Item | Status | Notes |
|---|---|---|
| B1 Chain table, expiry select, OI, ΔOI, volume, IV, bid/ask | IMPLEMENTED (SIMULATED) | Single expiry per symbol from mock generator |
| B1 Live option-chain data | BLOCKED | No free compliant source; SIMULATED label enforced |
| B2 Greeks (BS, r=6.5%, no dividend; theta/day, vega/1%) | VERIFIED (existing) + IMPLEMENTED display | Rho not aggregated in UI |
| B3 PCR, max pain, OI buildup classification, IV analytics | IMPLEMENTED | Max pain `DERIVED_FROM_CHAIN_OI`; IV rank/percentile BLOCKED (no history) |
| B4 Strategy laboratory (10 templates, payoff, graph, greeks, margin approx, scenarios) | IMPLEMENTED | Margin approximation only; real SPAN NOT IMPLEMENTED |
| B5 Data integrity | VERIFIED | SIMULATED badges and notices everywhere |

### Module C — Strategy & Backtesting Laboratory
| Item | Status | Notes |
|---|---|---|
| C1 Strategy library CRUD / comparison UI | PARTIALLY IMPLEMENTED | Existing registry/API unchanged; lab shows run history + best stored run per strategy |
| C2 Historical equity backtest, costs, slippage, train/test | VERIFIED (existing) | `/api/backtest` + `backtest.run` |
| C2 F&O backtests, lot size/expiry in backtest | NOT IMPLEMENTED | — |
| C3 Walk-forward folds, OOS, bias prevention | VERIFIED (existing) | — |
| C3 Monte Carlo, parameter sensitivity, survivorship-bias analysis | NOT IMPLEMENTED | — |
| C4 Metrics incl. CAGR, Sortino, recovery factor, exposure, avg win/loss, expectancy | IMPLEMENTED (engine) + displayed | `backtest.py` extended; tested |
| C5 Promotion pipeline stages / no auto-promotion | VERIFIED (existing controls) | Backtest Lab states stages; no new promotion path |
| Functional Backtesting Lab UI | IMPLEMENTED | `backtest-lab.tsx` |

### Module D — Market Intelligence Centre
| Item | Status | Notes |
|---|---|---|
| D1 Index overview (stored indices) | IMPLEMENTED | NIFTY50, BANKNIFTY; INDIAVIX used as VIX input |
| D1 SENSEX / sector indices | BLOCKED | Not in local instrument master |
| D1 Breadth, highs/lows, volume participation, volatility regime | IMPLEMENTED | Reuses `compute_breadth`; highs/lows & volume new |
| D2 Sector heatmap/rotation/RS/trend | IMPLEMENTED | Descriptive, not forecast |
| D3 FII/DII institutional activity | BLOCKED | Explicit unavailable block, no fabrication |
| D4 Regime block (inputs, methodology, confidence, validation, timestamp, explanation) | IMPLEMENTED | Confidence heuristic, not probability; validation in-sample |
| D5 Automated reports (6 kinds) + persistence + noticeboard feed | IMPLEMENTED | Deterministic markdown; `MarketReport`; `NoticeboardPost` |
| Unified page + navigation | IMPLEMENTED | `market-intelligence.tsx`, nav "Market Intelligence" |

### Pipelines
| Pipeline | Status |
|---|---|
| 1 Market Data | VERIFIED (existing); consumed via entitlement-aware `getBars` |
| 2 Market Intelligence | IMPLEMENTED |
| 3 Scanner | IMPLEMENTED |
| 4 F&O | IMPLEMENTED on SIMULATED data |
| 5 Quantitative Research | VERIFIED (existing engine), UI wired |
| 6 AI Investment Research | PARTIALLY IMPLEMENTED — reports via noticeboard + audit; no automatic structured prompt injection |
| 7 Trade Authorization | VERIFIED (existing controls unchanged; no new execution path) |
| 8 Learning & Feedback | PARTIALLY IMPLEMENTED — new artifacts captured; no feedback loop into learning |

## 2. Files created

Engine:
- `engine/alpha/scanner_rules.py`
- `engine/alpha/market_intel.py`
- `engine/tests/test_phoenix_upgrade.py`

Server/libs/routes:
- `src/lib/scanner/runner.ts`
- `src/lib/scanner/scheduler.ts`
- `src/lib/market-intel/service.ts`
- `src/app/api/scan/definitions/route.ts`
- `src/app/api/scan/run/route.ts`
- `src/app/api/market-intelligence/route.ts`

Frontend:
- `src/components/alpha/backtest-lab.tsx`
- `src/components/alpha/fno-research.tsx`
- `src/components/alpha/market-intelligence.tsx`

Docs (`docs/phoenix-capability-upgrade/`): the 12 files in this directory.

## 3. Files changed

- `engine/alpha/fno.py` — added `max_pain`, `oi_buildup`.
- `engine/alpha/mockgen.py` — deterministic `ltp_prev` on chain rows.
- `engine/alpha/trade_decision/fno_strategy.py` — STRADDLE/STRANGLE/BUTTERFLY templates, scenarios, IV key fix.
- `engine/alpha/backtest.py` — extra metrics in `_metrics`, segment/fold/train/test summaries.
- `engine/cli.py` — new commands (`scan.rules`, `scan.presets`, `market.intel`, `market.report`, `fno.max_pain`, `fno.oi_buildup`, `fno.strategy_catalog`).
- `prisma/schema.prisma` — appended `ScanDefinition`, `ScanSignal`, `MarketReport` (the file also carried unrelated pre-existing uncommitted edits; only the appended block belongs to this change).
- `src/app/api/fno/route.ts` — expiry filter, max pain, OI buildup, IV analytics, SIMULATED labels.
- `src/lib/...` — (new files listed above).
- `src/components/alpha/scanner.tsx` — rule scanner UI + discovery tab.
- `src/components/alpha/intelligence.tsx` — removed old FnoResearch/BacktestingLab implementations; re-exports the new components.
- `src/components/alpha/alpha-app.tsx` — new Market Intelligence nav + route; removed ROADMAP flags from F&O and Backtest Lab.
- `src/instrumentation-node.ts` — start scanner scheduler.

Removed: none.

## 4. Database changes

Applied to `db/custom.db` via `bun run db:migrate` (backup taken; 35 statements; all 34 guarded table counts preserved; `integrity_check: ok`; `foreign_key_check: clean`):
- Tables: `ScanDefinition`, `ScanSignal`, `MarketReport`.
- Indexes: `ScanDefinition_name_idx`, `ScanDefinition_scheduleEnabled_idx`, `ScanSignal_signalKey_key` (unique), `ScanSignal_scanId_createdAt_idx`, `ScanSignal_symbol_createdAt_idx`, `ScanSignal_createdAt_idx`, `MarketReport_kind_generatedAt_idx`, `MarketReport_dayKey_idx`.

## 5. Testing

See `TESTING_AND_VERIFICATION_REPORT.md` for executed commands and actual output.

## 6. Unfinished / blocked items (consolidated)

- BLOCKED BY DATA SOURCE: live option chain; multi-expiry chains; FII/DII; SENSEX & sector indices; BSE instruments; ATM IV history (IV rank/percentile).
- NOT IMPLEMENTED: historical signal forward-performance; F&O backtests; Monte Carlo; parameter sensitivity; real SPAN; strategy CRUD UI; automatic structured injection of module evidence into committee/CEO/red-team prompts; scanner incremental scanning.
- PARTIALLY IMPLEMENTED: strategy library UI, pipeline 6 and 8 depth, risk-adjusted UI detail.
- Not visually verified in a browser during this session (no browser/E2E run was executed); API endpoints were exercised directly over HTTP (see testing report).

## 7. Git commit plan and scoping

The working tree already contained unrelated uncommitted changes (auth/setup flows, docs, CI, `.env.example`, pre-existing schema hunks, reports). Those are **not** part of this change and were not staged. Planned logical groups (hashes are reported in the final hand-off and visible in `git log`):

1. Engine: scanner rules + market intelligence + F&O/backtest enhancements + CLI + tests.
2. Persistence & server: Prisma schema block (only the appended models), scanner runner/scheduler, market-intel service, API routes, instrumentation.
3. Frontend: scanner, F&O lab, backtest lab, market intelligence page, navigation.
4. Docs: `docs/phoenix-capability-upgrade/*`.
