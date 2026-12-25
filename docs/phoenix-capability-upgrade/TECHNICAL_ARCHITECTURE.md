# Technical Architecture

## 1. System shape

Alpha OS keeps its existing split: the Next.js server (API routes + Prisma + SQLite) is the only writer; the Python engine is stateless compute reached through `runEngine(command, payload, timeout)` (`src/lib/engine.ts`, CLI stdin/stdout JSON or HTTP mode). The upgrade adds modules inside that shape — no new service, queue, or database.

```
┌──────────────────────────── Next.js (server) ───────────────────────────┐
│  UI components (client)                                                 │
│    scanner.tsx  fno-research.tsx  backtest-lab.tsx  market-intelligence │
│        │ fetch (same-origin)                                            │
│  API routes (ownerGuard → validate → service → audit)                  │
│    /api/scan (existing)          /api/scan/definitions   /api/scan/run  │
│    /api/fno (extended)           /api/fno/analyze (existing)            │
│    /api/backtest (existing)      /api/market-intelligence               │
│        │                                                                │
│  Services: lib/scanner/runner.ts, lib/market-intel/service.ts           │
│  Scheduler: lib/scanner/scheduler.ts (setInterval, globalThis singleton)│
│        │ runEngine(...)                         │ Prisma (SQLite, single-writer) │
└────────┼─────────────────────────────────────────┼─────────────────────┘
         ▼                                         ▼
┌──────────────── Python engine (stateless) ────┐  ScanRun, ScanSignal, MarketReport (new)
│ scan.rules / scan.presets   (scanner_rules)   │  ScanDefinition (new)
│ fno.* (fno.py, fno_strategy)                  │  Instrument, PriceBar, BacktestRun, AuditLog,
│ backtest.run (backtest.py)                    │  NoticeboardPost, ... (existing)
│ market.intel / market.report (market_intel)  │
│ indicators, scanner, breadth, regime, paper   │
└───────────────────────────────────────────────┘
```

## 2. Data flow per module

### 2.1 Scanner (Module A)

```
Saved definition / ad-hoc ruleset
   → loadUniverse(): Instrument where segment=EQ, isActive, [exchange], [sector], [symbols], limit ≤ 400
       getBars(id, "1d", 260, "RESEARCH") (entitlement-checked, labeled local bars)
       + NIFTY50 index bars (300)
   → engine scan.rules { universe, index_bars, ruleset, params }
       validate_ruleset (logic, ≤5 depth, ≤60 conditions, operators, timeframes)
       per symbol: evaluate_symbol → group/leaf eval at last closed bar
                   matched → score_symbol(...) → composite rank
   → runner persists ScanRun (params, results) and ScanSignal (unique scanId:symbol:IST-day)
   → optional Telegram alert if new signals and notify/scheduled
   → audit SCAN_RULE_RUN
   → response: results with evidence, weights, counts, telegram status
```

### 2.2 F&O (Module B)

```
GET /api/fno?symbol=[&expiry=]
   → Instrument hasFno + getLastLabeledPrice
   → mock.chain { symbol, spot }             → deterministic SIMULATED chain (one expiry per symbol)
   → filter by expiry (if given)
   → fno.chain_metrics, fno.liquidity, fno.max_pain, fno.oi_buildup,
     fno.iv_stats(chain)  [parallel after metrics]
   → label SIMULATED, dataSourceClass SIMULATED
POST /api/fno/analyze { mode:"strategy", strategy, legs, spot, t_years, dte_days, ivs, spec }
   → fno.strategy → evaluate_strategy: validate_legs → payoff → portfolio_greeks
                     → margin_estimate → iv_analytics → expiry_risk → scenarios
```

### 2.3 Backtesting (Module C)

Unchanged backend path: `POST /api/backtest` → entitlement check (`assertSourcePermitted`) → single-source guard → `backtest.run` with `paper.charges` date-aware costs → `classifyBacktest` verdict → `BacktestRun` row → audit. The upgrade adds metrics to the engine output and a UI that consumes GET/POST.

