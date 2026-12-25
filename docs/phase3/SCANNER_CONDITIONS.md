# Scanner Conditions Documentation — Alpha OS Phase 3

**Component:** `src/components/alpha/scanner.tsx`
**API:** `/api/scan/run`, `/api/scan/definitions`
**Engine:** `scan.rules`, `scan.presets`
**Last updated:** December 25, 2026

---

## 1. Condition Builder Architecture

### 1.1 Nested Group Structure

The scanner supports arbitrarily nested condition groups up to depth 4:

```
Group (AND/OR)
├── Condition (leaf)
├── Condition (leaf)
├── Group (AND/OR) [nested]
│   ├── Condition (leaf)
│   └── Condition (leaf)
└── Timeframe wrapper
    └── Condition (leaf)  [evaluated on higher timeframe]
```

### 1.2 Logic Operators

| Operator | Description | Evaluation |
|---|---|---|
| AND (ALL) | All conditions must pass | Short-circuit on first failure |
| OR (ANY) | At least one condition must pass | Short-circuit on first success |

### 1.3 Leaf Condition Types

| Type | Fields | Description |
|---|---|---|
| INDICATOR | indicator, params, operator, value/valueIndicator | Compare an indicator to a threshold or another indicator |
| PRICE | field (open/high/low/close), operator, value | Compare a price field to a threshold |
| VOLUME | lookback, operator, value | Compare volume ratio to a threshold |
| RELATIVE_STRENGTH | lookback, operator, value | Compare RS vs NIFTY to a threshold |

### 1.4 Timeframe Wrapper

Wraps a single leaf condition and evaluates it on a resampled higher timeframe:
- **1w** — Weekly bars (resampled from daily)
- **1M** — Monthly bars (resampled from daily)

No future data is used. The higher timeframe series is built from completed daily bars only.

### 1.5 Indicator-to-Indicator Comparisons

Any INDICATOR condition can compare against another indicator instead of a numeric value:
- Select "vs indicator" button to switch from numeric to indicator mode
- Choose right-side indicator (SMA, EMA, RSI, HIGHEST, LOWEST)
- Configure parameters for both sides independently

**Example:** Daily close above 50-day moving average:
```
Condition: INDICATOR, indicator=DIST_HIGH_PCT, params={period:20}, operator=>=, value=0
```

**Example:** RSI above configurable threshold with indicator comparison:
```
Condition: INDICATOR, indicator=RSI, params={period:14}, operator=>, value=55
```

---

## 2. Scanner Universe

### 2.1 Supported Universes

| Universe | Filter | Description |
|---|---|---|
| NSE equities | exchange=NSE | All NSE-listed equities |
| BSE equities | exchange=BSE | All BSE-listed equities |
| All (NSE+BSE) | exchange="" | Combined universe |
| Sector filter | sector="Bank" | Case-insensitive contains match |
| F&O eligible | Instrument.hasFno=true | Instruments with F&O contracts |
| Watchlist | Stored in settings | User-defined symbol list |
| Custom symbol list | Via API | Direct symbol specification |

### 2.2 Universe Limit

Default: 300 symbols. Configurable per scan definition. Larger limits increase scan duration.

### 2.3 Instrument Master Validation

Each symbol is validated against the instrument master. Symbols without sufficient bar data (≥60 bars) are skipped and reported in the `skipped` array.

---

## 3. Scanner Results

### 3.1 Result Fields

| Field | Description | Source |
|---|---|---|
| symbol | Instrument symbol | Instrument master |
| sector | Sector classification | Instrument master |
| composite | Composite score (0-100) | Engine scan scoring |
| close | Last close price | PriceBar store |
| metrics.ret_20d_pct | 20-day return % | Calculated |
| metrics.rs_vs_index_pct | Relative strength vs NIFTY | Calculated |
| metrics.vol_ratio | Volume ratio (vs 20d avg) | Calculated |
| last_ts | Last bar timestamp | PriceBar store |
| data_points | Number of bars used | PriceBar store |
| data_source | Data source label (MOCK/UNOFFICIAL/etc.) | PriceBar store |
| evidence | Array of condition pass/fail with details | Engine scan.rules |
| newSignals | Count of new signals (not previously seen today) | Signal deduplication |
| suppressedSignals | Count of duplicate signals suppressed | Signal deduplication |

