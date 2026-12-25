# Market Scanner Design (Module A)

## 1. What existed before

- `engine/alpha/scanner.py`: whole-universe composite ranking with published default weights, per-symbol flags and metrics (breakout/breakdown, volume anomaly, momentum, RS vs NIFTY, trend quality, volatility regime). Exposed at `/api/scan` and shown in the simple `Scanner` component.
- `engine/alpha/indicators.py`: the indicator library (SMA, EMA, RSI, MACD, Bollinger, true range, ATR, ADX, VWAP, Supertrend, swing levels, candle pattern, snapshot, multi-timeframe confluence).
- `ScanRun` table persisted composite scan results.
- No rule language, no builder, no saved definitions, no scheduling, no signals, no alerts for rule matches, no per-condition evidence.

## 2. Rule grammar (`engine/alpha/scanner_rules.py`)

```
group      := {"logic": "AND"|"OR", "conditions": [node, ...]}
node       := group | condition
condition  := {"type":"INDICATOR", "indicator": "...", "params": {...}, "operator": op, "value": number}
            | {"type":"INDICATOR", ..., "operator": op, "valueIndicator": {"indicator": "...", "params": {...}}}
            | {"type":"PRICE", "field":"open"|"high"|"low"|"close", "operator": op, "value": number}
            | {"type":"VOLUME", "lookback": 20, "operator": op, "value": number}
            | {"type":"RELATIVE_STRENGTH", "lookback": 20, "operator": op, "value": number}
            | {"type":"TIMEFRAME", "timeframe":"1w"|"1M", "condition": node}
op         := ">" | ">=" | "<" | "<=" | "==" | "!=" | "CROSS_ABOVE" | "CROSS_BELOW"
```

Validation limits: root must have non-empty `conditions`; logic in AND/OR; nesting depth ≤ 5; total evaluable conditions ≤ 60; operators and timeframes are whitelisted; non-numeric/non-finite thresholds are rejected.

### Supported indicator names and parameters

These are bound directly to existing `alpha/indicators.py` functions (or simple rolling statistics over the same OHLCV frame):

| Name | Params (defaults) | Source |
|---|---|---|
| `CLOSE` / `PRICE` | — | close series |
| `OPEN`, `HIGH`, `LOW` | — | OHLC series |
| `SMA` | `period` (20) | `ind.sma` |
| `EMA` | `period` (20) | `ind.ema` |
| `RSI` | `period` (14) | `ind.rsi` |
| `MACD` | `fast`(12), `slow`(26), `signal`(9), `field`: `macd`\|`signal`\|`hist` | `ind.macd` |
| `ATR` | `period` (14) | `ind.atr` |
| `ADX` | `period` (14) | `ind.adx` |
| `BB` | `period`(20), `std`(2.0), `field`: `pctb`\|`mid`\|`upper`\|`lower`\|`width_pct` | `ind.bollinger` |
| `SUPERTREND` | `period`(10), `mult`(3.0), `field`: `direction`\|`level` | `ind.supertrend` |
| `VOLUME_RATIO` | `period` or `lookback` (20) | volume / prior N-bar average volume |
| `VOLATILITY_PCT` | `period` (14) | ATR / close × 100 |
| `RETURN_PCT` / `PRICE_CHANGE_PCT` | `period` or `lookback` (20) | close pct-change over N bars × 100 |
| `HIGHEST`, `LOWEST` | `period` (20) | prior N-bar high max / low min (current bar excluded) |
| `DIST_HIGH_PCT`, `DIST_LOW_PCT` | `period` (20) | (close − prior N-bar extreme) / extreme × 100 |

`VOLUME` leaf = `VOLUME_RATIO(lookback) > value`. `RELATIVE_STRENGTH` leaf = symbol N-day return minus index N-day return (percentage points) compared to `value`.

**Not claimed:** the builder offers 16 indicator names. The brief's "130+ indicators" is not asserted anywhere; QuantDinger's catalogue is a separate adapter and was not copied.

## 3. Look-ahead / leakage prevention

- Bars come from `getBars(id, "1d", 260, "RESEARCH")`, sorted ascending, and every condition reads values at the **last bar only**.
- `VOLUME_RATIO` averages **prior** bars (`v.shift(1)`), `HIGHEST`/`LOWEST`/`DIST_*` use `shift(1)` so the current bar is never part of its own reference window.
- `CROSS_ABOVE`/`CROSS_BELOW` compare the last two values of each series only (no forward data).
- Multi-timeframe resampling groups daily bars into `W-SUN` or monthly periods, aggregates OHLCV per completed group, and only then evaluates the same condition on that series. The last group is the latest period available from closed daily bars; no future bars are synthesized.
- Daily conditions with fewer than `min_bars` (default 70) bars are reported in `skipped` with reason `INSUFFICIENT_DATA` instead of being evaluated on a short window.
- Indicators with insufficient history return `passed: false` with `detail: INDICATOR_UNAVAILABLE (insufficient history)`; the actual/threshold values are `null`, not zero.

