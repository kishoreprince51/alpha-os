# QuantDinger Final Coverage Report

Audit date: 2026-12-18. Repository: https://github.com/OpenByteInc/QuantDinger. Clone commit: `b46e6a3e589d8f51a8b0232c99a8d0c48643a0de`. Catalog source commit: `7048fbad06db608720c0f819f989f839f845b2f9`.

## 1. Catalog extraction reconciliation

| Check | Strategies | Indicators |
|---|---:|---:|
| Catalog listing pages visited | 11 | 23 |
| Unique catalog IDs extracted from listing pages | 205 | 444 |
| Detail pages cached | 205 | 444 |
| Local library files parsed | 205 | 444 |
| Duplicate catalog IDs | 0 | 0 |
| Duplicate names | 1 | 25 |
| Python syntax valid | 205 / 205 | 444 / 444 |

## 2. Presence reconciliation (one primary status per item)

### Strategies — total 205
- `PRESENT_BUT_NOT_CONNECTED_TO_AGENT`: 205

Sum: 205 = discovered 205.

### Indicators — total 444
- `MISSING`: 354
- `PARTIALLY_IMPLEMENTED`: 90

Sum: 444 = discovered 444.

## 3. What is actually present and usable

- **Strategies:** 205 present as QuantDinger source + in-memory registry adapter, 0 connected to any agent, 0 backtested in Alpha OS, 0 tested, 0 Indian-ready.
- **Indicators:** 90 partially covered by a native Alpha OS method (QD variant not registered), 354 missing, 0 registered, 0 calculated, 0 chart-connected, 0 agent-accessible, 0 tested.
- **Trading agents:** can discover 0 strategies and 0 indicators; can invoke 0 strategies and 0 indicators.
- **License:** Apache-2.0 (root LICENSE, library README statement, public catalog strategies license copy); all 649 files scanned for dangerous imports/network/subprocess/eval/credential access.

## 3b. Duplicate catalog names (different implementations, flagged for review)

- Indicators: 105 (AI Trend Navigator), 192 (AI Trend Navigator)
- Indicators: 077 (ATR Stop Loss Finder), 201 (ATR Stop Loss Finder)
- Indicators: 162 (Auto Structure Fibonacci), 204 (Auto Structure Fibonacci)
- Indicators: 031 (CBC Flip), 227 (CBC Flip)
- Indicators: 021 (CCI Stochastic), 229 (CCI Stochastic)
- Indicators: 064 (Exhaustion Levels), 270 (Exhaustion Levels)
- Indicators: 171 (First Red / Green Day), 228 (First Red / Green Day)
- Indicators: 125 (kNN Market Classifier), 284 (kNN Market Classifier)
- Indicators: 117 (Market Structure Trailing Stop), 294 (Market Structure Trailing Stop)
- Indicators: 152 (Market Structure with Inducements and Sweeps), 297 (Market Structure with Inducements and Sweeps)
- Indicators: 123 (Momentum ZigZag), 305 (Momentum ZigZag)
- Indicators: 078 (Multi-Length RSI), 375 (Multi-Length RSI)
- Indicators: 028 (Normalized QQE), 316 (Normalized QQE)
- Indicators: 074 (OBV MACD), 317 (OBV MACD)
- Indicators: 047 (Optimized Trend Tracker), 321 (Optimized Trend Tracker)
- Indicators: 151 (Order Block Detector), 323 (Order Block Detector)
- Indicators: 035 (Parabolic SAR), 330 (Parabolic SAR)
- Indicators: 168 (Pivot Consolidation Zone), 333 (Pivot Consolidation Zone)
- Indicators: 122 (Pivot Structure Levels), 337 (Pivot Structure Levels)
- Indicators: 065 (QQE MOD), 346 (QQE MOD)
- Indicators: 093 (Range Breakout), 347 (Range Breakout)
- Indicators: 089 (Range Detector), 348 (Range Detector)
- Indicators: 159 (Reversal Trap Probability Bands), 363 (Reversal Trap Probability Bands)
- Indicators: 036 (Signal Moving Average), 388 (Signal Moving Average)
- Indicators: 052 (Trader Pressure Index), 356 (Trader Pressure Index)
- Strategies: 097 (Rsi Divergence Strategy), 158 (RSI Divergence Strategy)

