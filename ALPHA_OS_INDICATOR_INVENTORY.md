# Alpha OS — Indicator Inventory (Phase 0, pre-QuantDinger audit)

Date: 2026-12-18.

## A. Native calculated indicators — `engine/alpha/indicators.py`

| Function | Inputs | Output |
|---|---|---|
| `sma(x, n)` | close series | series |
| `ema(x, n)` | close series | series |
| `rsi(x, n=14)` | close series | series |
| `macd(x, fast=12, slow=26, signal=9)` | close series | dict (`macd`, `signal`, `hist`) |
| `bollinger(x, n=20, k=2.0)` | close series | dict |
| `true_range(high, low, close)` | OHLC | series |
| `atr(high, low, close, n=14)` | OHLC | series |
| `adx(high, low, close, n=14)` | OHLC | dict |
| `vwap(bars)` | bars | series |
| `supertrend(high, low, close, n=10, mult=3.0)` | OHLC | dict |
| `swing_levels(high, low, close, window=5, lookback=120, max_levels=6)` | OHLC | dict |
| `candle_pattern(bars)` | bars | pattern name or None |
| `compute_snapshot(bars, timeframe, intraday_bars)` | bars | snapshot dict for quant/decision |
| `multi_timeframe_confluence(snapshots)` | snapshots | confluence dict |

## B. Indicator Intelligence catalogue — `alpha_indicator_intelligence/catalog.py`

8 built-in descriptors: `SMA`, `EMA`, `RSI`, `ATR`, `BBANDS`, `MACD`, `STOCH`, `OBV`.
Validation battery: `alpha_indicator_intelligence/validate.py` (7 tests).

## C. Agent-visible indicator access

- `src/lib/market-data/mcp.ts` — `get_indicators` tool returns a technical snapshot computed from
  stored bars (`compute_snapshot` family). Read-only.
- No MCP tool searches the indicator catalogue, and no tool accesses QuantDinger indicators.
- Chart UI displays whatever the snapshot/decision payloads contain; there is no generic
  indicator charting endpoint for the QD library.

## D. QuantDinger indicators ingested by adapter

- `engine/alpha/quantdinger_adapter.py::discover_indicators()` parses all 444 files in
  `vendor/quantdinger/library/indicators/*.py`.
- They are not in `alpha_indicator_intelligence/catalog.py`, not calculated, and not connected
  to charts or agents.
- Per-item detail: `QUANTDINGER_INDICATOR_MASTER_INVENTORY.csv`,
  `INDICATOR_PRESENCE_COMPARISON.csv`.

## E. Count reconciliation for this audit

| Group | Count |
|---|---:|
| Native calculation functions | 12 (+2 composites) |
| Native catalogue descriptors | 8 |
| QuantDinger indicators discovered | 444 |
| QuantDinger indicators fully in Alpha OS (registry + calculation + agent) | 0 |
| QuantDinger indicators matched by name to a native indicator | computed in `INDICATOR_PRESENCE_COMPARISON.csv` |