### 2.4 Market Intelligence (Module D)

```
GET /api/market-intelligence
   → loadMarketIntelPayload():
       INDEX instruments → getBars(id, "1d", 320, "RESEARCH"); INDIAVIX extracted as vix_bars
       EQ instruments (≤300) → getBars(id, "1d", 260, "RESEARCH") → universe + sectors map
   → engine market.intel { indices, universe, sectors, vix_bars, lookback: 20 }
   → engine market.report { kind, intel, fno? }
POST /api/market-intelligence { kind }
   → computeMarketIntel(); for FNO_POSITIONING also loadFnoSnapshot() (SIMULATED chain metrics)
   → runEngine("market.report", ...) → MarketReport row
   → NoticeboardPost (kind RESEARCH, source SYSTEM) for the AI office noticeboard
   → audit MARKET_REPORT_GENERATED
```

## 3. API contracts (new/extended)

### `GET /api/scan/definitions`
Response `data`: `{ definitions: ParsedDefinition[], presets: Record<string, {name, description, ruleset}>, note }`.
`ParsedDefinition`: `{ id, name, description, version, parentId, ruleset, universeFilters, params, scheduleEnabled, scheduleEveryMin, lastRunAt, lastStatus, createdBy, createdAt, updatedAt }`.

### `POST /api/scan/definitions`
Body `{ action }`:
- `save`: `{ action:"save", name, description?, ruleset, universeFilters?, params? }` → creates v1.
- `clone`: `{ action:"clone", id, name? }` → new row v1 with `parentId = id`.
- `newVersion`: `{ action:"newVersion", id, ruleset?, universeFilters?, params? }` → new row `version = src.version + 1`, `parentId = id`.
- `schedule`: `{ action:"schedule", id, scheduleEnabled, scheduleEveryMin? }` → clamps 5..1440.
- `delete`: `{ action:"delete", id }` → deletes only the definition row (signals keep `scanId` reference as a string, no FK).
Errors: `BAD_REQUEST`, `BAD_RULESET`, `SCAN_DEFINITION_NOT_FOUND`, `UNKNOWN_ACTION`; all via envelope `{ ok, data | error, detail }`.

### `POST /api/scan/run`
Body: `{ definitionId }` or `{ name?, ruleset, universeFilters?, params?, notify? }`.
Response `data`: `{ runId, scanId, scanName, dayKey, universeSize, matchedCount, evaluatedCount, results[], skipped[], weights, note, newSignals, suppressedSignals, telegram, durationMs }`.
Each result: `{ symbol, sector, exchange, close, composite, components, flags, metrics, evidence[], conditions_evaluated, last_ts, data_points, data_source }`.

### `GET /api/scan/run`
Response `data`: `{ signals: [...], runs: [...] }` (latest 60 signals, 10 runs).

### `GET /api/fno`
Extended response fields: `expiries`, `selectedExpiry`, `maxPain { max_pain_strike, pain_table, method, source, note }`, `oiBuildup { summary, by_option, rows, method, note }`, `ivAnalytics`, `label: "SIMULATED"`, `dataSourceClass`.

### `GET /api/market-intelligence`
Response `data`: `{ intel, reports: [{id, kind, title, dayKey, dataLabel, generatedAt}], reportKinds }`.
`intel`: `{ label, generated_at, lookback, data_freshness, indices { available, rows[] }, primary_index, breadth, highs_lows, volume_participation, sectors { available, lookback, sectors[], rotation { leaders, laggards, note }, note }, regime, institutional_activity { available:false, reason, source:"NONE" }, limitations[] }`.

### `POST /api/market-intelligence`
Body `{ kind }` in `PRE_MARKET | INTRADAY | POST_MARKET | WEEKLY_REVIEW | SECTOR_ROTATION | FNO_POSITIONING`.
Response `data`: `{ report: { id, kind, title, body, data_label, sections_present, generatedAt }, noticeboardId }`.