Note: duplicate-name pairs have different file hashes and different source bodies (verified with SHA-256 and normalized source comparison), so they are catalog name collisions/variants, not byte duplicates. No item was removed.

## 4. Category breakdown

### Strategies
- Trend: 97
- Reversal: 30
- Breakout: 27
- Momentum: 25
- Other: 23
- Volume: 3

### Indicators
- Structure & levels: 100
- Momentum: 93
- Trend & smoothing: 87
- Volatility & channels: 58
- Other studies: 47
- Volume & flow: 41
- Risk & planning: 18

## 5. Decisions and queue

- Strategy `final_decision`: ADAPT = 205.
- Indicator `final_decision`: ADAPT = 444.
- Integration queue: 649 rows in `QUANTDINGER_INTEGRATION_QUEUE.csv` (P1 partial indicators = 90, P2 = 559); all `QUEUED_NOT_IMPLEMENTED`.
- Blockers: strategies — no QD compiler/runtime, no agent tool, no backtest, no risk/paper hook, Indian mapping not validated. Indicators — no QD calculation engine, no registry, no validation, no chart/agent access.

## 6. Deliverables index

| File | Records / purpose |
|---|---|
| `QUANTDINGER_STRATEGY_MASTER_INVENTORY.csv` / `.json` | 205 individual strategy records |
| `QUANTDINGER_INDICATOR_MASTER_INVENTORY.csv` / `.json` | 444 individual indicator records |
| `STRATEGY_PRESENCE_COMPARISON.csv` | 205 strategy trace rows |
| `INDICATOR_PRESENCE_COMPARISON.csv` | 444 indicator trace rows |
| `TRADING_AGENT_STRATEGY_COVERAGE.csv` | 205 rows |
| `TRADING_AGENT_INDICATOR_COVERAGE.csv` | 444 rows |
| `TRADING_AGENT_CAPABILITY_MATRIX.csv` | 57 agent roles |
| `QUANTDINGER_SOURCE_MANIFEST.csv` | 654 rows (sources + license files) with SHA-256 |
| `QUANTDINGER_INTEGRATION_QUEUE.csv` | 649 queued items |
| `QUANTDINGER_LICENSE_AUDIT.md` | license + static security scan |
| `QUANTDINGER_SKILL_USAGE.md` | skills discovered/read/used |
| `MISSING_STRATEGIES_REPORT.md` | item-level 205 list |
| `MISSING_INDICATORS_REPORT.md` | item-level missing + partial lists |
| `PARTIALLY_INTEGRATED_RESOURCES.md` | partial/not-connected list |
| `INDIAN_MARKET_ADAPTATION_REPORT.md` | per-strategy adaptation table |
| `STRATEGY_VALIDATION_REPORT.md` | syntax + validation state per strategy |
| `INDICATOR_VALIDATION_REPORT.md` | syntax + chart-only state per indicator |
| `ML_RESEARCH_COVERAGE.md` | ML linkage + dependency state |
| `TRADING_AGENT_INTEGRATION_REPORT.md` | agent coverage report |
| `QUANTDINGER_FINAL_COVERAGE_REPORT.md` | this reconciliation |

## 7. Honest limitations

- QuantDinger's runtime/MCP server is not installed or executed; no strategy was compiled or backtested in Alpha OS.
- QuantDinger historical return/drawdown/trade figures are copied from the catalog and are not Alpha OS validation results.
- Some detail pages may fail to fetch; `detail_captured` records this per item and no missing item was fabricated.
- No live trading, broker credentials, or order placement was added.