## 4. Ranking and evidence

- Matched symbols are scored by the existing `alpha.scanner.score_symbol(symbol, bars, index_bars, params)` — the same composite and weights as Discovery Scan. No second scoring model. `params.weights` may override weights as before.
- Results are sorted by composite descending and truncated to `top_n` (default 25 in UI, 1..500 allowed).
- Each result carries flattened `evidence[]`: `{ label, passed, actual, operator, threshold, detail, timeframe? }`. Because the whole root must pass, a top-level AND shows all passes; OR and nested groups can include failing branches, which are shown with ✗ and their actual values.
- Evidence is stored in `ScanSignal.evidenceJson` (capped at 20 KB) and returned by the API.

## 5. Execution paths

### On demand (`POST /api/scan/run`)
- Accepts `{ definitionId }` (loads saved rules/universe/params, merged with request overrides) or ad-hoc `{ ruleset, name, universeFilters, params, notify }`.
- Universe resolution (`loadUniverse`): `Instrument` where `segment = EQ` (default), `isActive = true`, optional `exchange`/`sector`/`symbols`, limit 1..400, ordered by symbol. NIFTY50 index bars are loaded for relative-strength conditions.
- Persists `ScanRun` (universeSize, paramsJson including ruleset/universe/matched, resultsJson capped at 900 KB, status COMPLETE, durationMs).
- Writes `ScanSignal` rows, suppressing duplicates per `signalKey = "scanId|adhoc:name:symbol:IST-day"`. The IST day is computed as UTC+5:30 date.
- Audit log entry `SCAN_RULE_RUN`.

### Scheduled
- `ScanDefinition.scheduleEnabled` + `scheduleEveryMin` (clamped 5..1440).
- `src/lib/scanner/scheduler.ts` runs a single 60 s interval registered from `src/instrumentation-node.ts`. Each tick (max 10 due definitions) calls the same `runScan({ definitionId, trigger: "SCHEDULER" })`. Failures update `lastStatus` to `FAILED: ...` and are logged; success sets `lastRunAt` and `COMPLETE:n matched`.

### Alerts
- Telegram alert is sent only when (request `notify === true` OR the definition is scheduled) AND at least one **new** signal was created. Message lists up to 10 symbols with score. `sendTelegram` no-ops when Telegram is not configured; API reports `telegram: SENT | NOT_SENT | NOT_CONFIGURED`.

## 6. Persistence and versioning

- `ScanDefinition` rows are immutable once written; "Save as new version" inserts a new row with `version = previous + 1` and `parentId = previous.id`. "Clone" creates a new name at v1 with `parentId` set to the source. Editing in the builder changes only local state until saved.
- Deleting a definition removes only that row; historical `ScanRun`/`ScanSignal` rows remain.

## 7. Frontend (`src/components/alpha/scanner.tsx`)

- Tabs: **Rule Scanner** (default) and **Discovery Scan** (original composite scan preserved).
- Rule Scanner contains: saved-definition selector, template preset loader, definitions table (load, run, clone, delete, schedule toggle), visual builder (name, exchange, sector, limit, top N, notify checkbox, recursive AND/OR group editor, add condition/group/timeframe, remove), action buttons (run builder, run saved, save as new, clone, save as new version), results table with evidence chips, last bar date, bar count and source, recent deduplicated signals and recent runs.
- All controls call real endpoints; there are no decorative controls.

## 8. Known limitations

- Local instrument master contains 40 NSE equities only; the BSE filter exists and will work once BSE instruments are stored, but currently returns no results. No sector indices in store.
- Historical signal performance (forward returns after signal) is not computed — signals are timestamped for future analysis.
- Scanner runs sequentially inside one engine call; per-symbol evaluation is fast for the seeded universe, incremental scanning is not implemented (`PARTIALLY`).
- Indicators are limited to the 16 names above; QuantDinger indicator compatibility was not expanded.
- Multi-timeframe conditions on a symbol with < ~70 daily bars (for weekly) may return `TIMEFRAME_UNAVAILABLE`.