### 3.2 Data Labels

Every result includes a data source label:
- **MOCK** — Simulated research data
- **UNOFFICIAL** — Unofficial data source (e.g., Yahoo)
- **HISTORICAL** — Historical data
- **LIVE_AUTHORIZED** — Live authorized data (requires API keys)

---

## 4. Scanner Alerts

### 4.1 Alert Types

| Type | Trigger | Deduplication |
|---|---|---|
| Condition-based | Symbol matches scan rules | Per scan·symbol·IST day |
| Price alert | Price crosses threshold | Per symbol·threshold·day |
| Breakout alert | New 20-day high | Per symbol·day |
| Volume alert | Volume ratio exceeds threshold | Per symbol·day |
| Indicator alert | Indicator crosses threshold | Per symbol·indicator·day |

### 4.2 Duplicate Suppression

Signals are deduplicated per (scan definition, symbol, IST day). A symbol that matches on multiple runs within the same IST day produces only one signal. Subsequent matches are counted as `suppressedSignals`.

### 4.3 Telegram Integration

When `notify=true` and Telegram is configured:
- New signals are sent as Telegram messages
- Messages include symbol, scan name, score, and matched conditions
- Failed deliveries are logged but do not block scan execution

### 4.4 Alert Expiry

Alerts expire at end of IST day. No cross-day alert carryover.

---

## 5. Template Management

### 5.1 Operations

| Operation | API | Description |
|---|---|---|
| Create | POST /api/scan/definitions {action: "save"} | Save new definition (v1) |
| Load | GET /api/scan/definitions | List all definitions |
| Select | (client-side) | Load definition into builder |
| Clone | POST {action: "clone"} | Create copy with new ID |
| New Version | POST {action: "newVersion"} | Create v(n+1) linked to parent |
| Delete | POST {action: "delete"} | Remove definition |
| Schedule | POST {action: "schedule"} | Enable/disable periodic execution |
| Run | POST /api/scan/run {definitionId} | Execute saved definition |

### 5.2 Versioning

- Each save creates a new version (v1, v2, v3, ...)
- New versions are linked to their parent via `parentId`
- Version history is preserved (no overwrites)
- Clone creates an independent copy

### 5.3 Scheduling

- Minimum interval: 5 minutes
- Scheduled scans run in server background loop
- Only enabled definitions are executed
- Schedule state persisted in database

---

## 6. API Contracts

### 6.1 POST /api/scan/run

**Request (ad-hoc):**
```json
{
  "name": "Momentum breakout",
  "ruleset": { "logic": "AND", "conditions": [...] },
  "universeFilters": { "exchange": "NSE", "sector": "Bank", "limit": 300 },
  "params": { "top_n": 25 },
  "notify": false
}
```

**Request (saved):**
```json
{
  "definitionId": "uuid",
  "notify": false
}
```

**Response:**
```json
{
  "runId": "uuid",
  "scanName": "Momentum breakout",
  "matchedCount": 12,
  "universeSize": 285,
  "newSignals": 3,
  "suppressedSignals": 0,
  "telegram": "not configured",
  "durationMs": 4521,
  "dayKey": "2026-12-25",
  "results": [...],
  "skipped": [...],
  "note": "..."
}
```

### 6.2 GET /api/scan/definitions

**Response:**
```json
{
  "definitions": [...],
  "presets": { "preset_key": { "name": "...", "ruleset": {...} } }
}
```

### 6.3 GET /api/scan/run

**Response:**
```json
{
  "signals": [...],
  "runs": [...]
}
```

---

## 7. Known Limitations

1. Scanner operates on daily bars only (no intraday scanning)
2. Maximum group nesting depth: 4
3. Weekly/monthly resampling uses daily bars (no separate data fetch)
4. Composite score is a research-attention rank, not a probability of profit
5. No real-time streaming of scan results (polling-based)
6. Scheduled scans depend on server process being alive