## 4. Engine contracts

- `scan.rules` payload `{ universe: [{symbol, bars, sector?, exchange?}], index_bars, ruleset, params: { top_n?, weights?, min_bars? } }`.
- `scan.presets` payload `{}` → `{ presets }`.
- `fno.max_pain` payload `{ chain }` → `{ max_pain_strike, pain_table, method, source, note }`.
- `fno.oi_buildup` payload `{ chain }` → `{ summary, by_option, rows, method, note }`.
- `fno.strategy` payload unchanged in shape; output adds `scenarios[]`, `scenario_note`.
- `market.intel` payload `{ indices, universe, sectors?, vix_bars?, lookback? }`.
- `market.report` payload `{ kind, intel, fno?, generated_at? }` → `{ kind, title, body, data_label, sections_present }`.
- `backtest.run` output: adds `net_profit_rs`, `cagr_pct`, `recovery_factor`, `exposure_pct`, `metrics_note` to metric blocks; `sortino`, `expectancy_rs`, `avg_win`, `avg_loss` to train/test/folds.

Bars passed to the engine are objects `{ ts, o, h, l, c, v[, source] }`; the engine sorts by `ts` and rejects non-numeric OHLCV.

## 5. Database changes (additive only)

`prisma/schema.prisma` appended three SQLite models (applied by `bun run db:migrate`, 35 statements, no drops, backup taken):

- `ScanDefinition`: `id`, `name`, `description?`, `version` (default 1), `parentId?`, `conditionsJson`, `universeJson`, `paramsJson`, `scheduleEnabled` (default false), `scheduleEveryMin` (default 60), `lastRunAt?`, `lastStatus?`, `createdBy`, `createdAt`, `updatedAt`. Indexes on `name`, `scheduleEnabled`.
- `ScanSignal`: `id`, `scanId?`, `scanName`, `symbol`, `runId?`, `signalKey` UNIQUE, `score?`, `evidenceJson`, `alerted` (default false), `createdAt`. Indexes on `(scanId, createdAt)`, `(symbol, createdAt)`, `createdAt`.
- `MarketReport`: `id`, `kind`, `dayKey`, `title`, `body`, `dataJson`, `dataLabel`, `generatedAt`. Indexes on `(kind, generatedAt)`, `dayKey`.

No existing table or column was altered or dropped.

## 6. Scheduler and failure handling

- `startScanScheduler()` is called from `instrumentation-node.ts` inside the existing boot chain. It holds a single `setInterval` (60 s) on `globalThis`, skips when `ALPHA_AUTONOMY=off` or when the previous tick is still running, and evaluates at most 10 definitions with `scheduleEnabled = true`.
- Per definition: due when no `lastRunAt` or elapsed ≥ `scheduleEveryMin`. Failures are logged and recorded in `lastStatus` (`FAILED: ...`); they never crash the tick loop.
- Engine failures map to HTTP errors through `handleError`; scan/API validation errors return explicit codes (`BAD_RULESET`, `NO_UNIVERSE`, `INSUFFICIENT_DATA`, ...).
- Telegram is best-effort and non-blocking for correctness: report/scan persistence happens before and independently of notification. `alerted` is set only when `sendTelegram` reported `SENT`.
- Engine is stateless; every request recomputes from persisted local bars, so retries are safe and idempotent except for signal creation (guarded by the unique `signalKey`).

## 7. Why this approach

- **No duplicate engines:** indicators, scoring, greeks, payoff, charges, breadth, regime and backtest engines already existed and are reused.
- **Deterministic money/risk math stays in Python** where existing tests cover it; TypeScript handles auth, persistence, scheduling and presentation.
- **Additive schema:** new tables avoid modifying existing workflows and keep the migration non-destructive.
- **Honest data labels:** SIMULATED/MOCK/DERIVED are explicit at every layer (engine output, API, UI badges/notices).
- **No new dependencies:** the upgrade uses packages already in the repository.
